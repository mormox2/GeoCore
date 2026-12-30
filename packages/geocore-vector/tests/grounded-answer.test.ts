import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { loadKnowledgeDataset, type KnowledgeDataset, type KnowledgeObject, type RawKnowledgeInput } from "@mormo_mossaab/geocore";
import {
  CustomEmbeddingProvider,
  DeterministicEmbeddingProvider,
  MemoryVectorStore,
  ensureVectorized,
  findGroundedAnswer,
  searchHybrid,
  vectorizeDataset,
  type VectorStore,
} from "../src/index.js";

/** Reads an example dataset from disk the way `geocore serve` does. */
function loadExample(name: string): KnowledgeDataset {
  const root = path.resolve(__dirname, "../../../examples", name, "knowledge");
  const files = fs.readdirSync(root, { recursive: true, encoding: "utf-8" }).map((f) => path.join(root, f));
  const inputs = files.flatMap((sourcePath): RawKnowledgeInput[] => {
    if (sourcePath.endsWith(".md")) {
      return [{ type: "markdown", sourcePath, content: fs.readFileSync(sourcePath, "utf-8") }];
    }
    if (!sourcePath.endsWith(".json")) return [];
    const file = JSON.parse(fs.readFileSync(sourcePath, "utf-8")) as Pick<RawKnowledgeInput, "type" | "content">;
    const items: unknown[] = Array.isArray(file.content) ? file.content : [file.content];
    return items.map((content) => ({ type: file.type, sourcePath, content }));
  });
  return loadKnowledgeDataset({ id: `dataset_${name}`, name, inputs });
}

function makeObject(id: string, body: string, extra: Partial<KnowledgeObject> = {}): KnowledgeObject {
  return {
    id,
    slug: id.replace(/_/g, "-"),
    title: id,
    summary: "",
    body,
    language: "fr",
    status: "published",
    version: "1.0.0",
    author: "author_x",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...extra,
  };
}

function makeDataset(objects: KnowledgeObject[], id = "dataset_test"): KnowledgeDataset {
  return {
    id,
    name: id,
    objects,
    entities: [],
    relationships: [],
    collections: [],
    taxonomyTerms: [],
    glossaryEntries: [],
    sources: [],
    citations: [],
    media: [],
    loadedAt: "2026-01-01T00:00:00Z",
    diagnostics: [],
  };
}

const many = (n: number) => makeDataset(Array.from({ length: n }, (_, i) => makeObject(`ko_${i}`, `Contenu numéro ${i}.`)));

describe("findGroundedAnswer on the rtimidental dataset", () => {
  const dataset = loadExample("rtimidental");
  const store = new MemoryVectorStore();
  const provider = new DeterministicEmbeddingProvider(64);
  const ask = (question: string) => findGroundedAnswer(dataset, question, { store, provider });

  it("loads the real dataset", () => {
    expect(dataset.objects).toHaveLength(3);
  });

  it.each([
    "Puis-je prendre de l'aspirine avant un soin dentaire ?",
    "Quelle dose d'amoxicilline pour un enfant avec une gingivite ?",
    "Quel est le prix d'un implant ?",
    "Combien coûte un implant dentaire ?",
    "C'est combien un implant dentaire ?",
    "Le détartrage fait-il mal ?",
    "Quel dentifrice pour les gencives ?",
    "Can I take aspirin before a dental implant?",
    "Le tartre abîme-t-il l'os ?",
  ])("has no answer for: %s", async (question) => {
    expect(await ask(question)).toBeNull();
  });

  it.each([
    ["Qu'est-ce que la gingivite ?", "ko_gingivite_definition", "La gingivite est une inflammation des gencives."],
    ["Le détartrage abîme-t-il les dents ?", "ko_detartrage_abime_dents", "Le détartrage n’abîme pas les dents"],
    ["Est-ce que le détartrage peut abîmer les dents ?", "ko_detartrage_abime_dents", "Le détartrage n’abîme pas les dents"],
    ["C'est quoi un implant dentaire ?", "ko_implant_dentaire_definition", "Un implant dentaire est une racine artificielle"],
    ["À quelle fréquence faire un détartrage ?", "ko_detartrage_abime_dents", "La fréquence nécessaire dépend"],
  ])("answers: %s", async (question, objectId, text) => {
    const answer = await ask(question);
    expect(answer?.objectId).toBe(objectId);
    expect(answer?.answer).toContain(text);
    expect(answer?.grounding).toMatchObject({ isGrounded: true, unsupportedClaims: [], hallucinationRisk: "low" });
  });

  it("answers every object's own title or stays silent, never from another object", async () => {
    for (const name of ["rtimidental", "dawajinpro"]) {
      const ds = loadExample(name);
      const s = new MemoryVectorStore();
      for (const object of ds.objects) {
        const answer = await findGroundedAnswer(ds, object.title, { store: s, provider, candidates: 10 });
        expect(answer?.objectId).toBe(object.id);
      }
    }
  });
});

