import * as fs from "fs";
import * as path from "path";
import { GeoCoreCliConfig } from "./geocore-config.js";
import { DEFAULT_CONFIG } from "./default-config.js";
import { CliError, errorMessage } from "../utils/cli-error.js";

export function loadConfig(
  configPath?: string,
  flags?: {
    knowledgeDir?: string;
    outputDir?: string;
    siteUrl?: string;
    language?: string;
    mode?: "public" | "internal";
    failFast?: boolean;
  }
): GeoCoreCliConfig {
  let fileConfig: Partial<GeoCoreCliConfig> = {};

  if (configPath) {
    if (!fs.existsSync(configPath)) {
      throw new CliError("CONFIG_ERROR", `Configuration file not found: ${configPath}`);
    }
    try {
      const content = fs.readFileSync(configPath, "utf8");
      fileConfig = JSON.parse(content);
    } catch (err) {
      throw new CliError("CONFIG_ERROR", `Failed to parse configuration file: ${errorMessage(err)}`);
    }
  } else {
    const defaultFile = "geocore.config.json";
    if (fs.existsSync(defaultFile)) {
      try {
        const content = fs.readFileSync(defaultFile, "utf8");
        fileConfig = JSON.parse(content);
      } catch (err) {
        throw new CliError("CONFIG_ERROR", `Failed to parse default configuration file: ${errorMessage(err)}`);
      }
    }
  }

  // JSON is untyped: a typo such as "Public" must not be taken for a valid mode.
  const fileMode: unknown = fileConfig.validation?.mode;
  if (fileMode !== undefined && fileMode !== "public" && fileMode !== "internal") {
    throw new CliError(
      "CONFIG_ERROR",
      `Invalid validation.mode in ${configPath ?? "geocore.config.json"}: ${JSON.stringify(fileMode)}. Expected "public" or "internal".`
    );
  }

  const siteName = fileConfig.siteName || DEFAULT_CONFIG.siteName;

  const merged: GeoCoreCliConfig = {
    siteName,
    siteUrl: flags?.siteUrl ?? fileConfig.siteUrl,
    language: flags?.language ?? fileConfig.language,
    knowledgeDir: flags?.knowledgeDir ?? fileConfig.knowledgeDir ?? DEFAULT_CONFIG.knowledgeDir,
    outputDir: flags?.outputDir ?? fileConfig.outputDir ?? DEFAULT_CONFIG.outputDir,
    include: fileConfig.include ?? DEFAULT_CONFIG.include,
    exclude: fileConfig.exclude ?? DEFAULT_CONFIG.exclude,
    validation: {
      mode: flags?.mode ?? fileConfig.validation?.mode ?? DEFAULT_CONFIG.validation.mode,
      failFast: flags?.failFast ?? fileConfig.validation?.failFast ?? DEFAULT_CONFIG.validation.failFast,
    },
    export: {
      ...DEFAULT_CONFIG.export,
      ...fileConfig.export,
    },
  };

  return merged;
}
