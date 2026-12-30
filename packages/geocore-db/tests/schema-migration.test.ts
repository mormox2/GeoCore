import { describe, expect, it } from "vitest";
import { SqlKnowledgeRepository, type SqlDatabaseDriver, type SqlRepositoryOptions } from "../src/adapters/sqlite-repository.js";
import { createPgliteDriver, createSqliteDriver, hasSqlite } from "./drivers.js";
import { makeCollection, makeGlossaryEntry, makeObject, makeTaxonomyTerm } from "./fixtures.js";

/** Schema of the first release: no data_json on objects/relationships, no collection tables. */
const FIRST_RELEASE_SCHEMA = `
  CREATE TABLE geocore_objects (
    id TEXT PRIMARY KEY, slug TEXT NOT NULL, title TEXT NOT NULL, summary TEXT, body TEXT NOT NULL,
    language TEXT NOT NULL, status TEXT NOT NULL, version TEXT NOT NULL, author TEXT,
    metadata_json TEXT, tags_json TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE geocore_relationships (
    id TEXT PRIMARY KEY, source_id TEXT NOT NULL, target_id TEXT NOT NULL, type TEXT NOT NULL,
    strength TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  INSERT INTO geocore_objects VALUES
    ('ko_old','old','Ancien','r','b','fr','published','1','a',NULL,'["t"]','c','u'),
    ('ko_old_private','oldp','Privé','r','b','fr','published','1','a','{"visibility":"private"}',NULL,'c','u');
  INSERT INTO geocore_relationships VALUES ('rel_old','ko_old','ko_x','related_to','weak','c','u');
`;

/** Reports ALTER TABLE failures as a PostgreSQL server running with French messages does. */
function withFrenchMessages(driver: SqlDatabaseDriver, code: string): SqlDatabaseDriver {
  return {
    ...driver,
    async exec(sql) {
      try {
        await driver.exec(sql);
      } catch {
        throw Object.assign(new Error("la colonne « data_json » de la relation existe déjà"), { code });
      }
    },
  };
}

/** Hides existing columns from init(), as when another process migrates at the same time. */
function withFailingProbe(driver: SqlDatabaseDriver): SqlDatabaseDriver {
  return { ...driver, query: () => Promise.reject(new Error("colonne inexistante")) };
}

const engines: Array<{ name: string; skip: boolean; create: () => SqlDatabaseDriver; options: SqlRepositoryOptions }> = [
  { name: "SQLite", skip: !hasSqlite, create: createSqliteDriver, options: {} },
  { name: "PostgreSQL", skip: false, create: () => createPgliteDriver(), options: { placeholders: "postgres" } },
];

for (const { name, skip, create, options } of engines) {
  describe.skipIf(skip)(`SqlKnowledgeRepository.init on ${name}`, { timeout: 60000 }, () => {
    it("migrates a first-release database without losing data and stays idempotent", async () => {
      const driver = create();
      await driver.exec(FIRST_RELEASE_SCHEMA);
      const repo = new SqlKnowledgeRepository(driver, options);
      await repo.init();
      await repo.init();

      expect((await repo.getObject("ko_old"))?.tags).toEqual(["t"]);
      expect((await repo.getRelationships())[0].id).toBe("rel_old");
      expect((await repo.listObjects({ visibility: "public" })).map((o) => o.id)).toEqual(["ko_old"]);
      expect((await repo.listObjects({ tags: ["t"] })).map((o) => o.id)).toEqual(["ko_old"]);

      await repo.saveCollection(makeCollection("col_a"));
      await repo.saveTaxonomyTerm(makeTaxonomyTerm("tax_a"));
      await repo.saveGlossaryEntry(makeGlossaryEntry("glo_a"));
      await repo.saveObject(makeObject("ko_new"));
      await repo.init();

      const exported = await repo.exportDataset("ds");
      expect(exported.objects.map((o) => o.id)).toEqual(["ko_new", "ko_old", "ko_old_private"]);
      expect(exported.collections).toEqual([makeCollection("col_a")]);
      expect(exported.taxonomyTerms).toEqual([makeTaxonomyTerm("tax_a")]);
      expect(exported.glossaryEntries).toEqual([makeGlossaryEntry("glo_a")]);
    });

    it("restarts whatever the language of the server's error messages", async () => {
      const driver = withFrenchMessages(create(), "XX000");
      await new SqlKnowledgeRepository(driver, options).init();
      await expect(new SqlKnowledgeRepository(driver, options).init()).resolves.toBeUndefined();
    });

    it("accepts SQLSTATE 42701 when the column appears between the check and the ALTER", async () => {
      const driver = create();
      await new SqlKnowledgeRepository(driver, options).init();

      const racing = withFailingProbe(withFrenchMessages(driver, "42701"));
      await expect(new SqlKnowledgeRepository(racing, options).init()).resolves.toBeUndefined();

      const broken = withFailingProbe(withFrenchMessages(driver, "42501"));
      await expect(new SqlKnowledgeRepository(broken, options).init()).rejects.toThrow("existe déjà");
    });
  });
}
