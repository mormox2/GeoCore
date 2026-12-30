import type { KnowledgeDataset, SearchDocument } from "@mormo_mossaab/geocore";
import { searchKnowledge, isPublicKnowledgeObject } from "@mormo_mossaab/geocore";
import type { EmbeddingProvider } from "../embedding/embedding-provider.js";
import type { VectorStore, VectorSearchResult } from "../store/vector-store.js";

export type HybridSearchOptions = {
  limit?: number;
  language?: string;
  rrfConstant?: number; // default 60
  lexicalWeight?: number; // default 1.0
  vectorWeight?: number; // default 1.0
  minVectorScore?: number;
};

export type HybridSearchResultItem = {
  id: string;
  objectId: string;
  title: string;
  slug?: string;
  language?: string;
  summary?: string;
  matchedChunkText?: string;
  combinedScore: number;
  lexicalRank?: number;
  vectorRank?: number;
  vectorSimilarity?: number;
  matchType: "both" | "lexical-only" | "semantic-only";
};

export type HybridSearchResponse = {
  query: string;
  totalHits: number;
  results: HybridSearchResultItem[];
  tookMs: number;
};

/**
 * Executes a hybrid search across a KnowledgeDataset combining BM25 keyword matching
 * and dense vector semantic search, blended with Reciprocal Rank Fusion (RRF).
 */
export async function searchHybrid(
  query: string,
  dataset: KnowledgeDataset,
  store: VectorStore,
  provider: EmbeddingProvider,
  options: HybridSearchOptions = {}
): Promise<HybridSearchResponse> {
  const startTime = Date.now();
  const limit = options.limit ?? 10;
  const k = options.rrfConstant ?? 60;
  const wLex = options.lexicalWeight ?? 1.0;
  const wVec = options.vectorWeight ?? 1.0;

  // 1. Execute Lexical Search (BM25 / Full text index)
  const lexicalRes = searchKnowledge(dataset, {
    query,
    language: options.language,
    limit: limit * 2,
    visibility: "public",
  });
  const lexicalItems = lexicalRes.status === "ok" && lexicalRes.data ? lexicalRes.data : [];

  // 2. Execute Vector Semantic Search
  const queryVector = await provider.embedText(query);
  const objMap = new Map(dataset.objects.map((o) => [o.id, o]));
  const vectorHits = await findBestChunks(store, queryVector, {
    count: limit * 2,
    minScore: options.minVectorScore ?? 0.1,
    language: options.language,
    // A shared or stale store must never surface non-public objects.
    accepts: (objectId) => {
      const obj = objMap.get(objectId);
      return obj !== undefined && isPublicKnowledgeObject(obj);
    },
  });

  // 3. Compute Reciprocal Rank Fusion (RRF) Scores
  const itemMap = new Map<
    string,
    {
      objectId: string;
      title: string;
      slug?: string;
      language?: string;
      summary?: string;
      matchedChunkText?: string;
      lexicalRank?: number;
      vectorRank?: number;
      vectorSimilarity?: number;
      rrfScore: number;
    }
  >();

  // Lexical ranks
  for (let i = 0; i < lexicalItems.length; i++) {
    const item = lexicalItems[i];
    const objectId = item.sourceId || item.id;
    const rank = i + 1;
    const rrfContribution = wLex / (k + rank);

    const existing = itemMap.get(objectId);
    if (existing) {
      existing.lexicalRank = rank;
      existing.rrfScore += rrfContribution;
      if (!existing.summary) existing.summary = item.summary;
    } else {
      const obj = objMap.get(objectId);
      itemMap.set(objectId, {
        objectId,
        title: item.title,
        slug: item.slug ?? obj?.slug,
        language: item.language ?? obj?.language,
        summary: item.summary,
        lexicalRank: rank,
        rrfScore: rrfContribution,
      });
    }
  }

  // Vector ranks: one per object, that of its best chunk
  for (let i = 0; i < vectorHits.length; i++) {
    const hit = vectorHits[i];
    const rank = i + 1;
    const rrfContribution = wVec / (k + rank);
    const objectId = hit.document.objectId;

    const existing = itemMap.get(objectId);
    if (existing) {
      existing.vectorRank = rank;
      existing.vectorSimilarity = hit.score;
      existing.rrfScore += rrfContribution;
      if (!existing.matchedChunkText) existing.matchedChunkText = hit.document.text;
    } else {
      const obj = objMap.get(objectId);
      itemMap.set(objectId, {
        objectId,
        title: (hit.document.metadata?.title as string) || obj?.title || objectId,
        slug: (hit.document.metadata?.slug as string) || obj?.slug,
        language: (hit.document.metadata?.language as string) || obj?.language,
        matchedChunkText: hit.document.text,
        vectorRank: rank,
        vectorSimilarity: hit.score,
        rrfScore: rrfContribution,
      });
    }
  }

  // 4. Sort by combined RRF score descending
  const sorted = Array.from(itemMap.values()).sort((a, b) => b.rrfScore - a.rrfScore);

  // 5. Build results list
  const results: HybridSearchResultItem[] = sorted.slice(0, limit).map((item) => {
    let matchType: "both" | "lexical-only" | "semantic-only" = "semantic-only";
    if (item.lexicalRank && item.vectorRank) {
      matchType = "both";
    } else if (item.lexicalRank) {
      matchType = "lexical-only";
    }

    return {
      id: item.objectId,
      objectId: item.objectId,
      title: item.title,
      slug: item.slug,
      language: item.language,
      summary: item.summary,
      matchedChunkText: item.matchedChunkText,
      combinedScore: Math.round(item.rrfScore * 10000) / 10000,
      lexicalRank: item.lexicalRank,
      vectorRank: item.vectorRank,
      vectorSimilarity: item.vectorSimilarity,
      matchType,
    };
  });

  return {
    query,
    totalHits: sorted.length,
    results,
    tookMs: Date.now() - startTime,
  };
}

/**
 * Returns the best matching chunk of each object, best objects first. The store ranks chunks, so
 * the search is widened until enough distinct, eligible objects are found or the store has no more.
 */
async function findBestChunks(
  store: VectorStore,
  queryVector: number[],
  options: { count: number; minScore: number; language?: string; accepts: (objectId: string) => boolean }
): Promise<VectorSearchResult[]> {
  const { count, minScore, language, accepts } = options;
  for (let limit = count; ; limit *= 4) {
    const hits = await store.search(queryVector, {
      limit,
      minScore,
      ...(language ? { filter: { language } } : {}),
    });
    const best = new Map<string, VectorSearchResult>();
    for (const hit of hits) {
      const { objectId, metadata } = hit.document;
      // Checked again here because a store may ignore `filter`.
      if (language && metadata?.language !== language) continue;
      if (!accepts(objectId)) continue;
      const known = best.get(objectId);
      if (!known || hit.score > known.score) best.set(objectId, hit);
    }
    if (best.size >= count || hits.length < limit) {
      return [...best.values()].sort((a, b) => b.score - a.score).slice(0, count);
    }
  }
}
