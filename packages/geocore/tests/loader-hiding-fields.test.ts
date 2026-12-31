import { describe, it, expect } from "vitest";
import { loadKnowledgeDataset } from "../src/loader/knowledge-loader.js";
import { createExposurePolicy, filterExposedContext } from "../src/metadata/exposure-policy.js";
import type { RawKnowledgeInputType } from "../src/types/knowledge-loader.js";

type Content = Record<string, unknown>;

const contents: [RawKnowledgeInputType, Content][] = [
  ["entity", { id: "e", type: "concept", canonicalName: "E", status: "published" }],
  ["collection", { id: "c", slug: "c", title: "C", summary: "S", type: "guide", language: "fr", status: "published", version: "1", items: [] }],
  ["taxonomy-term", { id: "t", type: "topic", slug: "t", label: "T", description: "D", status: "published" }],
  ["glossary-entry", { id: "g", term: "G", slug: "g", definition: "D", language: "fr", audience: "patient", status: "published" }],
  ["source", { id: "s", type: "book", title: "S", status: "active" }],
  ["citation", { id: "q", sourceId: "s0", targetId: "e0", purpose: "supports", status: "active" }],
  ["media", { id: "m", type: "image", title: "M", status: "active", source: "m.png", visibility: "public" }],
];
const relationship: Content = { id: "r", sourceId: "e0", targetId: "s0", type: "explains", strength: "strong" };
const contentOf = (type: RawKnowledgeInputType) => contents.find(([t]) => t === type)![1];

/** Loads the content next to a public entity and source, which citations and relationships need. */
const load = (type: RawKnowledgeInputType, content: Content) => {
  const id = content.id as string;
  const dataset = loadKnowledgeDataset({
    id: "d",
    name: "d",
    inputs: [
      { type: "entity", content: { ...contentOf("entity"), id: "e0" } },
      { type: "source", content: { ...contentOf("source"), id: "s0" } },
      { type, sourcePath: "a.json", content },
    ],
  });
  const has = (lists: object) =>
    Object.entries(lists).some(([key, list]) => key !== "diagnostics" && Array.isArray(list) && list.some((x) => x.id === id));
  const policy = createExposurePolicy(dataset, "public");
  return {
    loaded: has(dataset),
    // Taxonomy terms and glossary entries are not in the exposed context; the policy still rules on their id.
    exposed: has(filterExposedContext(dataset, policy)) || policy.isNodeVisible(id),
    diagnostics: dataset.diagnostics,
    summary: dataset.diagnostics.map((d) => [d.severity, d.code, d.field]),
  };
};

const INEFFECTIVE = "GC_LOADER_FIELD_INEFFECTIVE";
const MISSPELLED = "GC_LOADER_FIELD_MISSPELLED";
const UNKNOWN = "GC_LOADER_FIELD_UNKNOWN";

describe.each(contents)("fields that look like they hide a %s", (type, content) => {
  it("is loaded and exposed without them", () => {
    expect(load(type, content)).toMatchObject({ loaded: true, exposed: true, summary: [] });
  });

  it.each([
    ["private", true],
    ["isPrivate", "true"],
    ["draft", true],
    ["draft", null],
    ["hidden", "oui"],
    ["archived", true],
    ["visible", false],
    ["public", false],
    ["published", "2027-01-01"],
  ])("refuses '%s: %s'", (name, value) => {
    const { loaded, summary, diagnostics } = load(type, { ...content, [name]: value });
    expect(loaded).toBe(false);
    expect(summary).toEqual([["error", INEFFECTIVE, name]]);
    expect(diagnostics[0]).toMatchObject({ inputId: content.id, sourcePath: "a.json" });
  });

  it.each([
    ["visiblity", "private"],
    ["Visibility", "private"],
    ["statut", "draft"],
  ])("refuses the misspelling '%s'", (name, value) => {
    const { loaded, summary } = load(type, { ...content, [name]: value });
    expect(loaded).toBe(false);
    expect(summary).toEqual([["error", MISSPELLED, name]]);
  });

  it("refuses them in a 'metadata' block, where custom fields stay allowed", () => {
    for (const [metadata, code] of [
      [{ visibility: "private" }, MISSPELLED],
      [{ private: true }, INEFFECTIVE],
    ] as const) {
      const { loaded, summary } = load(type, { ...content, metadata });
      expect(loaded).toBe(false);
      expect(summary).toEqual([["error", code, `metadata.${Object.keys(metadata)[0]}`]]);
    }
    expect(load(type, { ...content, metadata: { team: "a", public: "patients" } })).toMatchObject({ loaded: true, summary: [] });
  });

  it("only warns about values that hide nothing", () => {
    for (const [name, value] of [["draft", false], ["public", true]] as const) {
      const { loaded, exposed, summary } = load(type, { ...content, [name]: value });
      expect([loaded, exposed]).toEqual([true, true]);
      expect(summary).toEqual([["warning", UNKNOWN, name]]);
    }
  });

  it("gives advice that hides the content once followed", () => {
    for (const name of ["draft", "private", "internal", "archived"]) {
      const { diagnostics } = load(type, { ...content, [name]: true });
      const [, field, value] = /use '(\w+): (\w+)'/.exec(diagnostics[0].message)!;
      const followed = load(type, { ...content, [field]: value });
      expect(followed).toMatchObject({ loaded: true, exposed: false, summary: [] });
    }
  });
});

