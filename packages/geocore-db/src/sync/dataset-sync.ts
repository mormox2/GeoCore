import type { KnowledgeDataset, KnowledgeObject } from "@mormo_mossaab/geocore";
import type { KnowledgeRepository } from "../repository/repository-interface.js";

/** Records removed from the repository by `pruneDeleted`, per type. */
type PrunedCounts = {
  objectsDeleted: number;
  entitiesDeleted: number;
  sourcesDeleted: number;
  citationsDeleted: number;
  mediaDeleted: number;
  relationshipsDeleted: number;
  collectionsDeleted: number;
  taxonomyTermsDeleted: number;
  glossaryEntriesDeleted: number;
};

/** Records written to the repository, per type. */
type WrittenCounts = {
  objectsAdded: number;
  objectsUpdated: number;
  entitiesSynced: number;
  sourcesSynced: number;
  citationsSynced: number;
  mediaSynced: number;
  relationshipsSynced: number;
  collectionsSynced: number;
  taxonomyTermsSynced: number;
  glossaryEntriesSynced: number;
};

export type SyncResult = WrittenCounts &
  PrunedCounts & {
    /** True when the whole sync ran in one transaction of the target repository. */
    atomic: boolean;
    durationMs: number;
    timestamp: string;
  };

/** Sorts keys and drops empty (null) properties of a plain JSON value. */
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, field]) => field !== null)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, field]) => [key, canonicalize(field)])
  );
}

/**
 * Compares two objects as storage keeps them: independent of key order, and with undefined,
 * null and missing properties equal, so an unchanged object is never written again.
 */
function hasSameContent(a: KnowledgeObject, b: KnowledgeObject): boolean {
  const storedForm = (object: KnowledgeObject) => JSON.stringify(canonicalize(JSON.parse(JSON.stringify(object))));
  return storedForm(a) === storedForm(b);
}

type RecordStore<T> = {
  list?: () => Promise<T[]>;
  save?: (record: T) => Promise<void>;
  remove?: (id: string) => Promise<boolean>;
};

/** Saves every source record; with `prune`, removes the stored ones the source no longer has. */
async function syncRecords<T extends { id: string }>(
  records: T[] | undefined,
  store: RecordStore<T>,
  prune: boolean
): Promise<{ synced: number; deleted: number }> {
  // A type the source does not provide is unknown, not empty: leave the stored records alone.
  if (!records || !store.save) return { synced: 0, deleted: 0 };
  for (const record of records) await store.save(record);

  let deleted = 0;
  if (prune && store.list && store.remove) {
    const sourceIds = new Set(records.map((r) => r.id));
    for (const stored of await store.list()) {
      if (sourceIds.has(stored.id)) continue;
      await store.remove(stored.id);
      deleted++;
    }
  }
  return { synced: records.length, deleted };
}

async function syncAll(
  source: KnowledgeDataset,
  target: KnowledgeRepository,
  prune: boolean
): Promise<WrittenCounts & PrunedCounts> {
  let objectsAdded = 0;
  let objectsUpdated = 0;
  const existing = new Map((await target.listObjects()).map((o) => [o.id, o]));

  const objects = await syncRecords(
    source.objects,
    {
      list: async () => [...existing.values()],
      save: async (object) => {
        const stored = existing.get(object.id);
        if (stored && hasSameContent(stored, object)) return;
        await target.saveObject(object);
        if (stored) objectsUpdated++;
        else objectsAdded++;
      },
      remove: (id) => target.deleteObject(id),
    },
    prune
  );
  const entities = await syncRecords(
    source.entities,
    { list: () => target.listEntities(), save: (e) => target.saveEntity(e), remove: (id) => target.deleteEntity(id) },
    prune
  );
  const sources = await syncRecords(
    source.sources,
    { list: () => target.listSources(), save: (s) => target.saveSource(s), remove: (id) => target.deleteSource(id) },
    prune
  );
  const citations = await syncRecords(
    source.citations,
    { list: () => target.listCitations(), save: (c) => target.saveCitation(c), remove: (id) => target.deleteCitation(id) },
    prune
  );
  const media = await syncRecords(
    source.media,
    { list: () => target.listMedia(), save: (m) => target.saveMedia(m), remove: (id) => target.deleteMedia(id) },
    prune
  );
  const relationships = await syncRecords(
    source.relationships,
    {
      list: () => target.getRelationships(),
      save: (r) => target.saveRelationship(r),
      remove: (id) => target.deleteRelationship(id),
    },
    prune
  );

  // Optional in KnowledgeRepository: older implementations do not store these types.
  const collections = await syncRecords(
    source.collections,
    {
      list: target.listCollections?.bind(target),
      save: target.saveCollection?.bind(target),
      remove: target.deleteCollection?.bind(target),
    },
    prune
  );
  const taxonomyTerms = await syncRecords(
    source.taxonomyTerms,
    {
      list: target.listTaxonomyTerms?.bind(target),
      save: target.saveTaxonomyTerm?.bind(target),
      remove: target.deleteTaxonomyTerm?.bind(target),
    },
    prune
  );
  const glossaryEntries = await syncRecords(
    source.glossaryEntries,
    {
      list: target.listGlossaryEntries?.bind(target),
      save: target.saveGlossaryEntry?.bind(target),
      remove: target.deleteGlossaryEntry?.bind(target),
    },
    prune
  );

  return {
    objectsAdded,
    objectsUpdated,
    objectsDeleted: objects.deleted,
    entitiesSynced: entities.synced,
    entitiesDeleted: entities.deleted,
    sourcesSynced: sources.synced,
    sourcesDeleted: sources.deleted,
    citationsSynced: citations.synced,
    citationsDeleted: citations.deleted,
    mediaSynced: media.synced,
    mediaDeleted: media.deleted,
    relationshipsSynced: relationships.synced,
    relationshipsDeleted: relationships.deleted,
    collectionsSynced: collections.synced,
    collectionsDeleted: collections.deleted,
    taxonomyTermsSynced: taxonomyTerms.synced,
    taxonomyTermsDeleted: taxonomyTerms.deleted,
    glossaryEntriesSynced: glossaryEntries.synced,
    glossaryEntriesDeleted: glossaryEntries.deleted,
  };
}

/**
 * Synchronizes a source KnowledgeDataset into a target KnowledgeRepository.
 *
 * Any difference in an object's content is written, even when `updatedAt` and `version` did
 * not change. `pruneDeleted` also removes stored records of every type that the source no
 * longer contains. The sync is atomic when the repository provides `transaction`.
 */
export async function syncDatasetToRepository(
  source: KnowledgeDataset,
  target: KnowledgeRepository,
  options: { pruneDeleted?: boolean } = {}
): Promise<SyncResult> {
  const startTime = Date.now();
  const prune = options.pruneDeleted ?? false;
  const counts = target.transaction
    ? await target.transaction((tx) => syncAll(source, tx, prune))
    : await syncAll(source, target, prune);

  return {
    ...counts,
    atomic: target.transaction !== undefined,
    durationMs: Date.now() - startTime,
    timestamp: new Date().toISOString(),
  };
}
