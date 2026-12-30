import * as fs from "fs";
import * as path from "path";
import { CliError, errorMessage } from "../utils/cli-error.js";
import { isSafePath } from "./fs-utils.js";

const MANIFEST_FILE = "manifest.json";

export type PreviousExport = {
  /** Asset paths listed by the previous manifest, relative to the output directory. */
  assetPaths: string[];
  warnings: string[];
};

/**
 * Reads which files the previous export produced. Must run before the new manifest is written.
 */
export function readPreviousExport(outputDir: string): PreviousExport {
  const manifestPath = path.join(outputDir, MANIFEST_FILE);
  if (!fs.existsSync(manifestPath)) return { assetPaths: [], warnings: [] };

  let assets: unknown;
  try {
    const manifest: unknown = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    assets = (manifest as { assets?: unknown } | null)?.assets;
  } catch {
    assets = undefined;
  }
  if (!Array.isArray(assets)) {
    return {
      assetPaths: [],
      warnings: [
        `The previous ${manifestPath} is not a readable export manifest: files left by earlier exports were not removed. Check the output directory by hand.`,
      ],
    };
  }

  const paths = assets
    .map((asset: unknown) => (asset as { path?: unknown } | null)?.path)
    .filter((p): p is string => typeof p === "string");
  const assetPaths = paths.filter((p) => isSafePath(outputDir, p));
  const ignored = paths.length - assetPaths.length;
  return {
    assetPaths,
    warnings:
      ignored > 0
        ? [`Ignored ${ignored} path(s) of the previous ${manifestPath} that point outside of the output directory.`]
        : [],
  };
}

/**
 * Deletes the files of the previous export that the new one did not write again, then the
 * directories this leaves empty. Nothing else in the output directory is touched.
 */
export function removeStaleExports(input: {
  outputDir: string;
  previousPaths: string[];
  writtenFiles: string[];
}): string[] {
  const { outputDir, previousPaths, writtenFiles } = input;
  const written = new Set(writtenFiles);
  const candidates = [...new Set(previousPaths.map((p) => path.resolve(outputDir, p)))].filter((f) => !written.has(f));
  if (candidates.length === 0) return [];

  // Real paths, because "Page.md" and "page.md" are one file on Windows and macOS, and because
  // a linked directory may lead out of the output directory.
  const realOutputDir = fs.realpathSync.native(outputDir);
  const realWritten = new Set(writtenFiles.map((f) => fs.realpathSync.native(f)));
  const removed: string[] = [];

  for (const file of candidates) {
    if (!isRemovable(file, realOutputDir, realWritten)) continue;
    try {
      fs.unlinkSync(file);
    } catch (err) {
      throw new CliError(
        "FILESYSTEM_ERROR",
        `Failed to remove ${file}, which is no longer part of the export and may still be online: ${errorMessage(err)}`
      );
    }
    removed.push(file);
  }

  for (const file of removed) removeEmptyParents(path.dirname(file), outputDir);
  return removed.sort();
}

function isRemovable(file: string, realOutputDir: string, realWritten: Set<string>): boolean {
  let realFile: string;
  try {
    if (!fs.lstatSync(file).isFile()) return false;
    realFile = fs.realpathSync.native(file);
  } catch {
    return false; // already gone
  }
  return isSafePath(realOutputDir, realFile) && !realWritten.has(realFile);
}

function removeEmptyParents(startDir: string, outputDir: string): void {
  for (let dir = startDir; dir !== outputDir && isSafePath(outputDir, dir); dir = path.dirname(dir)) {
    try {
      fs.rmdirSync(dir); // refuses a directory that is not empty
    } catch {
      return;
    }
  }
}
