import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { runCli } from "../src/cli.js";
import { EXIT_CODES } from "../src/utils/exit-codes.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const config = path.resolve(__dirname, "../../../examples/rtimidental/geocore.config.json");

describe("geocore vectorize provider", () => {
  let log: MockInstance<typeof console.log>;
  let error: MockInstance<typeof console.error>;
  const fetchMock = vi.fn(async (_url: string, init: { body: string }) => {
    const { input, dimensions } = JSON.parse(init.body) as { input: string[]; dimensions: number };
    return new Response(JSON.stringify({ data: input.map(() => ({ embedding: new Array(dimensions).fill(0.1) })) }));
  });

  beforeEach(() => {
    log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    fetchMock.mockClear();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const output = () => log.mock.calls.map((c) => String(c[0])).join("\n");

  it("stays local when OPENAI_API_KEY is only present in the environment", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    expect(await runCli(["vectorize", "--config", config, "--json", "--dim", "32"])).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(JSON.parse(output())).toMatchObject({ provider: "local", dimension: 32, persisted: false });
  });

  it("uses OpenAI only with --provider openai, and honours --dim", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    expect(await runCli(["vectorize", "--config", config, "--json", "--provider", "openai", "--dim", "256"])).toBe(0);
    expect(fetchMock).toHaveBeenCalled();
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).dimensions).toBe(256);
    expect(JSON.parse(output())).toMatchObject({ provider: "openai", dimension: 256, persisted: false });
  });

  it("refuses --provider openai without a key", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    expect(await runCli(["vectorize", "--config", config, "--provider", "openai"])).toBe(EXIT_CODES.COMMAND_ERROR);
    expect(String(error.mock.calls[0][0])).toContain("OPENAI_API_KEY");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses --api-key without --provider openai instead of ignoring it", async () => {
    expect(await runCli(["vectorize", "--config", config, "--api-key", "k"])).toBe(EXIT_CODES.COMMAND_ERROR);
    expect(String(error.mock.calls[0][0])).toContain("--provider openai");
  });

  it("names the provider and says that the index is not saved", async () => {
    expect(await runCli(["vectorize", "--config", config])).toBe(0);
    expect(output()).toMatch(/Provider:\s+local/);
    expect(output()).toContain("not saved");
  });
});
