import type { KnowledgeDataset } from "@mormo_mossaab/geocore";
import { isPublicKnowledgeObject } from "@mormo_mossaab/geocore";
import { chunkKnowledgeObject } from "@mormo_mossaab/geocore-ai";
import type { EmbeddingProvider } from "../embedding/embedding-provider.js";
import type { VectorStore, VectorDocument } from "../store/vector-store.js";

export type VectorizeDatasetOptions = {
  chunkSize?: number;
  overlap?: number;
  batchSize?: number;
};

export type VectorizeDatasetReport = {
  objectsProcessed: number;
  chunksGenerated: number;
  vectorsIndexed: number;
  /** Chunks removed because they are no longer in the dataset (0 if the store cannot list them). */
  vectorsRemoved: number;
  durationMs: number;
};

const runs = new WeakMap<VectorStore, Promise<unknown>>();
const incomplete = new WeakSet<VectorStore>();

/**
 * Splits all public, published objects in a KnowledgeDataset into semantic chunks,
 * embeds them using the provided EmbeddingProvider, and indexes them into the VectorStore.
 *
 * Everything is embedded before the store is written, so an embedding failure leaves the store
 * unchanged. Chunks of this dataset that no longer exist are then removed. Runs on the same store
 * are executed one after the other.
 */
export function vectorizeDataset(
  dataset: KnowledgeDataset,
  store: VectorStore,
  provider: EmbeddingProvider,
  options: VectorizeDatasetOptions = {}
): Promise<VectorizeDatasetReport> {
  const start = () => indexDataset(dataset, store, provider, options);
  const previous = runs.get(store);
  const run = previous ? previous.then(start, start) : start();
  runs.set(store, run);
  const forget = () => {
    if (runs.get(store) === run) runs.delete(store);
  };
  run.then(forget, forget);
  return run;
}

/**
 * Vectorizes the dataset into an empty store, once, even when several requests arrive
 * concurrently. Resolves only when the index is complete; after a failure, the next call retries.
 * A store that was filled beforehand is used as it is.
 */
export async function ensureVectorized(
  dataset: KnowledgeDataset,
  store: VectorStore,
  provider: EmbeddingProvider
): Promise<void> {
  const isReady = async () => (await store.count()) > 0 && !incomplete.has(store);
  if (!runs.has(store) && (await isReady())) return;

  // Read again: another caller may have started a run while the store was being counted.
  const running = runs.get(store);
  if (!running) {
    await vectorizeDataset(dataset, store, provider);
    return;
  }
  try {
    await running;
  } catch (error) {
    // A failed re-indexing leaves the previous index usable.
    if (!(await isReady())) throw error;
  }
}

async function indexDataset(
  dataset: KnowledgeDataset,
  store: VectorStore,
  provider: EmbeddingProvider,
  options: VectorizeDatasetOptions
): Promise<VectorizeDatasetReport> {
  const startTime = Date.now();
  const chunkSize = options.chunkSize ?? 500;
  const overlap = options.overlap ?? 50;
  const batchSize = options.batchSize ?? 16;

  let objectsProcessed = 0;
  let chunksGenerated = 0;
  let vectorsIndexed = 0;

  const allDocuments: VectorDocument[] = [];

  for (const obj of dataset.objects || []) {
    if (!isPublicKnowledgeObject(obj)) continue;

    const chunks = chunkKnowledgeObject(obj, undefined, {
      maxChunkSize: chunkSize,
      overlap,
    });

    objectsProcessed++;
    chunksGenerated += chunks.length;

    for (const chunk of chunks) {
      // Create rich textual representation combining title, heading, and chunk content
      const richText = `${obj.title}\n${chunk.heading ? `### ${chunk.heading}\n` : ""}${chunk.content}`.trim();

      allDocuments.push({
        id: chunk.id,
        objectId: obj.id,
        chunkId: chunk.id,
        text: richText,
        vector: [], // to be populated
        metadata: {
          datasetId: dataset.id,
          title: obj.title,
          slug: obj.slug,
          language: obj.language,
          heading: chunk.heading,
          chunkIndex: chunk.chunkIndex,
          entityIds: chunk.entityIds,
          citationIds: chunk.citationIds,
        },
      });
    }
  }

  // Embed in batches
  for (let i = 0; i < allDocuments.length; i += batchSize) {
    const batch = allDocuments.slice(i, i + batchSize);
    const texts = batch.map((d) => d.text);
    const embeddings = await provider.embedBatch(texts);
    if (embeddings.length !== batch.length) {
      throw new Error(`The embedding provider returned ${embeddings.length} vectors for ${batch.length} texts.`);
    }

    for (let j = 0; j < batch.length; j++) {
      batch[j].vector = embeddings[j];
    }
  }

  // Until every write succeeds, the store may hold a partial index.
  incomplete.add(store);
  for (let i = 0; i < allDocuments.length; i += batchSize) {
    const batch = allDocuments.slice(i, i + batchSize);
    await store.upsertBatch(batch);
    vectorsIndexed += batch.length;
  }
  const vectorsRemoved = await removeStaleChunks(dataset, store, new Set(allDocuments.map((d) => d.id)));
  incomplete.delete(store);

  return {
    objectsProcessed,
    chunksGenerated,
    vectorsIndexed,
    vectorsRemoved,
    durationMs: Date.now() - startTime,
  };
}

/** Removes this dataset's chunks that are not current. Other datasets may share the store. */
async function removeStaleChunks(
  dataset: KnowledgeDataset,
  store: VectorStore,
  currentIds: Set<string>
): Promise<number> {
  if (!store.list) return 0;
  const objectIds = new Set(dataset.objects.map((o) => o.id));
  let removed = 0;
  for (const { id, objectId, metadata } of await store.list()) {
    // Chunks indexed by earlier versions have no datasetId: only their object tells them apart.
    const owner = metadata?.datasetId;
    const isOurs = owner === undefined ? objectIds.has(objectId) : owner === dataset.id;
    if (isOurs && !currentIds.has(id) && (await store.delete(id))) removed++;
  }
  return removed;
}
