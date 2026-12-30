import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { exportCommand } from "../src/commands/export.command.js";

const SECRET = "Protocole confidentiel";

const fields = (id: string) => ({
  id,
  slug: id.replace(/_/g, "-"),
  title: "Titre",
  summary: "Résumé.",
  language: "fr",
  status: "published",
  version: "1.0.0",
  author: "dr_rtimi",
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
});

const markdown = (id: string, body: string, extra = "") =>
  `---\n${Object.entries(fields(id)).map(([key, value]) => `${key}: ${value}`).join("\n")}\n${extra}---\n${body}\n`;

describe("geocore export with a field that only looks like it hides the object", () => {
  let root: string;
  let knowledgeDir: string;
  let outputDir: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "geocore-ineffective-"));
    knowledgeDir = path.join(root, "knowledge");
    outputDir = path.join(root, "out");
    fs.mkdirSync(knowledgeDir);
    fs.writeFileSync(path.join(knowledgeDir, "public.md"), markdown("ko_public", "Texte public."));
  });

  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  const exported = () =>
    fs
      .readdirSync(outputDir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => fs.readFileSync(path.join(entry.parentPath, entry.name), "utf8"))
      .join("\n");

  it.each([
    ["Markdown", "secret.md", markdown("ko_secret", SECRET, "draft: true\n")],
    ["JSON", "secret.json", JSON.stringify({ ...fields("ko_secret"), body: SECRET, private: true })],
  ])("refuses a %s object and writes nothing", async (_kind, file, content) => {
    fs.writeFileSync(path.join(knowledgeDir, file), content);
    await expect(exportCommand({ knowledgeDir, outputDir, mode: "public" })).rejects.toThrow();
    expect(fs.existsSync(outputDir)).toBe(false);
  });

  it("leaves the object out of a forced export", async () => {
    fs.writeFileSync(path.join(knowledgeDir, "secret.md"), markdown("ko_secret", SECRET, "draft: true\n"));
    await exportCommand({ knowledgeDir, outputDir, mode: "public", force: true });
    const text = exported();
    expect(text).toContain("ko_public");
    expect(text).not.toContain("ko_secret");
    expect(text).not.toContain(SECRET);
  });

  it("still exports an object with 'draft: false'", async () => {
    fs.writeFileSync(path.join(knowledgeDir, "other.md"), markdown("ko_other", "Autre texte.", "draft: false\n"));
    await exportCommand({ knowledgeDir, outputDir, mode: "public" });
    expect(exported()).toContain("ko_other");
  });
});
