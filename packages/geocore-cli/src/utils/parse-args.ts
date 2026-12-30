import { CliError } from "./cli-error.js";

export type ParsedArgs = {
  command?: string;
  flags: {
    config?: string;
    knowledgeDir?: string;
    outputDir?: string;
    siteUrl?: string;
    language?: string;
    mode?: "public" | "internal";
    port?: number;
    host?: string;
    dim?: number;
    provider?: "local" | "openai";
    apiKey?: string;
    json?: boolean;
    force?: boolean;
    failFast?: boolean;
    help?: boolean;
  };
  unknownArgs: string[];
};

const VALID_COMMANDS = new Set(["init", "validate", "export", "inspect", "serve", "vectorize", "studio", "help"]);

/** The value that follows a flag, or undefined when there is none (end of the line or next flag). */
function valueAfter(args: string[], index: number): string | undefined {
  const value: string | undefined = args[index + 1];
  return value === undefined || value.startsWith("--") ? undefined : value;
}

function requireValue(args: string[], index: number): string {
  const value = valueAfter(args, index);
  if (value === undefined || value.trim() === "") {
    throw new CliError("COMMAND_ERROR", `${args[index]} requires a value.`);
  }
  return value;
}

function requireInteger(args: string[], index: number, min: number, max: number): number {
  const value = requireValue(args, index);
  const parsed = /^\d+$/.test(value) ? Number(value) : NaN;
  if (!(parsed >= min && parsed <= max)) {
    const range = max === Number.MAX_SAFE_INTEGER ? `of at least ${min}` : `between ${min} and ${max}`;
    throw new CliError("COMMAND_ERROR", `Invalid value for ${args[index]}: "${value}". Expected an integer ${range}.`);
  }
  return parsed;
}

function requireOneOf<T extends string>(args: string[], index: number, allowed: readonly T[]): T {
  const value = requireValue(args, index);
  const match = allowed.find((candidate) => candidate === value);
  if (match === undefined) {
    throw new CliError(
      "COMMAND_ERROR",
      `Invalid value for ${args[index]}: "${value}". Expected ${allowed.map((a) => `"${a}"`).join(" or ")}.`
    );
  }
  return match;
}

/**
 * Parses the command line.
 * @throws CliError when a flag has no value or an invalid one; unknown arguments are returned
 * in `unknownArgs` for the caller to report.
 */
export function parseArgs(args: string[]): ParsedArgs {
  const parsed: ParsedArgs = {
    flags: {},
    unknownArgs: [],
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (VALID_COMMANDS.has(arg)) {
      if (!parsed.command) {
        parsed.command = arg;
      } else {
        parsed.unknownArgs.push(arg);
      }
    } else if (arg === "--config") {
      parsed.flags.config = requireValue(args, i++);
    } else if (arg === "--knowledge-dir") {
      parsed.flags.knowledgeDir = requireValue(args, i++);
    } else if (arg === "--output-dir") {
      parsed.flags.outputDir = requireValue(args, i++);
    } else if (arg === "--site-url") {
      parsed.flags.siteUrl = requireValue(args, i++);
    } else if (arg === "--language") {
      parsed.flags.language = requireValue(args, i++);
    } else if (arg === "--port") {
      parsed.flags.port = requireInteger(args, i++, 0, 65535);
    } else if (arg === "--host") {
      parsed.flags.host = requireValue(args, i++);
    } else if (arg === "--dim" || arg === "--dimension") {
      parsed.flags.dim = requireInteger(args, i++, 1, Number.MAX_SAFE_INTEGER);
    } else if (arg === "--provider") {
      parsed.flags.provider = requireOneOf(args, i++, ["local", "openai"] as const);
    } else if (arg === "--api-key") {
      // A missing value becomes "" so `serve` can reject it instead of running without a key.
      const key = valueAfter(args, i);
      parsed.flags.apiKey = key ?? "";
      if (key !== undefined) i++;
    } else if (arg === "--mode") {
      parsed.flags.mode = requireOneOf(args, i++, ["public", "internal"] as const);
    } else if (arg === "--json") {
      parsed.flags.json = true;
    } else if (arg === "--force") {
      parsed.flags.force = true;
    } else if (arg === "--fail-fast") {
      parsed.flags.failFast = true;
    } else if (arg === "--help" || arg === "-h") {
      parsed.flags.help = true;
    } else {
      parsed.unknownArgs.push(arg);
    }
  }

  return parsed;
}
