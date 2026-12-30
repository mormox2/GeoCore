import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { parseSimpleFrontmatter } from "../src/loader/frontmatter-parser.js";
import { loadMarkdownKnowledge } from "../src/loader/load-markdown-knowledge.js";

const parse = (yaml: string) => parseSimpleFrontmatter(`---\n${yaml}\n---\nCorps.`);
const data = (yaml: string) => {
  const result = parse(yaml);
  expect(result.diagnostics).toEqual([]);
  return result.data;
};
const codes = (yaml: string) => parse(yaml).diagnostics.map((d) => [d.severity, d.code]);

const UNSUPPORTED = [["error", "GC_LOADER_FRONTMATTER_UNSUPPORTED"]];
const MALFORMED = [["error", "GC_LOADER_FRONTMATTER_MALFORMED"]];

describe("frontmatter scalars", () => {
  it("removes the surrounding quotes and decodes escapes", () => {
    expect(data(`language: "fr"\ntitle: 'L''émail : mythe ou réalité ?'\nsummary: "Dit \\"sain\\" \\u00e9mail\\\\"`)).toEqual({
      language: "fr",
      title: "L'émail : mythe ou réalité ?",
      summary: 'Dit "sain" émail\\',
    });
  });

  it("keeps quotes and apostrophes that are inside a plain value", () => {
    expect(data(`title: L'émail dit "sain"\nsummary: Un « bon » détartrage`)).toEqual({
      title: `L'émail dit "sain"`,
      summary: "Un « bon » détartrage",
    });
  });

  it("keeps dates, versions, numbers and booleans as strings", () => {
    expect(data("createdAt: 2026-06-27T17:22:08Z\nupdatedAt: 2026-06-25\nversion: 1.0\nx: 010\ny: true")).toEqual({
      createdAt: "2026-06-27T17:22:08Z",
      updatedAt: "2026-06-25",
      version: "1.0",
      x: "010",
      y: "true",
    });
  });

  it("removes comments but keeps '#' and ':' that belong to the value", () => {
    expect(
      data(
        [
          "# en-tête",
          "visibility: private # à relire",
          'title: "Prix # 1" # commentaire',
          "canonicalUrl: https://rtimidental.tn/fr/page#section?a=b:c",
          "summary: Gingivite : causes, signes",
          "slug: c#-notes",
          "empty: # rien",
        ].join("\n")
      )
    ).toEqual({
      visibility: "private",
      title: "Prix # 1",
      canonicalUrl: "https://rtimidental.tn/fr/page#section?a=b:c",
      summary: "Gingivite : causes, signes",
      slug: "c#-notes",
      empty: "",
    });
  });

  it("keeps an ambiguous '#word' and says so", () => {
    const { data: parsed, diagnostics } = parse("title: Extraction de la dent #14");
    expect(parsed.title).toBe("Extraction de la dent #14");
    expect(diagnostics.map((d) => [d.severity, d.code, d.field])).toEqual([["warning", "GC_LOADER_FRONTMATTER_AMBIGUOUS", "title"]]);
  });

  it("accepts CRLF line endings, a missing space after the colon and quoted keys", () => {
    const { data: parsed, body, diagnostics } = parseSimpleFrontmatter('---\r\nid:ko_a\r\n"title": T\r\ntags:\r\n  - a\r\n---\r\nCorps.');
    expect(diagnostics).toEqual([]);
    expect(parsed).toEqual({ id: "ko_a", title: "T", tags: ["a"] });
    expect(body).toBe("Corps.");
  });
});

describe("frontmatter lists", () => {
  it("reads block lists, indented or not", () => {
    expect(data(`tags:\n  - a\n  - "b, c" # note\n\n  - https://x.tn/#d\nentities:\n- entity_a\n- 'entity_b'\ntitle: T`)).toEqual({
      tags: ["a", "b, c", "https://x.tn/#d"],
      entities: ["entity_a", "entity_b"],
      title: "T",
    });
  });

  it("reads inline lists", () => {
    expect(data(`tags: [a, "b, c", 'd'] # note\naliases: [ x , y, ]\ncategories: []`)).toEqual({
      tags: ["a", "b, c", "d"],
      aliases: ["x", "y"],
      categories: [],
    });
  });

  it("still reads comma-separated values of the known list fields, quoted or not", () => {
    expect(data(`entities: entity_a, entity_b # deux\ntags: "a, b"\ntopics: "c, d", e\ncitations: "cit_a"\ndomains:`)).toEqual({
      entities: ["entity_a", "entity_b"],
      tags: ["a", "b"],
      topics: ["c, d", "e"],
      citations: ["cit_a"],
      domains: [],
    });
  });

  it("reads a list of flat maps", () => {
    expect(data(`relationships:\n  - type: "explains"\n    targetId: "entity_scaling"\n  - type: mentions\n    targetId: entity_tartar`)).toEqual({
      relationships: [
        { type: "explains", targetId: "entity_scaling" },
        { type: "mentions", targetId: "entity_tartar" },
      ],
    });
  });

  it("refuses a map where a list of texts is expected", () => {
    expect(codes("tags:\n  - Attention: danger")).toEqual(UNSUPPORTED);
  });
});

