import { beforeAll, describe, expect, it } from "vitest";
import type { KnowledgeObject } from "@mormo_mossaab/geocore";
import { MemoryKnowledgeRepository } from "../src/adapters/memory-repository.js";
import { SqlKnowledgeRepository } from "../src/adapters/sqlite-repository.js";
import type { KnowledgeRepository } from "../src/repository/repository-interface.js";
import { createPgliteDriver, createSqliteDriver, hasSqlite } from "./drivers.js";
import { makeCitation, makeDataset, makeEntity, makeMedia, makeObject } from "./fixtures.js";

async function initialised(repo: SqlKnowledgeRepository): Promise<KnowledgeRepository> {
  await repo.init();
  return repo;
}

const adapters: Array<{ name: string; skip: boolean; create: () => Promise<KnowledgeRepository> }> = [
  { name: "memory", skip: false, create: async () => new MemoryKnowledgeRepository() },
  { name: "SQLite", skip: !hasSqlite, create: () => initialised(new SqlKnowledgeRepository(createSqliteDriver())) },
  {
    name: "PostgreSQL",
    skip: false,
    create: () => initialised(new SqlKnowledgeRepository(createPgliteDriver(), { placeholders: "postgres" })),
  },
];

const ids = (list: Array<{ id: string }>) => list.map((item) => item.id);

// Inserted out of id order on purpose: every adapter must list in the same order.
const objects: KnowledgeObject[] = [
  makeObject("o7_public", { visibility: "public", tags: ["b", "c"] }),
  makeObject("o1_default", { tags: ["a"] }),
  makeObject("o2_private", { visibility: "private", tags: ["a"] }),
  makeObject("o3_hidden", { visibility: "hidden", tags: ["a"] }),
  makeObject("o4_internal", { visibility: "internal", tags: ["a", "b"] }),
  makeObject("o5_draft", { status: "draft", tags: ["a"] }),
  // Older datasets declare the visibility inside metadata.
  makeObject("o6_meta_private", { metadata: { visibility: "private" } as KnowledgeObject["metadata"] }),
  makeObject("o8_english", { language: "en", tags: ["a"] }),
  makeObject("o9_public", { tags: ["a"] }),
];