describe("ensureVectorized", () => {
  it("makes concurrent callers wait for the complete index", async () => {
    const store = new MemoryVectorStore();
    const slow = new CustomEmbeddingProvider(2, async () => {
      await new Promise((r) => setTimeout(r, 2));
      return [1, 0];
    });
    const dataset = many(40);
    const counts: number[] = [];
    const callers = Array.from({ length: 12 }, async (_, i) => {
      await new Promise((r) => setTimeout(r, i));
      await ensureVectorized(dataset, store, slow);
      counts.push(await store.count());
    });
    await Promise.all(callers);
    expect(counts).toEqual(new Array(12).fill(40));
  });

  it("waits for a vectorization started elsewhere", async () => {
    const store = new MemoryVectorStore();
    const provider = new CustomEmbeddingProvider(2, async () => [1, 0]);
    const running = vectorizeDataset(many(40), store, provider);
    while ((await store.count()) === 0) await Promise.resolve();
    await ensureVectorized(many(40), store, provider);
    expect(await store.count()).toBe(40);
    await running;
  });

  it("does not leave a partial index after an embedding failure", async () => {
    const store = new MemoryVectorStore();
    let calls = 0;
    const flaky = new CustomEmbeddingProvider(2, async () => {
      if (++calls === 20) throw new Error("embedding down");
      return [1, 0];
    });
    await expect(ensureVectorized(many(40), store, flaky)).rejects.toThrow("embedding down");
    expect(await store.count()).toBe(0);
    await ensureVectorized(many(40), store, flaky);
    expect(await store.count()).toBe(40);
  });

  it("completes the index after a storage failure", async () => {
    let batches = 0;
    class FlakyStore extends MemoryVectorStore {
      override async upsertBatch(docs: Parameters<MemoryVectorStore["upsertBatch"]>[0]) {
        if (++batches === 2) throw new Error("store down");
        await super.upsertBatch(docs);
      }
    }
    const store = new FlakyStore();
    const provider = new CustomEmbeddingProvider(2, async () => [1, 0]);
    await expect(ensureVectorized(many(40), store, provider)).rejects.toThrow("store down");
    await ensureVectorized(many(40), store, provider);
    expect(await store.count()).toBe(40);
  });

  it("keeps serving a complete index when a later re-indexing fails", async () => {
    const store = new MemoryVectorStore();
    const provider = new CustomEmbeddingProvider(2, async () => [1, 0]);
    await ensureVectorized(many(3), store, provider);
    const broken = new CustomEmbeddingProvider(2, async () => Promise.reject(new Error("down")));
    const reindex = vectorizeDataset(many(3), store, broken);
    await Promise.all([ensureVectorized(many(3), store, provider), expect(reindex).rejects.toThrow("down")]);
    expect(await store.count()).toBe(3);
  });

  it("does not re-index a store filled beforehand", async () => {
    const store = new MemoryVectorStore();
    await store.upsert({ id: "x", objectId: "ko_0", text: "x", vector: [1, 0] });
    const provider = new CustomEmbeddingProvider(2, async () => Promise.reject(new Error("must not embed")));
    await ensureVectorized(many(3), store, provider);
    expect(await store.count()).toBe(1);
  });

  it("rejects a provider that returns fewer vectors than texts", async () => {
    const provider = new CustomEmbeddingProvider(2, async () => [1, 0]);
    provider.embedBatch = async () => [[1, 0]];
    await expect(vectorizeDataset(many(3), new MemoryVectorStore(), provider)).rejects.toThrow(/3 texts/);
  });
});

