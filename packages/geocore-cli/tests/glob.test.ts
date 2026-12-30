import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { discoverKnowledgeFiles } from "../src/fs/discover-files.js";
import { matchesGlob } from "../src/fs/glob.js";

describe("matchesGlob", () => {
  it.each([
    ["**/*.md", "a.md", true],
    ["**/*.md", "fr/deep/a.md", true],
    ["**/*.md", "a.json", false],
    ["**/*.md", "a.md.bak", false],
    ["**/*.draft.md", "fr/x.draft.md", true],
    ["*.md", "a.md", true],
    ["*.md", "fr/a.md", false],
    ["**/drafts/**", "drafts/a.md", true],
    ["**/drafts/**", "fr/drafts/deep/a.md", true],
    ["**/drafts/**", "fr/my-drafts/a.md", false],
    ["drafts/**", "drafts/a.md", true],
    ["drafts/**", "fr/drafts/a.md", false],
    ["fr/**/a.md", "fr/a.md", true],
    ["fr/**/a.md", "fr/x/y/a.md", true],
    ["fr/**/a.md", "frx/a.md", false],
    ["**", "fr/a.md", true],
    ["fr/a?.md", "fr/a1.md", true],
    ["fr/a?.md", "fr/a.md", false],
    ["fr?a.md", "fr/a.md", false],
    ["**/*.{md,json}", "fr/a.json", true],
    ["**/*.{md,json}", "fr/a.txt", false],
    ["{fr/drafts,private}/**", "fr/drafts/a.md", true],
    ["{fr/drafts,private}/**", "private/a.md", true],
    ["{a,b{1,2}}.md", "b2.md", true],
    ["fr/a.md", "fr/a.md", true],
    ["fr/a.md", "x/fr/a.md", false],
    ["./fr/a.md", "fr/a.md", true],
    ["fr\\drafts\\**", "fr/drafts/a.md", true],
    ["fr/*.md", "fr\\a.md", true],
    // Characters that are special in regular expressions are literal.
    ["a+(b).md", "a+(b).md", true],
    ["a.md", "axmd", false],
    ["{a}.md", "{a}.md", true],
    ["{a.md", "{a.md", true],
  ])("%s on %s is %s", (pattern, file, expected) => {
    expect(matchesGlob(file, pattern)).toBe(expected);
  });
});

describe("discoverKnowledgeFiles include and exclude", () => {
  let dir: string;

  beforeEach(() => {
    // "drafts" in a parent directory must not matter: patterns apply inside the knowledge directory.
    dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "geocore-glob-")), "drafts", "knowledge");
    for (const file of ["a.md", "b.json", "c.draft.md", "note.txt", "fr/d.md", "fr/drafts/e.md", "drafts/f.md"]) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), "x");
    }
  });

  afterEach(() => fs.rmSync(path.resolve(dir, "../.."), { recursive: true, force: true }));

  const found = async (include?: string[], exclude?: string[]) =>
    (await discoverKnowledgeFiles({ knowledgeDir: dir, include, exclude })).map((f) => path.relative(dir, f).replace(/\\/g, "/"));

  it("keeps the behaviour of the default patterns", async () => {
    expect(await found(["**/*.md", "**/*.json"], ["**/*.draft.md"])).toEqual(
      ["a.md", "b.json", "drafts/f.md", "fr/d.md", "fr/drafts/e.md"]
    );
  });

  it("excludes drafts directories at any depth", async () => {
    expect(await found(undefined, ["**/drafts/**", "**/*.draft.md"])).toEqual(["a.md", "b.json", "fr/d.md"]);
  });

  it.each(["drafts", "drafts/"])("excludes the content of any directory named literally as %s", async (pattern) => {
    expect(await found(["**/*.md"], [pattern])).toEqual(["a.md", "c.draft.md", "fr/d.md"]);
  });

  it("anchors a literal exclude that starts with ./ to the knowledge directory", async () => {
    expect(await found(["**/*.md"], ["./drafts"])).toEqual(["a.md", "c.draft.md", "fr/d.md", "fr/drafts/e.md"]);
  });

  it.each(["e.md", "drafts/e.md"])("excludes the literal file %s at any depth", async (pattern) => {
    expect(await found(["**/*.md"], [pattern])).not.toContain("fr/drafts/e.md");
  });
});
