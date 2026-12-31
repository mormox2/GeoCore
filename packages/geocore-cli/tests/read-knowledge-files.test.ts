import { describe, it, expect } from "vitest";
import { readKnowledgeFiles } from "../src/fs/read-knowledge-files.js";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

describe("CLI Read Knowledge Files Tests", () => {
  const testDir = "temp-read-test";

  it("reads markdown and json content correctly", async () => {
    if (!fs.existsSync(testDir)) {
      fs.mkdirSync(testDir);
    }
    const mdPath = path.join(testDir, "test.md");
    const jsonPath = path.join(testDir, "test.json");
    const invalidJsonPath = path.join(testDir, "invalid.json");

    fs.writeFileSync(mdPath, "# Hello Markdown", "utf8");
    fs.writeFileSync(jsonPath, JSON.stringify({ id: "ko_test", type: "entity", name: "concept" }), "utf8");
    fs.writeFileSync(invalidJsonPath, "{ malformed: ", "utf8");

    try {
      const inputs = await readKnowledgeFiles([mdPath, jsonPath]);

      expect(inputs.length).toBe(2);
      expect(inputs[0].type).toBe("markdown");
      expect(inputs[0].sourcePath).toBe(mdPath);
      expect(inputs[0].content).toBe("# Hello Markdown");

      expect(inputs[1].type).toBe("entity");
      expect(inputs[1].id).toBe("ko_test");
      expect(inputs[1].sourcePath).toBe(jsonPath);

      await expect(readKnowledgeFiles([invalidJsonPath])).rejects.toThrow();
    } finally {
      if (fs.existsSync(testDir)) {
        fs.readdirSync(testDir).forEach((file) => fs.unlinkSync(path.join(testDir, file)));
        fs.rmdirSync(testDir);
      }
    }
  });

  describe("fields written beside 'content'", () => {
    const read = async (json: unknown) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "geocore-read-"));
      try {
        const file = path.join(dir, "input.json");
        fs.writeFileSync(file, JSON.stringify(json), "utf8");
        return await readKnowledgeFiles([file]);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };

    it("passes them to the loader", async () => {
      const [input] = await read({ type: "knowledge-object", visibility: "private", private: true, content: { id: "ko_a" } });
      expect(input.content).toEqual({ id: "ko_a" });
      expect(input.outerFields).toEqual({ visibility: "private", private: true });
    });

    it.each(["citation", "media", "relationship"])("passes them with every item of a %s list", async (type) => {
      const inputs = await read({ type, visibility: "private", content: [{ id: "a" }, { id: "b" }] });
      expect(inputs.map((input) => [input.id, input.outerFields])).toEqual([
        ["a", { visibility: "private" }],
        ["b", { visibility: "private" }],
      ]);
    });

    it("accepts $schema, type, id and content", async () => {
      const [input] = await read({ $schema: "./x.json", type: "entity", id: "e", content: { name: "E" } });
      expect(input.id).toBe("e");
      expect(input.outerFields).toBeUndefined();
    });

    it("reports nothing for a file without 'content', whose fields are the object's own", async () => {
      const [input] = await read({ type: "knowledge-object", id: "ko_a", visibility: "private" });
      expect(input.outerFields).toBeUndefined();
      expect(input.content).toMatchObject({ visibility: "private" });
    });
  });
});
