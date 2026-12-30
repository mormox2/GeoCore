import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { StaticExportAsset, StaticExportBundle } from "@mormo_mossaab/geocore";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { exportCommand } from "../src/commands/export.command.js";
import { runCli } from "../src/cli.js";
import { isSafePath } from "../src/fs/fs-utils.js";
import { writeExportBundle } from "../src/fs/write-export-bundle.js";
import { formatExportSummary } from "../src/output/format-export-summary.js";

let root: string;
let knowledgeDir: string;
let outputDir: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "geocore-export-"));
  knowledgeDir = path.join(root, "knowledge");
  outputDir = path.join(root, "out");
  fs.mkdirSync(knowledgeDir);
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

function writeObject(name: string, extra: { status?: string; visibility?: string; language?: string } = {}): void {
  const { status = "published", visibility = "public", language = "fr" } = extra;
  fs.writeFileSync(
    path.join(knowledgeDir, `${name}.md`),
    `---
id: ko_${name}
slug: ${name}
title: Titre ${name}
summary: Résumé ${name}
language: ${language}
status: ${status}
visibility: ${visibility}
version: 1.0.0
author: dr_rtimi
---
Le détartrage n'abîme pas les dents.`,
    "utf8"
  );
}

function asset(assetPath: string, content: string | Record<string, unknown> = "x"): StaticExportAsset {
  return {
    id: `asset-${assetPath}`,
    type: "text",
    path: assetPath,
    content,
    mimeType: "text/plain",
    encoding: "utf-8",
    sourceIds: [],
    visibility: "public",
    generatedAt: "2026-06-25T10:00:00Z",
    diagnostics: [],
  };
}

function bundleOf(...paths: string[]): StaticExportBundle {
  const manifest = {
    id: "manifest-1",
    bundleId: "b",
    siteName: "Site",
    assets: [...paths, "manifest.json"].map((p) => ({ path: p })),
    generatedAt: "2026-06-25T10:00:00Z",
  };
  return {
    id: "b",
    siteName: "Site",
    generatedAt: "2026-06-25T10:00:00Z",
    manifest: { ...manifest, assets: [] },
    diagnostics: [],
    assets: [...paths.map((p) => asset(p)), asset("manifest.json", manifest)],
  };
}

function writeManifest(paths: unknown[]): void {
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, "manifest.json"), JSON.stringify({ assets: paths.map((p) => ({ path: p })) }));
}

describe("geocore export removes what the previous export published", () => {
  it.each([
    ["private", { visibility: "private" }],
    ["draft", { status: "draft" }],
  ])("removes the files of an object that became %s", async (_label, change) => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    writeObject("garde");
    writeObject("retire");
    await exportCommand({ knowledgeDir, outputDir });
    const stale = ["md", "json", "schema.json"].map((ext) => path.join(outputDir, "fr", `retire.${ext}`));
    for (const file of stale) expect(fs.existsSync(file)).toBe(true);

    writeObject("retire", change);
    const result = await exportCommand({ knowledgeDir, outputDir });

    for (const file of stale) expect(fs.existsSync(file)).toBe(false);
    expect(result.removedFiles).toEqual([...stale].sort());
    expect(fs.existsSync(path.join(outputDir, "fr", "garde.md"))).toBe(true);
  });

  it("lists the removed files in the summary and in --json", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    writeObject("garde");
    writeObject("retire");
    await exportCommand({ knowledgeDir, outputDir });

    writeObject("retire", { status: "draft" });
    log.mockClear();
    expect(await runCli(["export", "--knowledge-dir", knowledgeDir, "--output-dir", outputDir, "--json"])).toBe(0);
    const removed = JSON.parse(String(log.mock.calls[0][0])).removedFiles;
    expect(removed).toContain(path.join(outputDir, "fr", "retire.md"));

    const summary = formatExportSummary({ bundle: bundleOf("a.md"), writtenFiles: [], removedFiles: removed });
    expect(summary).toContain("Removed files: 3");
    expect(summary).toContain(path.join(outputDir, "fr", "retire.md"));
  });

  it("removes nothing when the export is refused", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    writeObject("garde");
    writeObject("retire");
    await exportCommand({ knowledgeDir, outputDir });

    writeObject("retire", { status: "draft" });
    fs.writeFileSync(path.join(knowledgeDir, "casse.md"), "---\nid: ko_casse\nslug: casse\ntitle: Casse\nlanguage: fr\nstatus: published\n---\nx");
    await expect(exportCommand({ knowledgeDir, outputDir })).rejects.toThrow(/not publishable/);
    expect(fs.existsSync(path.join(outputDir, "fr", "retire.md"))).toBe(true);
  });
});