describe("vectorizeDataset stale chunks", () => {
  const provider = new DeterministicEmbeddingProvider(16);

  it("removes chunks of deleted, unpublished and shortened objects", async () => {
    const store = new MemoryVectorStore();
    const long = `${"a ".repeat(200)}\n\n${"b ".repeat(200)}`;
    await vectorizeDataset(makeDataset([makeObject("ko_a", long), makeObject("ko_b", "B."), makeObject("ko_c", "C.")]), store, provider);
    expect(await store.count()).toBe(4);

    const report = await vectorizeDataset(
      makeDataset([makeObject("ko_a", "Court."), makeObject("ko_c", "C.", { status: "archived" })]),
      store,
      provider
    );
    expect((await store.list()).map((d) => d.id)).toEqual(["ko_a_chunk_0"]);
    expect(report.vectorsRemoved).toBe(3);
  });

  it("leaves other datasets and foreign documents of a shared store alone", async () => {
    const store = new MemoryVectorStore();
    await store.upsert({ id: "foreign", objectId: "other", text: "x", vector: [1] });
    await vectorizeDataset(makeDataset([makeObject("ko_a", "A.")], "ds_a"), store, provider);
    await vectorizeDataset(makeDataset([makeObject("ko_b", "B.")], "ds_b"), store, provider);
    expect(await store.count()).toBe(3);
  });

  it("still works with a store that cannot list its documents", async () => {
    const inner = new MemoryVectorStore();
    const store: VectorStore = {
      upsert: (d) => inner.upsert(d),
      upsertBatch: (d) => inner.upsertBatch(d),
      get: (id) => inner.get(id),
      search: (v, o) => inner.search(v, o),
      delete: (id) => inner.delete(id),
      count: () => inner.count(),
      clear: () => inner.clear(),
    };
    const report = await vectorizeDataset(many(2), store, provider);
    expect(report).toMatchObject({ vectorsIndexed: 2, vectorsRemoved: 0 });
  });
});

describe("searchHybrid ranks objects, not chunks", () => {
  // Every chunk has a fixed vector, so the similarity to the query [1, 0] is known.
  const provider = new CustomEmbeddingProvider(2, async () => [1, 0]);
  const at = (similarity: number) => [similarity, Math.sqrt(1 - similarity * similarity)];

  it("counts each object once, with its best chunk", async () => {
    const store = new MemoryVectorStore();
    await store.upsert({ id: "b0", objectId: "ko_b", text: "b0", vector: at(0.95) });
    for (let i = 0; i < 5; i++) await store.upsert({ id: `a${i}`, objectId: "ko_a", text: `a${i}`, vector: at(0.9 - i / 10) });
    const dataset = makeDataset([makeObject("ko_a", "A."), makeObject("ko_b", "B."), makeObject("ko_c", "C.")]);
    await store.upsert({ id: "c0", objectId: "ko_c", text: "c0", vector: at(0.2) });

    const { results } = await searchHybrid("zzz", dataset, store, provider, { limit: 3 });
    expect(results.map((r) => [r.objectId, r.vectorRank, r.vectorSimilarity, r.matchedChunkText])).toEqual([
      ["ko_b", 1, 0.95, "b0"],
      ["ko_a", 2, 0.9, "a0"],
      ["ko_c", 3, 0.2, "c0"],
    ]);
  });

  it("finds the requested language even when other languages rank higher", async () => {
    const objects = Array.from({ length: 6 }, (_, i) => makeObject(`ko_en_${i}`, "E.", { language: "en" }));
    const dataset = makeDataset([...objects, makeObject("ko_fr", "F.")]);
    const memory = new MemoryVectorStore();
    for (const o of dataset.objects) {
      await memory.upsert({
        id: o.id,
        objectId: o.id,
        text: o.id,
        vector: at(o.language === "fr" ? 0.3 : 0.9),
        metadata: { language: o.language },
      });
    }
    // A third-party store that ignores `filter` must give the same result.
    const ignoresFilter = Object.assign(Object.create(memory) as MemoryVectorStore, {
      search: (v: number[], o: { limit?: number; minScore?: number } = {}) =>
        memory.search(v, { limit: o.limit, minScore: o.minScore }),
    });
    for (const store of [memory, ignoresFilter]) {
      const { results } = await searchHybrid("zzz", dataset, store, provider, { limit: 1, language: "fr" });
      expect(results.map((r) => r.objectId)).toEqual(["ko_fr"]);
    }
  });
});