describe("frontmatter maps", () => {
  it("does not let a nested key overwrite a top-level one", () => {
    expect(data("title: Titre\nseo:\n  title: SEO\n  keywords: a, b\n  # note\n  description: 'D'\nslug: s")).toEqual({
      title: "Titre",
      seo: { title: "SEO", keywords: ["a", "b"], description: "D" },
      slug: "s",
    });
  });

  it("reads lists inside a map", () => {
    expect(data("ai:\n  keyTakeaways:\n    - Un, deux\n    - Trois\n  confidence: high")).toEqual({
      ai: { keyTakeaways: ["Un, deux", "Trois"], confidence: "high" },
    });
  });

  it("reads the examples given in the documentation", () => {
    for (const doc of ["docs/PLAYBOOK_DOMAIN_AUTHORING.md", "specs/0004-metadata-engine.md"]) {
      const text = readFileSync(new URL(`../../../${doc}`, import.meta.url), "utf8");
      const examples = [...text.matchAll(/^```(?:yaml|markdown)\r?\n(?:---\r?\n)?(id: [\s\S]*?)\r?\n(?:---|```)/gm)].map((m) => m[1]);
      expect(examples.length).toBeGreaterThan(0);
      for (const example of examples) {
        const { data: parsed, diagnostics } = parse(example);
        expect(diagnostics).toEqual([]);
        expect(parsed.id).toMatch(/^\w+$/);
      }
    }
  });

  it("passes nested seo, ai and metadata blocks to the object metadata", () => {
    const { object, diagnostics } = loadMarkdownKnowledge({
      type: "markdown",
      content: `---
id: "ko_a"
slug: a
title: "Titre"
summary: S
language: "fr"
status: "published"
visibility: "internal"
version: "1.0.0"
author: "Dr Mossaab Rtimi"
createdAt: 2026-01-01
updatedAt: 2026-01-01
entities:
  - "entity_scaling"
seo:
  title: SEO
ai:
  confidence: high
metadata:
  owner: RTimi Dental
---
Corps.`,
    });
    expect(diagnostics).toEqual([]);
    expect(object).toMatchObject({
      title: "Titre",
      language: "fr",
      visibility: "internal",
      metadata: { entities: ["entity_scaling"], seo: { title: "SEO" }, ai: { confidence: "high" }, owner: "RTimi Dental" },
    });
  });
});

describe("frontmatter that cannot be read safely", () => {
  it.each([
    ["block scalar", "summary: |\n  ligne 1\n  ligne 2"],
    ["folded scalar", "summary: >-\n  ligne 1"],
    ["inline map", "seo: { title: SEO }"],
    ["nested inline list", "tags: [a, [b]]"],
    ["map in an inline list", "tags: [a: b]"],
    ["anchor", "title: &t Titre"],
    ["alias", "title: *t"],
    ["tag", "version: !!str 1"],
    ["complex key", "? a\nid: x"],
    ["merge key", "<<: x"],
  ])("reports an unsupported %s", (_name, yaml) => {
    expect(codes(yaml)[0]).toEqual(UNSUPPORTED[0]);
  });

  it.each([
    ["unterminated double quote", 'title: "abc'],
    ["unterminated single quote", "title: 'abc"],
    ["text after a quoted value", 'title: "Gingivite" : définition'],
    ["unknown escape", 'title: "a\\qb"'],
    ["unterminated inline list", "tags: [a, b"],
    ["empty inline list item", "tags: [a,,b]"],
    ["text after an inline list", "title: [Brouillon] Implant"],
    ["indented line after a scalar", "summary: ligne 1\n  suite"],
    ["indented key after a scalar", "title: A\n  slug: b"],
    ["duplicate key", "visibility: private\nvisibility: public"],
    ["tab indentation", "seo:\n\ttitle: x"],
    ["inconsistent list indentation", "tags:\n  - a\n - b"],
    ["list without a key", "- a\n- b"],
    ["mixed list and map", "tags:\n  - a\n  b: c"],
    ["prototype key", "__proto__: x"],
  ])("reports %s as malformed", (_name, yaml) => {
    const found = codes(yaml);
    expect(found[0]).toEqual(MALFORMED[0]);
  });

  it("tells where the problem is", () => {
    const { diagnostics } = loadMarkdownKnowledge({
      type: "markdown",
      sourcePath: "fr/a.md",
      content: `---\nid: ko_a\nsummary: |\n  x\n---\nCorps.`,
    });
    expect(diagnostics[0]).toMatchObject({ sourcePath: "fr/a.md", field: "summary" });
    expect(diagnostics[0].message).toMatch(/^Line 3: /);
    expect(diagnostics[0].recommendation).toBeTruthy();
  });

  it("reports each problem once and does not load the object", () => {
    const { diagnostics, object } = loadMarkdownKnowledge({
      type: "markdown",
      content: `---\nid: ko_a\nsummary: |\n  un : deux\n  - trois\nslug: "a\n---\nCorps.`,
    });
    expect(object).toBeUndefined();
    expect(diagnostics.map((d) => d.field)).toEqual(["summary", "slug"]);
  });
});
