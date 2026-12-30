import { describe, expect, it } from "vitest";
import type { KnowledgeObject } from "@mormo_mossaab/geocore";
import { MemoryKnowledgeRepository } from "../src/adapters/memory-repository.js";
import { SqlKnowledgeRepository, type SqlDatabaseDriver } from "../src/adapters/sqlite-repository.js";
import type { KnowledgeRepository } from "../src/repository/repository-interface.js";
import { syncDatasetToRepository } from "../src/sync/dataset-sync.js";
import { createPgliteDriver, createSqliteDriver, hasSqlite, withoutTransaction } from "./drivers.js";
import { makeDataset, makeObject } from "./fixtures.js";

async function sqliteRepository(driver = createSqliteDriver()) {
  const repo = new SqlKnowledgeRepository(driver);
  await repo.init();
  return repo;
}

const targets: Array<{ name: string; skip: boolean; create: () => Promise<KnowledgeRepository> }> = [
  { name: "memory", skip: false, create: async () => new MemoryKnowledgeRepository() },
  { name: "SQLite", skip: !hasSqlite, create: () => sqliteRepository() },
];

for (const target of targets) {
  describe.skipIf(target.skip)(`syncDatasetToRepository: ${target.name}`, () => {
    it("withdraws objects made private or draft without a new version or date", async () => {
      const repo = await target.create();
      await syncDatasetToRepository(makeDataset(), repo);

      const result = await syncDatasetToRepository(
        makeDataset({ objects: [makeObject("ko_a", { visibility: "private" }), makeObject("ko_b", { status: "draft" })] }),
        repo
      );

      expect(result.objectsUpdated).toBe(2);
      expect((await repo.getObject("ko_a"))?.visibility).toBe("private");
      expect((await repo.getObject("ko_b"))?.status).toBe("draft");
      expect(await repo.listObjects({ visibility: "public" })).toEqual([]);
    });

    it("updates on nested changes, removed fields and reordered arrays", async () => {
      const repo = await target.create();
      const base = makeObject("ko_a", { tags: ["a", "b"], metadata: { seo: { title: "T" } } });
      const variants: KnowledgeObject[] = [
        { ...base, metadata: { seo: { title: "U" } } },
        { ...base, metadata: undefined },
        { ...base, tags: ["b", "a"] },
      ];
      for (const variant of variants) {
        await repo.saveObject(base);
        expect((await syncDatasetToRepository(makeDataset({ objects: [variant] }), repo)).objectsUpdated).toBe(1);
      }
    });

    it("does not rewrite objects that differ only by key order or empty values", async () => {
      const repo = await target.create();
      const object = makeObject("ko_a", {
        visibility: undefined,
        metadata: { reviewer: null as unknown as undefined, seo: { title: "T", description: undefined } },
      });
      await syncDatasetToRepository(makeDataset({ objects: [object] }), repo);

      const reordered = Object.fromEntries(Object.entries(object).reverse()) as KnowledgeObject;
      for (const again of [object, reordered, { ...object, metadata: { seo: { title: "T" } } }]) {
        const result = await syncDatasetToRepository(makeDataset({ objects: [again] }), repo);
        expect([result.objectsAdded, result.objectsUpdated]).toEqual([0, 0]);
      }
    });

    it("prunes every record type and reports the counts", async () => {
      const repo = await target.create();
      const full = makeDataset();
      const first = await syncDatasetToRepository(full, repo);
      expect(first).toMatchObject({
        objectsAdded: 2, entitiesSynced: 2, sourcesSynced: 2, citationsSynced: 2, mediaSynced: 2,
        relationshipsSynced: 2, collectionsSynced: 2, taxonomyTermsSynced: 2, glossaryEntriesSynced: 2,
        objectsDeleted: 0, entitiesDeleted: 0, collectionsDeleted: 0,
      });

      const reduced = makeDataset({
        objects: full.objects.slice(0, 1),
        entities: full.entities.slice(0, 1),
        relationships: full.relationships.slice(0, 1),
        collections: full.collections.slice(0, 1),
        taxonomyTerms: full.taxonomyTerms.slice(0, 1),
        glossaryEntries: full.glossaryEntries.slice(0, 1),
        sources: full.sources.slice(0, 1),
        citations: full.citations.slice(0, 1),
        media: full.media.slice(0, 1),
      });

      await syncDatasetToRepository(reduced, repo);
      expect((await repo.exportDataset("ds")).entities).toHaveLength(2); // nothing removed by default

      expect(await syncDatasetToRepository(reduced, repo, { pruneDeleted: true })).toMatchObject({
        objectsDeleted: 1, entitiesDeleted: 1, sourcesDeleted: 1, citationsDeleted: 1, mediaDeleted: 1,
        relationshipsDeleted: 1, collectionsDeleted: 1, taxonomyTermsDeleted: 1, glossaryEntriesDeleted: 1,
      });
      expect(await repo.exportDataset("ds", "Dataset")).toEqual({ ...reduced, loadedAt: expect.any(String) });
    });

    it("does not prune a record type that the source does not provide", async () => {
      const repo = await target.create();
      await syncDatasetToRepository(makeDataset(), repo);
      const partial = makeDataset({ entities: undefined });
      expect((await syncDatasetToRepository(partial, repo, { pruneDeleted: true })).entitiesDeleted).toBe(0);
      expect(await repo.listEntities()).toHaveLength(2);
    });
  });
}

