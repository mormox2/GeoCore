import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const listen = vi.fn(async (port: number, host: string) => ({ port: port || 4321, host, url: `http://${host}:${port || 4321}` }));
vi.mock("@mormo_mossaab/geocore-server", () => ({
  createGeoCoreServer: () => ({ listen, close: vi.fn(async () => {}) }),
}));

const { serveCommand } = await import("../src/commands/serve.command.js");

describe("geocore serve startup report", () => {
  let knowledgeDir: string;
  let log: MockInstance<typeof console.log>;
  let error: MockInstance<typeof console.error>;

  beforeEach(() => {
    knowledgeDir = fs.mkdtempSync(path.join(os.tmpdir(), "geocore-serve-"));
    const object = (id: string, extra: string) =>
      `---\nid: ${id}\nslug: ${id}\ntitle: T\nsummary: S\nlanguage: fr\nversion: 1.0.0\nauthor: a\n${extra}\n---\nTexte.`;
    fs.writeFileSync(path.join(knowledgeDir, "pub.md"), object("ko_pub", "status: published"));
    fs.writeFileSync(path.join(knowledgeDir, "draft.md"), object("ko_draft", "status: draft"));
    fs.writeFileSync(path.join(knowledgeDir, "private.md"), object("ko_private", "status: published\nvisibility: private"));
    fs.writeFileSync(path.join(knowledgeDir, "broken.md"), "no frontmatter");
    fs.writeFileSync(path.join(knowledgeDir, "empty.md"), object("ko_empty", "status: published").replace("Texte.", ""));
    log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.removeAllListeners("SIGINT");
    process.removeAllListeners("SIGTERM");
    fs.rmSync(knowledgeDir, { recursive: true, force: true });
  });

  it("prints the public and total counts, the rejected files and the loader messages", async () => {
    await serveCommand({ knowledgeDir, port: 0 });
    const out = log.mock.calls.map((c) => String(c[0])).join("\n");
    expect(out).toMatch(/Objects:\s+1 public \/ 3 total/);
    expect(out).toMatch(/Rejected:\s+2/);
    expect(out).not.toContain("3 published");

    const err = error.mock.calls.map((c) => String(c[0])).join("\n");
    expect(err).toContain("GC_LOADER_FRONTMATTER_MISSING");
    expect(err).toContain("GC_LOADER_MARKDOWN_BODY_MISSING");
  });

  it("reports the same facts in --json", async () => {
    await serveCommand({ knowledgeDir, port: 0, json: true });
    const report = JSON.parse(String(log.mock.calls[0][0]));
    expect(report).toMatchObject({ port: 4321, objectsCount: 3, publicObjectsCount: 1, rejectedCount: 2 });
    expect(report.diagnostics.map((d: { code: string }) => d.code)).toContain("GC_LOADER_FRONTMATTER_MISSING");
  });
});
