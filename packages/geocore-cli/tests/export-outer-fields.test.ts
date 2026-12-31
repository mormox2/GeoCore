import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { exportCommand } from "../src/commands/export.command.js";
import { validateCommand } from "../src/commands/validate.command.js";

const SECRET = "Protocole confidentiel";

const object = (id: string, body: string) => ({
  id,
  slug: id.replace(/_/g, "-"),
  title: "Titre",
  summary: "Résumé.",
  body,
  language: "fr",
  status: "published",
  version: "1.0.0",
  author: "dr_rtimi",
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
});
const secretObject = object("ko_secret", SECRET);
const source = { id: "src_a", type: "book", title: "Livre", status: "active" };
const citation = { id: "cit_secret", sourceId: "src_a", targetId: "ko_public", purpose: "supports", status: "active", quote: SECRET };
const media = { id: "media_secret", type: "image", title: SECRET, status: "active", source: "a.png", visibility: "public", relatedObjectIds: ["ko_public"] };
const collection = {
  id: "col_secret", slug: "col", title: SECRET, summary: "S", type: "guide", language: "fr", status: "published", version: "1.0.0",
  items: [{ objectId: "ko_public" }],
};

describe("geocore export with a visibility written beside 'content'", () => {
  let root: string;
  let knowledgeDir: string;
  let outputDir: string;

  const write = (file: string, json: unknown) => fs.writeFileSync(path.join(knowledgeDir, file), JSON.stringify(json));

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "geocore-outer-"));
    knowledgeDir = path.join(root, "knowledge");
    outputDir = path.join(root, "out");
    fs.mkdirSync(knowledgeDir);
    write("public.json", { type: "knowledge-object", content: object("ko_public", "Texte public.") });
    write("source.json", { type: "source", content: source });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const exported = () =>
    fs
      .readdirSync(outputDir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => fs.readFileSync(path.join(entry.parentPath, entry.name), "utf8"))
      .join("\n");

  it.each([
    ["knowledge object", { type: "knowledge-object", visibility: "private", private: true, content: secretObject }],
    ["knowledge object without a type", { visibility: "private", content: secretObject }],
    ["knowledge object with a misspelling", { type: "knowledge-object", visiblity: "private", content: secretObject }],
    ["knowledge object with an outer status", { type: "knowledge-object", status: "draft", content: secretObject }],
    ["citation", { type: "citation", visibility: "private", content: citation }],
    ["citation list", { type: "citation", visibility: "private", content: [citation] }],
    ["media list", { type: "media", visibility: "private", content: [media] }],
    ["collection", { type: "collection", visibility: "private", content: collection }],
  ])("refuses a %s, and leaves it out of a forced export", async (_kind, json) => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    write("secret.json", json);
    await expect(exportCommand({ knowledgeDir, outputDir, mode: "public" })).rejects.toThrow("not publishable");
    expect(fs.existsSync(outputDir)).toBe(false);

    await exportCommand({ knowledgeDir, outputDir, mode: "public", force: true });
    expect(exported()).toContain("ko_public");
    expect(exported()).not.toContain(SECRET);
  });

  it("tells the author to move the field, in 'geocore validate'", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    write("secret.json", { type: "knowledge-object", visibility: "private", content: secretObject });
    await expect(validateCommand({ knowledgeDir })).rejects.toThrow();
    expect(log.mock.calls.flat().join("\n")).toContain("move it inside 'content'");
  });

  it("still exports a file with a harmless outer field", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    write("other.json", { $schema: "./x.json", type: "knowledge-object", comment: "x", content: object("ko_other", "Autre texte.") });
    await exportCommand({ knowledgeDir, outputDir, mode: "public" });
    expect(exported()).toContain("ko_other");
  });
});