describe("advice that depends on the type", () => {
  it("names a status and a date field that the type has", () => {
    const message = (type: RawKnowledgeInputType, fields: Content) => {
      const { message, recommendation } = load(type, { ...contentOf(type), ...fields }).diagnostics[0];
      return `${message} ${recommendation}`;
    };
    expect(message("collection", { archived: true })).toContain("'status: archived'");
    expect(message("entity", { archived: true })).toContain("'status: deprecated'");
    expect(message("collection", { published: "2027" })).toContain("'publishedAt'");
    expect(message("source", { published: "2019" })).toContain("'publicationDate'");
    expect(message("entity", { published: "2019" })).not.toContain("publication date");
  });
});

describe("a relationship, which has no visibility of its own", () => {
  it.each([
    ["visibility", "private"],
    ["visiblity", "private"],
    ["status", "draft"],
    ["private", true],
    ["public", false],
  ])("is refused with '%s: %s'", (name, value) => {
    const { loaded, summary, diagnostics } = load("relationship", { ...relationship, [name]: value });
    expect(loaded).toBe(false);
    expect(summary).toEqual([["error", INEFFECTIVE, name]]);
    expect(diagnostics[0].message).toContain("one of its two ends");
  });

  it.each([
    ["visibility", "public"],
    ["status", "active"],
    ["draft", false],
  ])("is loaded with a warning for '%s: %s'", (name, value) => {
    const { loaded, summary } = load("relationship", { ...relationship, [name]: value });
    expect(loaded).toBe(true);
    expect(summary).toEqual([["warning", UNKNOWN, name]]);
  });
});

describe("a status or visibility written in the metadata of a knowledge object", () => {
  const object: Content = {
    id: "ko_a", slug: "a", title: "T", summary: "S", body: "B", language: "fr", version: "1", author: "x",
    createdAt: "2026-01-01", updatedAt: "2026-01-01",
  };

  it.each(["draft", "review", "archived"])("is refused when it asks to hide a published object: '%s'", (status) => {
    const { loaded, summary } = load("knowledge-object", { ...object, status: "published", metadata: { status } });
    expect(loaded).toBe(false);
    expect(summary).toEqual([["error", MISSPELLED, "metadata.status"]]);
  });

  it("is refused when it asks to hide an object whose own visibility is public", () => {
    const { loaded, summary } = load("knowledge-object", {
      ...object, status: "published", visibility: "public", metadata: { visibility: "private" },
    });
    expect(loaded).toBe(false);
    expect(summary).toEqual([["error", MISSPELLED, "metadata.visibility"]]);
  });

  it("still hides the object when it is the only visibility", () => {
    expect(load("knowledge-object", { ...object, status: "published", metadata: { visibility: "private" } })).toMatchObject({
      loaded: true, exposed: false, summary: [],
    });
    expect(load("knowledge-object", { ...object, status: "published", visibility: "private", metadata: { visibility: "public" } })).toMatchObject({
      loaded: true, exposed: false, summary: [],
    });
  });

  it("is accepted when it hides nothing more than the object's own status", () => {
    for (const [status, inner] of [["published", "published"], ["draft", "draft"], ["draft", "published"]]) {
      expect(load("knowledge-object", { ...object, status, metadata: { status: inner } })).toMatchObject({ loaded: true, summary: [] });
    }
  });
});