describe("writeExportBundle cleanup safety", () => {
  it("keeps files that the previous manifest does not list, and their directories", async () => {
    await writeExportBundle({ bundle: bundleOf("keep.md", "a/stale.md", "b/c/stale.md"), outputDir });
    fs.writeFileSync(path.join(outputDir, "a", "mine.txt"), "mine");
    fs.writeFileSync(path.join(outputDir, "robots.txt"), "mine");

    const result = await writeExportBundle({ bundle: bundleOf("keep.md"), outputDir });

    expect(result.removedFiles).toEqual([path.join(outputDir, "a", "stale.md"), path.join(outputDir, "b", "c", "stale.md")]);
    expect(fs.readFileSync(path.join(outputDir, "a", "mine.txt"), "utf8")).toBe("mine");
    expect(fs.existsSync(path.join(outputDir, "robots.txt"))).toBe(true);
    // Directories left empty by the cleanup go away; the output directory itself stays.
    expect(fs.existsSync(path.join(outputDir, "b"))).toBe(false);
    expect(fs.readdirSync(outputDir).sort()).toEqual(["a", "keep.md", "manifest.json", "robots.txt"]);
  });

  it("removes nothing when there is no previous manifest", async () => {
    fs.mkdirSync(outputDir);
    fs.writeFileSync(path.join(outputDir, "old.md"), "old");
    const result = await writeExportBundle({ bundle: bundleOf("new.md"), outputDir });
    expect(result.removedFiles).toEqual([]);
    expect(fs.existsSync(path.join(outputDir, "old.md"))).toBe(true);
  });

  it("never follows a manifest path outside the output directory", async () => {
    const sibling = path.join(root, "out-evil");
    fs.mkdirSync(sibling);
    const outside = path.join(root, "outside.md");
    const inSibling = path.join(sibling, "x.md");
    fs.writeFileSync(outside, "keep");
    fs.writeFileSync(inSibling, "keep");
    writeManifest(["../outside.md", "../out-evil/x.md", outside, "sub/../../outside.md", "", ".", 42, null]);

    const result = await writeExportBundle({ bundle: bundleOf("new.md"), outputDir });

    expect(result.removedFiles).toEqual([]);
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(fs.existsSync(outside)).toBe(true);
    expect(fs.existsSync(inSibling)).toBe(true);
  });

  it("never deletes through a link that leaves the output directory", async () => {
    const elsewhere = path.join(root, "elsewhere");
    fs.mkdirSync(elsewhere);
    fs.writeFileSync(path.join(elsewhere, "x.md"), "keep");
    writeManifest(["linked/x.md"]);
    fs.symlinkSync(elsewhere, path.join(outputDir, "linked"), "junction");

    const result = await writeExportBundle({ bundle: bundleOf("new.md"), outputDir });

    expect(result.removedFiles).toEqual([]);
    expect(fs.existsSync(path.join(elsewhere, "x.md"))).toBe(true);
  });

  it("never deletes a directory listed as an asset", async () => {
    writeManifest(["folder"]);
    fs.mkdirSync(path.join(outputDir, "folder"));
    const result = await writeExportBundle({ bundle: bundleOf("new.md"), outputDir });
    expect(result.removedFiles).toEqual([]);
    expect(fs.existsSync(path.join(outputDir, "folder"))).toBe(true);
  });

  it("keeps a new file whose previous path only differs by case or spelling", async () => {
    await writeExportBundle({ bundle: bundleOf("fr/Page.md"), outputDir });
    await writeExportBundle({ bundle: bundleOf("fr/page.md"), outputDir });
    expect(fs.existsSync(path.join(outputDir, "fr", "page.md"))).toBe(true);

    writeManifest(["./fr//page.md"]);
    await writeExportBundle({ bundle: bundleOf("fr/page.md"), outputDir });
    expect(fs.existsSync(path.join(outputDir, "fr", "page.md"))).toBe(true);
  });

  it("warns when the previous manifest cannot be read", async () => {
    fs.mkdirSync(outputDir);
    fs.writeFileSync(path.join(outputDir, "manifest.json"), "{ broken");
    const result = await writeExportBundle({ bundle: bundleOf("new.md"), outputDir });
    expect(result.removedFiles).toEqual([]);
    expect(result.warnings.join("\n")).toContain("manifest.json");
  });
});

describe("path containment", () => {
  it("does not take a sibling directory with the same prefix for the output directory", async () => {
    await expect(writeExportBundle({ bundle: bundleOf("../out-evil/x.md"), outputDir })).rejects.toThrow(/Path traversal/);
    expect(fs.existsSync(path.join(root, "out-evil"))).toBe(false);
  });

  it("isSafePath compares whole path segments", () => {
    expect(isSafePath(outputDir, "a/b.md")).toBe(true);
    expect(isSafePath(outputDir, "..notes/b.md")).toBe(true);
    expect(isSafePath(outputDir, ".")).toBe(true);
    expect(isSafePath(outputDir, "../out-evil/x.md")).toBe(false);
    expect(isSafePath(outputDir, "..")).toBe(false);
    expect(isSafePath(outputDir, path.join(root, "other"))).toBe(false);
    // A drive or file-system root already ends with a separator.
    expect(isSafePath(path.parse(root).root, "a.md")).toBe(true);
  });
});
