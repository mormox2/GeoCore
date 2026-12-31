import { describe, it, expect } from "vitest";
import { loadKnowledgeDataset } from "../src/loader/knowledge-loader.js";
import type { RawKnowledgeInput, RawKnowledgeInputType } from "../src/types/knowledge-loader.js";

const dates = { createdAt: "2026-01-01", updatedAt: "2026-01-01" };
const object = {
  id: "ko_a",
  slug: "a",
  title: "T",
  summary: "S",
  body: "Corps.",
  language: "fr",
  status: "published",
  version: "1.0.0",
  author: "x",
  ...dates,
};

const contents: [RawKnowledgeInputType, unknown][] = [
  ["knowledge-object", object],
  ["markdown", `---\n${Object.entries(object).map(([k, v]) => `${k}: ${v}`).join("\n")}\n---\nCorps.`],
  ["entity", { id: "e", type: "concept", canonicalName: "E", status: "published" }],
  ["collection", { id: "c", slug: "c", title: "C", summary: "S", type: "guide", language: "fr", status: "published", version: "1", items: [] }],
  ["taxonomy-term", { id: "t", type: "topic", slug: "t", label: "T", description: "D", status: "published" }],
  ["glossary-entry", { id: "g", term: "G", slug: "g", definition: "D", language: "fr", audience: "patient", status: "published" }],
  ["source", { id: "s", type: "book", title: "S", status: "active" }],
  ["citation", { id: "q", sourceId: "s", targetId: "ko_a", purpose: "supports", status: "active" }],
  ["media", { id: "m", type: "image", title: "M", status: "active", source: "m.png", visibility: "public" }],
  ["relationship", { id: "r", sourceId: "ko_a", targetId: "e", type: "explains", strength: "strong" }],
];

const load = (inputs: RawKnowledgeInput[]) => {
  const dataset = loadKnowledgeDataset({ id: "d", name: "d", inputs });
  const count = Object.entries(dataset).reduce(
    (sum, [key, value]) => (Array.isArray(value) && key !== "diagnostics" ? sum + value.length : sum),
    0
  );
  return { count, diagnostics: dataset.diagnostics };
};
const loadObject = (outerFields: Record<string, unknown>) =>
  load([{ type: "knowledge-object", sourcePath: "a.json", content: object, outerFields }]);

const MISPLACED = "GC_LOADER_FIELD_MISPLACED";
const UNKNOWN = "GC_LOADER_FIELD_UNKNOWN";

describe("fields written beside 'content'", () => {
  it.each(contents)("loads a %s without outer fields, and refuses it with an outer visibility", (type, content) => {
    expect(load([{ type, content }]).count).toBe(1);
    expect(load([{ type, content, outerFields: {} }]).count).toBe(1);

    const { count, diagnostics } = load([{ type, content, outerFields: { visibility: "private" } }]);
    expect(count).toBe(0);
    expect(diagnostics.map((d) => [d.severity, d.code, d.field])).toEqual([["error", MISPLACED, "visibility"]]);
  });

  it.each([
    ["visibility", "private", "move it inside 'content'"],
    ["visibility", "public", "move it inside 'content'"],
    ["status", "draft", "move it inside 'content'"],
    ["visiblity", "private", "as 'visibility'"],
    ["Visibilité", "private", "as 'visibility'"],
    ["statut", "draft", "as 'status'"],
    ["private", true, "'visibility: private' inside 'content'"],
    ["isPrivate", true, "'visibility: private' inside 'content'"],
    ["draft", true, "'status: draft' inside 'content'"],
    ["draft", false, "'status: draft' inside 'content'"],
    ["public", false, "'visibility: private' inside 'content'"],
    ["archived", true, "'status: archived' inside 'content'"],
    ["internal", null, "'visibility: internal' inside 'content'"],
  ])("refuses '%s: %s' and says what to do", (key, value, advice) => {
    const { count, diagnostics } = loadObject({ [key]: value });
    expect(count).toBe(0);
    expect(diagnostics.map((d) => [d.severity, d.code, d.field, d.inputId, d.sourcePath])).toEqual([
      ["error", MISPLACED, key, "ko_a", "a.json"],
    ]);
    expect(diagnostics[0].message).toContain(advice);
  });

  it("looks inside outer blocks, such as a misplaced metadata", () => {
    for (const [outerFields, field] of [
      [{ metadata: { visibility: "private" } }, "metadata.visibility"],
      [{ metadata: { seo: { hidden: true } } }, "metadata.seo.hidden"],
    ] as const) {
      const { count, diagnostics } = loadObject(outerFields);
      expect(count).toBe(0);
      expect(diagnostics.filter((d) => d.severity === "error").map((d) => [d.code, d.field])).toEqual([[MISPLACED, field]]);
    }
  });

  it("does not advise moving the field into a relationship, which has no visibility of its own", () => {
    const [type, content] = contents[contents.length - 1];
    for (const outerFields of [{ visibility: "private" }, { draft: true }]) {
      const { diagnostics } = load([{ type, content, outerFields }]);
      expect(diagnostics[0].message).not.toContain("inside 'content'");
      expect(diagnostics[0].message).toContain("relationship");
    }
  });

  it("only warns about other fields and still loads the object", () => {
    const { count, diagnostics } = loadObject({ title: "Autre", metadata: { topics: ["a"] } });
    expect(count).toBe(1);
    expect(diagnostics.map((d) => [d.severity, d.code, d.field])).toEqual([
      ["warning", UNKNOWN, "title"],
      ["warning", UNKNOWN, "metadata"],
    ]);
    expect(diagnostics[0].message).toContain("beside 'content'");
  });

  it("refuses every item of a list but reports the shared field once", () => {
    const [, citation] = contents.find(([type]) => type === "citation")!;
    const outerFields = { visibility: "private" };
    const inputs = ["q1", "q2"].map((id): RawKnowledgeInput => ({
      id,
      type: "citation",
      content: { ...(citation as object), id },
      outerFields,
    }));
    const { count, diagnostics } = load(inputs);
    expect(count).toBe(0);
    expect(diagnostics.map((d) => d.code)).toEqual([MISPLACED]);
  });

  it("does not add advice about 'content' when 'content' itself is unusable", () => {
    const { count, diagnostics } = load([
      { type: "knowledge-object", content: "Corps.", outerFields: { title: "T", visibility: "private" } },
    ]);
    expect(count).toBe(0);
    expect(diagnostics.map((d) => d.code)).toEqual(["GC_LOADER_INPUT_CONTENT_INVALID"]);
  });
});
