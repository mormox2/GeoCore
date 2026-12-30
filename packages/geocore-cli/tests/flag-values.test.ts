import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { runCli } from "../src/cli.js";
import { loadConfig } from "../src/config/load-config.js";
import { CliError } from "../src/utils/cli-error.js";
import { EXIT_CODES } from "../src/utils/exit-codes.js";
import { parseArgs } from "../src/utils/parse-args.js";

describe("invalid flag values", () => {
  let errors: MockInstance<typeof console.error>;
  beforeEach(() => {
    errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ["--mode", "publc"],
    ["--mode", "Public"],
    ["--port", "abc"],
    ["--port", "3000abc"],
    ["--port", "-1"],
    ["--port", "65536"],
    ["--port", ""],
    ["--dim", "x"],
    ["--dim", "0"],
    ["--dim", "1.5"],
    ["--provider", "opnai"],
  ])("rejects %s %s with a clear error", async (flag, value) => {
    expect(() => parseArgs(["validate", flag, value])).toThrow(CliError);
    expect(await runCli(["validate", flag, value])).toBe(EXIT_CODES.COMMAND_ERROR);
    expect(String(errors.mock.calls[0][0])).toContain(flag);
  });

  it.each(["--config", "--knowledge-dir", "--output-dir", "--site-url", "--language", "--mode", "--port", "--host", "--dim", "--provider"])(
    "rejects %s without a value instead of running with the default",
    (flag) => {
      expect(() => parseArgs(["export", flag])).toThrow(/requires a value/);
      expect(() => parseArgs(["export", flag, "--json"])).toThrow(/requires a value/);
    }
  );

  it("does not take the next flag for the API key", () => {
    const { flags } = parseArgs(["serve", "--api-key", "--json"]);
    expect(flags.apiKey).toBe("");
    expect(flags.json).toBe(true);
  });

  it("accepts valid values", () => {
    const { flags } = parseArgs(["serve", "--mode", "internal", "--port", "0", "--dim", "32", "--provider", "openai"]);
    expect(flags).toEqual({ mode: "internal", port: 0, dim: 32, provider: "openai" });
  });

  it("reports unknown flags", async () => {
    expect(await runCli(["export", "--output=dist"])).toBe(EXIT_CODES.COMMAND_ERROR);
    expect(String(errors.mock.calls[0][0])).toContain("--output=dist");
  });
});

describe("invalid validation.mode in geocore.config.json", () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "geocore-config-"));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const configWith = (mode: unknown) => {
    const file = path.join(dir, "geocore.config.json");
    fs.writeFileSync(file, JSON.stringify({ validation: { mode } }));
    return file;
  };

  it.each(["Public", "", null, true])("rejects %j", (mode) => {
    const file = configWith(mode);
    expect(() => loadConfig(file)).toThrow(/validation\.mode/);
    // A flag does not hide the mistake.
    expect(() => loadConfig(file, { mode: "public" })).toThrow(CliError);
  });

  it("accepts the documented modes", () => {
    expect(loadConfig(configWith("internal")).validation?.mode).toBe("internal");
    expect(loadConfig(configWith("public")).validation?.mode).toBe("public");
  });
});
