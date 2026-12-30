import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";
import { loadKnowledgeDataset } from "../src/loader/knowledge-loader.js";
import { loadKnowledgeObject } from "../src/loader/load-knowledge-object.js";
import { loadMarkdownKnowledge } from "../src/loader/load-markdown-knowledge.js";
import { rtimiDentalLoaderInput, dawajinProLoaderInput } from "../src/fixtures/loader.fixture.js";
import { rtimidentalFixture } from "../src/fixtures/rtimidental.fixture.js";
import { dawajinproFixture } from "../src/fixtures/dawajinpro.fixture.js";
import { apiKnowledgeObjectsFixture } from "../src/fixtures/api.fixture.js";

const base = {
  id: "ko_a",
  slug: "a",
  title: "T",
  summary: "S",
  language: "fr",
  status: "published",
  version: "1.0.0",
  author: "x",
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
};

const markdown = (extra: string, fields: Partial<typeof base> = base) =>
  loadMarkdownKnowledge({
    type: "markdown",
    sourcePath: "a.md",
    content: `---\n${Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join("\n")}\n${extra}\n---\nCorps.`,
  });
const json = (extra: Record<string, unknown>) =>
  loadKnowledgeObject({ type: "knowledge-object", content: { ...base, body: "Corps.", ...extra } });

const MISSPELLED = "GC_LOADER_FIELD_MISSPELLED";
const UNKNOWN = "GC_LOADER_FIELD_UNKNOWN";
const INEFFECTIVE = "GC_LOADER_FIELD_INEFFECTIVE";

describe("misspelled visibility and status", () => {
  it.each(["visiblity", "visibilty", "visibilite", "visibilité", "Visibility", "VISIBILITY", "visibillity", "visbility"])(
    "refuses to load an object with '%s'",
    (key) => {
      for (const { object, diagnostics } of [markdown(`${key}: private`), json({ [key]: "private" })]) {
        expect(object).toBeUndefined();
        expect(diagnostics.map((d) => [d.severity, d.code, d.field])).toEqual([["error", MISSPELLED, key]]);
        expect(diagnostics[0].message).toContain("'visibility'");
      }
    }
  );

  it.each(["statu", "Status", "statut", "satus", "stauts"])("refuses to load an object with '%s'", (key) => {
    const { status: _status, ...withoutStatus } = base;
    const { object, diagnostics } = markdown(`${key}: draft`, withoutStatus);
    expect(object).toBeUndefined();
    expect(diagnostics.map((d) => [d.severity, d.code, d.field])).toEqual([["error", MISSPELLED, key]]);
  });

  it("also checks inside metadata, where a visibility is honoured", () => {
    const { object, diagnostics } = json({ metadata: { visiblity: "private" } });
    expect(object).toBeUndefined();
    expect(diagnostics.map((d) => [d.code, d.field])).toEqual([[MISSPELLED, "metadata.visiblity"]]);
  });

  it("refuses a visibility placed in a block where it has no effect", () => {
    const { object, diagnostics } = markdown("seo:\n  title: x\n  visibility: private");
    expect(object).toBeUndefined();
    expect(diagnostics.map((d) => [d.code, d.field])).toEqual([[MISSPELLED, "seo.visibility"]]);
  });
});

describe("fields that look like they hide the object but have no effect", () => {
  it.each([
    ["draft", true, "status: draft"],
    ["unpublished", true, "status: draft"],
    ["brouillon", true, "status: draft"],
    ["published", false, "status: draft"],
    ["publi\u00e9", false, "status: draft"],
    ["archived", true, "status: archived"],
    ["private", true, "visibility: private"],
    ["priv\u00e9", true, "visibility: private"],
    ["hidden", true, "visibility: private"],
    ["unlisted", true, "visibility: private"],
    ["internal", true, "visibility: internal"],
    ["visible", false, "visibility: private"],
    ["public", false, "visibility: private"],
    ["Draft", true, "status: draft"],
    ["isPrivate", true, "visibility: private"],
    ["is_public", false, "visibility: private"],
  ])("refuses to load an object with '%s: %s' and names '%s'", (key, value, replacement) => {
    for (const { object, diagnostics } of [markdown(`${key}: ${value}`), json({ [key]: value }), json({ [key]: String(value) })]) {
      expect(object).toBeUndefined();
      expect(diagnostics.map((d) => [d.severity, d.code, d.field])).toEqual([["error", INEFFECTIVE, key]]);
      expect(diagnostics[0].message).toContain(`'${replacement}'`);
    }
  });

  it.each(["yes", "Oui", "1", "", "2027-01-01", "until review"])("refuses 'draft: %s', which does not clearly ask to publish", (value) => {
    for (const { object, diagnostics } of [markdown(`draft: ${value}`), json({ draft: value })]) {
      expect(object).toBeUndefined();
      expect(diagnostics.map((d) => [d.severity, d.code])).toEqual([["error", INEFFECTIVE]]);
    }
  });

  it("refuses a list or a map, whatever it holds", () => {
    const withoutPrototype: Record<string, unknown> = Object.assign(Object.create(null), { until: "2027" });
    for (const value of [[false], {}, withoutPrototype]) {
      const { object, diagnostics } = json({ draft: value });
      expect(object).toBeUndefined();
      expect(diagnostics.map((d) => [d.severity, d.code])).toEqual([["error", INEFFECTIVE]]);
    }
    expect(markdown("private:\n  reason: x").object).toBeUndefined();
  });

  it("refuses null, and a date in 'published', for which it names 'publishedAt'", () => {
    expect(json({ private: null }).object).toBeUndefined();
    const { object, diagnostics } = markdown("published: 2027-01-01");
    expect(object).toBeUndefined();
    expect(diagnostics[0].recommendation).toContain("'publishedAt'");
  });

  it("refuses the field even when the object is already hidden, so that publishing it later is safe", () => {
    expect(json({ status: "draft", draft: true }).object).toBeUndefined();
    expect(json({ visibility: "private", private: true }).object).toBeUndefined();
  });

  it.each([
    ["draft", false],
    ["private", false],
    ["hidden", "no"],
    ["published", true],
    ["public", true],
    ["visible", "yes"],
  ])("only warns about '%s: %s', which asks for nothing to be hidden", (key, value) => {
    for (const { object, diagnostics } of [markdown(`${key}: ${value}`), json({ [key]: value })]) {
      expect(object?.id).toBe("ko_a");
      expect(diagnostics.map((d) => [d.severity, d.code, d.field])).toEqual([["warning", UNKNOWN, key]]);
      expect(diagnostics[0].recommendation).toContain("'status' and 'visibility'");
    }
  });

  it("does not let an agreeing field publish or expose anything", () => {
    expect(json({ visibility: "private", public: true }).object?.visibility).toBe("private");
    expect(json({ status: "draft", published: true }).object?.status).toBe("draft");
  });

  it("also checks inside metadata and its blocks", () => {
    for (const [result, field] of [
      [json({ metadata: { private: true } }), "metadata.private"],
      [markdown("metadata:\n  draft: true"), "metadata.draft"],
      [json({ metadata: { seo: { hidden: true } } }), "metadata.seo.hidden"],
      [markdown("seo:\n  title: x\n  public: false"), "seo.public"],
    ] as const) {
      expect(result.object, field).toBeUndefined();
      expect(result.diagnostics.map((d) => [d.severity, d.code, d.field])).toEqual([["error", INEFFECTIVE, field]]);
    }
  });

  it("keeps custom metadata that does not ask to hide the object", () => {
    const { object, diagnostics } = json({ metadata: { published: "2024-01-01", internal: { ref: "A1" }, draft: false } });
    expect(diagnostics).toEqual([]);
    expect(object).toBeDefined();
  });
});

