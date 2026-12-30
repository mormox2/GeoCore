import * as fs from "fs";
import * as path from "path";
import { CliError } from "../utils/cli-error.js";
import { matchesExclude, matchesGlob } from "./glob.js";

export async function discoverKnowledgeFiles(input: {
  knowledgeDir: string;
  include?: string[];
  exclude?: string[];
}): Promise<string[]> {
  const { knowledgeDir, include = ["**/*.md", "**/*.json"], exclude = [] } = input;

  if (!fs.existsSync(knowledgeDir)) {
    throw new CliError("FILESYSTEM_ERROR", `Knowledge directory not found: ${knowledgeDir}`);
  }

  const files: string[] = [];

  function scan(dir: string) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith(".")) {
        continue;
      }
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        scan(fullPath);
      } else if (entry.isFile()) {
        files.push(fullPath);
      }
    }
  }

  scan(knowledgeDir);

  const filtered = files.filter((file) => {
    const relativePath = path.relative(knowledgeDir, file);
    return (
      include.some((pattern) => matchesGlob(relativePath, pattern)) &&
      !exclude.some((pattern) => matchesExclude(relativePath, pattern))
    );
  });

  return filtered.sort();
}
