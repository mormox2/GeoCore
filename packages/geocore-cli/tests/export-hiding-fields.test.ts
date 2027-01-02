import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { exportCommand } from "../src/commands/export.command.js";

const SECRET = "Protocole confidentiel";
const dates = { createdAt: "2026-01-01", updatedAt: "2026-01-01" };

const publicObject = {
  id: "ko_public", slug: "public", title: "Titre", summary: "Résumé.", body: "Texte public.", language: "fr",
  status: "published", version: "1.0.0", author: "dr_rtimi", entities: ["entity_a"], ...dates,
};
const related = { relatedObjectIds: ["ko_public"] };
const contents = {
  entity: { id: "entity_a", type: "concept", canonicalName: SECRET, definition: "D", language: "fr", status: "published", ...dates },
  collection: {
    id: "collection_a", slug: "c", title: SECRET, summary: "S", type: "guide", language: "fr", status: "published", version: "1.0.0",
    items: [{ objectId: "ko_public" }], ...dates,
  },
  source: { id: "source_a", type: "book", title: SECRET, status: "active", ...dates },
  citation: { id: "citation_a", sourceId: "source_b", targetId: "ko_public", purpose: "supports", status: "active", quote: SECRET, ...dates },
  media: { id: "media_a", type: "image", title: SECRET, altText: "A", status: "active", visibility: "public", source: "https://example.com/a.png", ...related, ...dates },
};

describe("geocore export with a field that only looks like it hides the content", () => {
  let root: string;
  let knowledgeDir: string;
  let outputDir: string;

  const write = (type: string, content: object) =>
    fs.writeFileSync(path.join(knowledgeDir, `${type}-${(content as { id: string }).id}.json`), JSON.stringify({ type, content }));
  const exported = () =>
    fs
      .readdirSync(outputDir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => fs.readFileSync(path.join(entry.parentPath, entry.name), "utf8"))
      .join("\n");

  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    root = fs.mkdtempSync(path.join(os.tmpdir(), "geocore-hiding-"));
    knowledgeDir = path.join(root, "knowledge");
    outputDir = path.join(root, "out");
    fs.mkdirSync(knowledgeDir);
    write("knowledge-object", publicObject);
    write("source", { id: "source_b", type: "book", title: "Livre", status: "active", ...dates });
    // Makes 'source_a' part of the export of the public object.
    write("citation", { id: "citation_b", sourceId: "source_a", targetId: "ko_public", purpose: "supports", status: "active", ...dates });
    write("source", { ...contents.source, title: "Source" });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it.each(Object.entries(contents))("refuses a private %s, and leaves it out of a forced export", async (type, content) => {
    write(type, content);
    await exportCommand({ knowledgeDir, outputDir, mode: "public" });
    expect(exported()).toContain(SECRET);
    fs.rmSync(outputDir, { recursive: true });

    write(type, { ...content, private: true });
    await expect(exportCommand({ knowledgeDir, outputDir, mode: "public" })).rejects.toThrow("not publishable");
    expect(fs.existsSync(outputDir)).toBe(false);

    await exportCommand({ knowledgeDir, outputDir, mode: "public", force: true });
    expect(exported()).toContain("ko_public");
    expect(exported()).not.toContain(SECRET);
  });

  it.each([{ consentStatus: "denied" }, { privacyLevel: "confidential" }])(
    "refuses public media with %o attached to a public object, and leaves it out of a forced export",
    async (clearance) => {
      write("media", { ...contents.media, ...clearance });
      await expect(exportCommand({ knowledgeDir, outputDir, mode: "public" })).rejects.toThrow("not publishable");
      expect(fs.existsSync(outputDir)).toBe(false);

      await exportCommand({ knowledgeDir, outputDir, mode: "public", force: true });
      expect(exported()).toContain("ko_public");
      expect(exported()).not.toMatch(/Protocole confidentiel|media_a|a\.png/);
    }
  );

  it("exports the rest when the withheld media is attached to nothing", async () => {
    write("media", { ...contents.media, relatedObjectIds: [], consentStatus: "denied" });
    await exportCommand({ knowledgeDir, outputDir, mode: "public" });
    expect(exported()).toContain("ko_public");
    expect(exported()).not.toMatch(/Protocole confidentiel|media_a|a\.png/);
  });
});