describe("syncDatasetToRepository atomicity", { timeout: 60000 }, () => {
  /** Fails every write to the media table, i.e. in the middle of a sync. */
  function failOnMedia(driver: SqlDatabaseDriver): SqlDatabaseDriver {
    const { transaction } = driver;
    return {
      ...driver,
      run: (sql, params) =>
        sql.includes("INTO geocore_media") ? Promise.reject(new Error("disk full")) : driver.run(sql, params),
      transaction: transaction && ((work) => transaction((tx) => work(failOnMedia(tx)))),
    };
  }

  const drivers = [
    { name: "SQLite", skip: !hasSqlite, create: createSqliteDriver, options: {} },
    { name: "PostgreSQL", skip: false, create: () => createPgliteDriver(), options: { placeholders: "postgres" } },
  ] as const;

  for (const { name, skip, create, options } of drivers) {
    it.skipIf(skip)(`rolls back a failed sync or import when the driver has transactions (${name})`, async () => {
      const driver = create();
      const repo = new SqlKnowledgeRepository(driver, options);
      await repo.init();
      const failing = new SqlKnowledgeRepository(failOnMedia(driver), options);

      await expect(syncDatasetToRepository(makeDataset(), failing)).rejects.toThrow("disk full");
      expect(await repo.listObjects()).toEqual([]);
      await expect(failing.importDataset(makeDataset())).rejects.toThrow("disk full");
      expect(await repo.listObjects()).toEqual([]);

      expect((await syncDatasetToRepository(makeDataset(), repo)).atomic).toBe(true);
      expect(await repo.listObjects()).toHaveLength(2);
    });
  }

  it.skipIf(!hasSqlite)("still works, without atomicity, on drivers that only have exec, query and run", async () => {
    const repo = await sqliteRepository(withoutTransaction(createSqliteDriver()));
    const result = await syncDatasetToRepository(makeDataset(), repo);
    expect(result.atomic).toBe(false);
    expect(result.objectsAdded).toBe(2);
  });

  it("accepts repositories written before collections, taxonomy and glossary were stored", async () => {
    const memory = new MemoryKnowledgeRepository();
    const legacy: KnowledgeRepository = {
      getObject: (id) => memory.getObject(id),
      listObjects: () => memory.listObjects(),
      saveObject: (o) => memory.saveObject(o),
      deleteObject: (id) => memory.deleteObject(id),
      getEntity: (id) => memory.getEntity(id),
      listEntities: () => memory.listEntities(),
      saveEntity: (e) => memory.saveEntity(e),
      deleteEntity: (id) => memory.deleteEntity(id),
      getCitation: (id) => memory.getCitation(id),
      listCitations: () => memory.listCitations(),
      saveCitation: (c) => memory.saveCitation(c),
      deleteCitation: (id) => memory.deleteCitation(id),
      getSource: (id) => memory.getSource(id),
      listSources: () => memory.listSources(),
      saveSource: (s) => memory.saveSource(s),
      deleteSource: (id) => memory.deleteSource(id),
      getMedia: (id) => memory.getMedia(id),
      listMedia: () => memory.listMedia(),
      saveMedia: (m) => memory.saveMedia(m),
      deleteMedia: (id) => memory.deleteMedia(id),
      getRelationships: () => memory.getRelationships(),
      saveRelationship: (r) => memory.saveRelationship(r),
      deleteRelationship: (id) => memory.deleteRelationship(id),
      importDataset: (d) => memory.importDataset(d),
      exportDataset: (id) => memory.exportDataset(id),
    };
    const result = await syncDatasetToRepository(makeDataset(), legacy, { pruneDeleted: true });
    expect(result).toMatchObject({ objectsAdded: 2, collectionsSynced: 0, glossaryEntriesSynced: 0 });
  });
});
