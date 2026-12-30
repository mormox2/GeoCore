import { describe, it, expect, vi } from "vitest";
import type { StaticExportBundle } from "@mormo_mossaab/geocore";
import * as nodeFs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const failure = { active: false };
vi.mock("fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("fs")>();
  return {
    ...actual,
    unlinkSync: (file: string) => {
      if (failure.active) throw new Error("EBUSY: resource busy");
      actual.unlinkSync(file);
    },
  };
});

const { writeExportBundle } = await import("../src/fs/write-export-bundle.js");

function bundleOf(assetPath: string): StaticExportBundle {
  const common = {
    type: "text" as const,
    mimeType: "text/plain" as const,
    encoding: "utf-8" as const,
    sourceIds: [],
    visibility: "public" as const,
    generatedAt: "2026-06-25T10:00:00Z",
    diagnostics: [],
  };
  return {
    id: "b",
    siteName: "Site",
    generatedAt: "2026-06-25T10:00:00Z",
    manifest: { id: "m", bundleId: "b", siteName: "Site", assets: [], generatedAt: "2026-06-25T10:00:00Z" },
    diagnostics: [],
    assets: [
      { ...common, id: "a", path: assetPath, content: "x" },
      { ...common, id: "m", path: "manifest.json", content: { assets: [{ path: assetPath }, { path: "manifest.json" }] } },
    ],
  };
}

describe("a stale export file that cannot be deleted", () => {
  it("fails the export and keeps the previous manifest, so the next export retries", async () => {
    const outputDir = nodeFs.mkdtempSync(path.join(os.tmpdir(), "geocore-export-"));
    try {
      await writeExportBundle({ bundle: bundleOf("stale.md"), outputDir });
      const previous = nodeFs.readFileSync(path.join(outputDir, "manifest.json"), "utf8");

      failure.active = true;
      await expect(writeExportBundle({ bundle: bundleOf("new.md"), outputDir })).rejects.toThrow(/stale\.md.*may still be online/);
      expect(nodeFs.readFileSync(path.join(outputDir, "manifest.json"), "utf8")).toBe(previous);

      failure.active = false;
      const retry = await writeExportBundle({ bundle: bundleOf("new.md"), outputDir });
      expect(retry.removedFiles).toEqual([path.join(outputDir, "stale.md")]);
    } finally {
      failure.active = false;
      nodeFs.rmSync(outputDir, { recursive: true, force: true });
    }
  });
});
