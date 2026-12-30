import type { SearchDocument } from "../types/search-document.js";
import type { KnowledgeDataset } from "../types/knowledge-dataset.js";
import type { ApiSearchRequest, ApiListResponse } from "./api-types.js";
import { createApiListResponse } from "./api-response.js";
import { rankSearchDocuments } from "../search/bm25.js";
import { createReferenceIndex } from "../search/linked-references.js";
import { createSearchDocumentFromKnowledgeObject } from "../search/search-document.js";
import { filterSearchDocuments } from "../search/search-filter.js";
import { resolveMetadata } from "../metadata/resolve-metadata.js";

/**
 * Searches the dataset for knowledge objects matching the query, best match first (BM25
 * over title, summary and full text; accents and case are ignored). An object matches when
 * it shares meaningful words with the query, or when the query is its exact id or slug or
 * the id of something linked to it. An empty query matches nothing.
 *
 * Only returns public, published knowledge when visibility is 'public'.
 */
export function searchKnowledge(
  dataset: KnowledgeDataset,
  request: ApiSearchRequest
): ApiListResponse<SearchDocument> {
  const visibility = request.visibility ?? "public";
  const query = (request.query ?? "").trim();
  if (query === "") return createApiListResponse<SearchDocument>([], { visibility, total: 0 });

  // Metadata inherits owner, domains… from collections and entities: only from those the
  // caller may see.
  const referenceIndex = createReferenceIndex(dataset);
  const policy = referenceIndex.policyFor(visibility);
  const entities = dataset.entities?.filter(policy.isEntityVisible);
  const collections = dataset.collections?.filter(policy.isCollectionVisible);

  const entries: { doc: SearchDocument; cacheKey: object }[] = [];
  for (const object of dataset.objects) {
    const metadata = resolveMetadata({ object, entities, collections, defaults: {} });
    const doc = createSearchDocumentFromKnowledgeObject({ object, metadata, audience: visibility, referenceIndex });
    if (filterSearchDocuments([doc], { visibility, language: request.language || undefined }).length > 0) {
      entries.push({ doc, cacheKey: object });
    }
  }

  const matched = rankSearchDocuments(entries, query);
  const limited = request.limit !== undefined ? matched.slice(0, request.limit) : matched;

  return createApiListResponse(limited, { visibility, total: matched.length });
}
