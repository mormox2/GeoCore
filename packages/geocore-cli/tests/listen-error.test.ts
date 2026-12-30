import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import * as net from "node:net";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runCli } from "../src/cli.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const config = path.resolve(__dirname, "../../../examples/rtimidental/geocore.config.json");

describe("port already in use", () => {
  const blocker = net.createServer();
  let port: string;

  beforeAll(async () => {
    await new Promise<void>((resolve) => blocker.listen(0, "127.0.0.1", resolve));
    port = String((blocker.address() as net.AddressInfo).port);
  });
  afterAll(() => new Promise((resolve) => blocker.close(resolve)));
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ["studio", ["studio"]],
    ["serve", ["serve", "--config", config]],
  ])("geocore %s explains it and exits with code 1", async (_label, args) => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    expect(await runCli([...args, "--port", port])).toBe(1);
    const message = errors.mock.calls.map((c) => String(c[0])).join("\n");
    expect(message).toContain(`Port ${port} is already in use`);
    expect(message).toContain("--port");
  });

  it("the studio binary exits instead of crashing with a stack trace", () => {
    const bin = path.resolve(__dirname, "../dist/bin.js");
    const res = spawnSync(process.execPath, [bin, "studio", "--port", port], { encoding: "utf8", timeout: 15000 });
    expect(res.status).toBe(1);
    expect(res.stderr).toContain(`Port ${port} is already in use`);
    expect(res.stderr).not.toContain("    at ");
  }, 20000);
});