for (const adapter of adapters) {
  describe.skipIf(adapter.skip)(`repository filters: ${adapter.name}`, { timeout: 30000 }, () => {
    let repo: KnowledgeRepository;

    beforeAll(async () => {
      repo = await adapter.create();
      await repo.importDataset(
        makeDataset({
          objects,
          entities: [
            makeEntity("e3"),
            makeEntity("e1", { type: "procedure" }),
            makeEntity("e2", { status: "draft" }),
            makeEntity("e4", { language: "en" }),
          ],
          citations: [
            makeCitation("c2", { purpose: "verifies" }),
            makeCitation("c1"),
            makeCitation("c3", { status: "deprecated", sourceId: "src_b" }),
            makeCitation("c4", { targetId: "ko_b" }),
          ],
          media: [
            makeMedia("m2", { status: "draft", relatedObjectIds: ["ko_a"] }),
            makeMedia("m1", { relatedObjectIds: ["ko_a", "ko_b"] }),
            makeMedia("m3", { visibility: "private", relatedObjectIds: ["ko_b"] }),
            makeMedia("m4", { type: "video" }),
          ],
        })
      );
    }, 60000);

    it("visibility 'public' follows isPublicKnowledgeObject", async () => {
      expect(ids(await repo.listObjects({ visibility: "public" }))).toEqual(["o1_default", "o7_public", "o8_english", "o9_public"]);
      expect(await repo.listObjects({ visibility: "public", status: "draft" })).toEqual([]);
    });

    it("visibility 'internal' adds drafts and internal objects but never private or hidden ones", async () => {
      expect(ids(await repo.listObjects({ visibility: "internal" }))).toEqual([
        "o1_default", "o4_internal", "o5_draft", "o7_public", "o8_english", "o9_public",
      ]);
    });

    it("lists every object without a filter, in id order", async () => {
      expect(ids(await repo.listObjects())).toEqual(objects.map((o) => o.id).sort());
    });

    it("tags match any of the requested tags", async () => {
      expect(ids(await repo.listObjects({ tags: ["b"] }))).toEqual(["o4_internal", "o7_public"]);
      expect(ids(await repo.listObjects({ tags: ["b", "c"], visibility: "public" }))).toEqual(["o7_public"]);
      expect(await repo.listObjects({ tags: ["absent"] })).toEqual([]);
      expect(await repo.listObjects({ tags: [] })).toHaveLength(objects.length);
    });

    it("applies limit and offset after every filter", async () => {
      const filter = { visibility: "public", language: "fr", tags: ["a", "b"] } as const;
      const query = { ...filter, tags: [...filter.tags] };
      expect(ids(await repo.listObjects(query))).toEqual(["o1_default", "o7_public", "o9_public"]);
      expect(ids(await repo.listObjects({ ...query, limit: 2 }))).toEqual(["o1_default", "o7_public"]);
      expect(ids(await repo.listObjects({ ...query, limit: 1, offset: 1 }))).toEqual(["o7_public"]);
      expect(ids(await repo.listObjects({ ...query, offset: 2 }))).toEqual(["o9_public"]);
    });

    it("handles zero, negative and out-of-range pages", async () => {
      expect(await repo.listObjects({ limit: 0 })).toEqual([]);
      expect(await repo.listObjects({ limit: 0, offset: 1 })).toEqual([]);
      expect(await repo.listObjects({ limit: -1 })).toEqual([]);
      expect(await repo.listObjects({ offset: 0 })).toHaveLength(objects.length);
      expect(await repo.listObjects({ offset: -1 })).toHaveLength(objects.length);
      expect(ids(await repo.listObjects({ offset: 7 }))).toEqual(["o8_english", "o9_public"]);
      expect(await repo.listObjects({ limit: 5, offset: 100 })).toEqual([]);
    });

    it("filters entities by type, language, status and limit", async () => {
      expect(ids(await repo.listEntities())).toEqual(["e1", "e2", "e3", "e4"]);
      expect(ids(await repo.listEntities({ type: "procedure" }))).toEqual(["e1"]);
      expect(ids(await repo.listEntities({ language: "en" }))).toEqual(["e4"]);
      expect(ids(await repo.listEntities({ status: "published", limit: 2 }))).toEqual(["e1", "e3"]);
      expect(await repo.listEntities({ limit: 0 })).toEqual([]);
    });

    it("filters citations by target, source, purpose and status", async () => {
      expect(ids(await repo.listCitations())).toEqual(["c1", "c2", "c3", "c4"]);
      expect(ids(await repo.listCitations({ targetId: "ko_b" }))).toEqual(["c4"]);
      expect(ids(await repo.listCitations({ sourceId: "src_b" }))).toEqual(["c3"]);
      expect(ids(await repo.listCitations({ purpose: "verifies" }))).toEqual(["c2"]);
      expect(ids(await repo.listCitations({ status: "active", targetId: "ko_a" }))).toEqual(["c1", "c2"]);
    });

    it("filters media by type, visibility, status and related object", async () => {
      expect(ids(await repo.listMedia())).toEqual(["m1", "m2", "m3", "m4"]);
      expect(ids(await repo.listMedia({ type: "video" }))).toEqual(["m4"]);
      expect(ids(await repo.listMedia({ visibility: "public" }))).toEqual(["m1", "m2", "m4"]);
      expect(ids(await repo.listMedia({ status: "active" }))).toEqual(["m1", "m3", "m4"]);
      expect(ids(await repo.listMedia({ relatedObjectId: "ko_a" }))).toEqual(["m1", "m2"]);
      expect(ids(await repo.listMedia({ relatedObjectId: "ko_a", status: "active" }))).toEqual(["m1"]);
    });

    it("exports every record type that was imported", async () => {
      const target = adapter.name === "PostgreSQL" ? repo : await adapter.create();
      const dataset = makeDataset();
      await target.importDataset(dataset);
      const exported = await target.exportDataset("ds");
      expect(exported.collections).toEqual(dataset.collections);
      expect(exported.taxonomyTerms).toEqual(dataset.taxonomyTerms);
      expect(exported.glossaryEntries).toEqual(dataset.glossaryEntries);

      // Importing again updates in place instead of duplicating or failing.
      await target.importDataset(dataset);
      expect((await target.exportDataset("ds")).collections).toEqual(dataset.collections);
    });

    it("reads and deletes single collections, taxonomy terms and glossary entries", async () => {
      await repo.importDataset(makeDataset({ objects: [] }));
      expect((await repo.getCollection!("col_a"))?.title).toBe("Collection col_a");
      expect((await repo.getTaxonomyTerm!("tax_a"))?.label).toEqual({ fr: "Hygiène", en: "Hygiene" });
      expect((await repo.getGlossaryEntry!("glo_a"))?.term).toBe("Tartre");
      expect(await repo.deleteCollection!("col_a")).toBe(true);
      expect(await repo.deleteTaxonomyTerm!("tax_a")).toBe(true);
      expect(await repo.deleteGlossaryEntry!("glo_a")).toBe(true);
      expect(await repo.deleteGlossaryEntry!("glo_a")).toBe(false);
      expect(await repo.getCollection!("col_a")).toBeNull();
      expect(ids(await repo.listTaxonomyTerms!())).toEqual(["tax_b"]);
      expect(ids(await repo.listGlossaryEntries!())).toEqual(["glo_b"]);
    });
  });
}