describe("other unknown fields", () => {
  it("warns and still loads the object", () => {
    for (const { object, diagnostics } of [markdown("sumary: x"), json({ sumary: "x" })]) {
      expect(object?.id).toBe("ko_a");
      expect(diagnostics.map((d) => [d.severity, d.code, d.field])).toEqual([["warning", UNKNOWN, "sumary"]]);
      expect(diagnostics[0].recommendation).toContain("'summary'");
    }
  });

  it("warns about fields that belong under metadata in JSON objects, where they are not read", () => {
    const { diagnostics } = json({ topics: ["a"] });
    expect(diagnostics.map((d) => [d.severity, d.code, d.field])).toEqual([["warning", UNKNOWN, "topics"]]);
    expect(diagnostics[0].recommendation).toContain("metadata.topics");
  });

  it("reports the file and keeps custom metadata keys silent", () => {
    expect(markdown("foo: x").diagnostics[0]).toMatchObject({ sourcePath: "a.md", inputId: "ko_a" });
    expect(json({ metadata: { customField: "x", schemaType: "FAQPage" } }).diagnostics).toEqual([]);
  });
});

describe("known fields give no false alarm", () => {
  it("accepts every field the engine reads", () => {
    const known = [
      "visibility: public",
      "type: faq",
      "reviewer: r",
      "owner: o",
      "publishedAt: 2026-01-01",
      "reviewedAt: 2026-01-01",
      "archivedAt: 2026-01-01",
      "canonicalUrl: https://x.tn/a#b",
      "trustLevel: medical",
      "freshness: stable",
      "entities: a, b",
      "topics: a",
      "domains: a",
      "audiences: a",
      "collections: a",
      "citations: a",
      "tags: a",
      "aliases: [a]",
      "categories: [a]",
      "media: [a]",
      "attachments: [a]",
      "glossaryReferences: [a]",
      "externalResources: [https://x.tn]",
      "relatedObjects: [a]",
      "translations:\n  en: ko_en",
      "seo:\n  title: a\n  keywords: a, b",
      "ai:\n  summaryShort: a\n  keyTakeaways:\n    - a",
      "technical:\n  sourceFormat: md",
    ];
    const { object, diagnostics } = markdown(known.join("\n"));
    expect(diagnostics).toEqual([]);
    expect(object).toBeDefined();
  });

  it.each(["rtimidental", "dawajinpro"])("loads the %s example without any diagnostic", (name) => {
    const dir = fileURLToPath(new URL(`../../../examples/${name}/knowledge/objects/`, import.meta.url));
    const files = readdirSync(dir).filter((file) => file.endsWith(".md"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const { object, diagnostics } = loadMarkdownKnowledge({ type: "markdown", content: readFileSync(dir + file, "utf8") });
      expect(diagnostics).toEqual([]);
      expect(object).toBeDefined();
    }
  });

  it("accepts the fixtures", () => {
    const loaded = [rtimiDentalLoaderInput, dawajinProLoaderInput].flatMap((input) => loadKnowledgeDataset(input).diagnostics);
    const direct = [rtimidentalFixture, dawajinproFixture, ...apiKnowledgeObjectsFixture].flatMap(
      (content) => loadKnowledgeObject({ type: "knowledge-object", content }).diagnostics
    );
    expect([...loaded, ...direct].filter((d) => d.code === UNKNOWN || d.code === MISSPELLED)).toEqual([]);
  });
});
