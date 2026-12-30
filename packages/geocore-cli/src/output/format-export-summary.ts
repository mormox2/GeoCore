import { StaticExportBundle } from "@mormo_mossaab/geocore";

export function formatExportSummary(input: {
  bundle: StaticExportBundle;
  writtenFiles?: string[];
  removedFiles?: string[];
}): string {
  const { bundle, writtenFiles = [], removedFiles = [] } = input;
  const lines: string[] = [];

  lines.push("GeoCore Export Summary");
  lines.push("");
  lines.push(`Assets: ${bundle.assets.length}`);
  lines.push(`Written files: ${writtenFiles.length}`);
  lines.push(`Removed files: ${removedFiles.length}`);
  lines.push("");

  for (const asset of bundle.assets) {
    lines.push(`- ${asset.path}`);
  }

  if (removedFiles.length > 0) {
    lines.push("");
    lines.push("Removed (produced by the previous export, no longer part of this one):");
    for (const file of removedFiles) {
      lines.push(`- ${file}`);
    }
  }

  return lines.join("\n");
}
