import * as fs from "fs";
import * as path from "path";
import { StaticExportBundle } from "@mormo_mossaab/geocore";
import { CliError, errorMessage } from "../utils/cli-error.js";
import { isSafePath } from "./fs-utils.js";
import { readPreviousExport, removeStaleExports } from "./remove-stale-exports.js";

/**
 * Writes the bundle, then removes the files that only the previous export produced (according
 * to its manifest.json), so that an object which is no longer public does not stay online.
 */
export async function writeExportBundle(input: {
  bundle: StaticExportBundle;
  outputDir: string;
}): Promise<{
  writtenFiles: string[];
  /** Files of the previous export that are no longer part of this one, now deleted. */
  removedFiles: string[];
  warnings: string[];
}> {
  const { bundle, outputDir } = input;
  const writtenFiles: string[] = [];

  const resolvedOutputDir = path.resolve(outputDir);

  for (const asset of bundle.assets) {
    if (!isSafePath(resolvedOutputDir, asset.path)) {
      throw new CliError(
        "FILESYSTEM_ERROR",
        `Path traversal detected: "${asset.path}" resolves outside of output directory "${outputDir}"`
      );
    }
  }

  const previous = readPreviousExport(resolvedOutputDir);

  const writeAsset = (asset: StaticExportBundle["assets"][number]): void => {
    const resolvedAssetPath = path.resolve(resolvedOutputDir, asset.path);
    const parentDir = path.dirname(resolvedAssetPath);
    if (!fs.existsSync(parentDir)) {
      fs.mkdirSync(parentDir, { recursive: true });
    }

    let fileContent: string;
    if (typeof asset.content === "string") {
      fileContent = asset.content;
    } else {
      fileContent = JSON.stringify(asset.content, null, 2);
    }

    try {
      fs.writeFileSync(resolvedAssetPath, fileContent, "utf8");
    } catch (err) {
      throw new CliError(
        "FILESYSTEM_ERROR",
        `Failed to write asset file ${resolvedAssetPath}: ${errorMessage(err)}`
      );
    }

    writtenFiles.push(resolvedAssetPath);
  };

  const manifestPath = path.join(resolvedOutputDir, "manifest.json");
  const isManifest = (asset: StaticExportBundle["assets"][number]): boolean =>
    path.resolve(resolvedOutputDir, asset.path) === manifestPath;

  // The manifest goes last: if writing or cleaning up fails, the previous one is still there
  // and the next export can finish removing the stale files.
  bundle.assets.filter((asset) => !isManifest(asset)).forEach(writeAsset);
  const removedFiles = removeStaleExports({
    outputDir: resolvedOutputDir,
    previousPaths: previous.assetPaths.filter((p) => path.resolve(resolvedOutputDir, p) !== manifestPath),
    writtenFiles,
  });
  bundle.assets.filter(isManifest).forEach(writeAsset);

  return {
    writtenFiles: writtenFiles.sort(),
    removedFiles,
    warnings: previous.warnings,
  };
}
