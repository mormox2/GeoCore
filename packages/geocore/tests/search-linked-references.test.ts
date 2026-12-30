import { describe, it, expect } from "vitest";
import { searchKnowledge } from "../src/api/search-api.js";
import { generateSearchIndex } from "../src/search/search-index-generator.js";
import { createSearchDocumentFromKnowledgeObject } from "../src/search/search-document.js";
import type { KnowledgeDataset } from "../src/types/knowledge-dataset.js";
import type { KnowledgeObject } from "../src/types/knowledge-object.js";
import type { KnowledgeEntity } from "../src/types/entity.js";
import type { KnowledgeCollection } from "../src/types/collection.js";
import type { KnowledgeCitation, KnowledgeSource } from "../src/types/citation.js";
import type { MediaAsset } from "../src/types/media.js";
import type { KnowledgeRelationship } from "../src/types/relationship.js";

const at = { createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" };

const object = (id: string, extra: Partial<KnowledgeObject> = {}): KnowledgeObject => ({
  id, slug: id, title: `Titre ${id.slice(3)}`, summary: "Résumé", body: "Corps", language: "fr", status: "published", version: "1", author: "a", ...at, ...extra,
});
const entity = (id: string, canonicalName: string, status: KnowledgeEntity["status"] = "published"): KnowledgeEntity => ({
  id, type: "concept", canonicalName, definition: "d", language: "fr", status, ...at,
});
const collection = (id: string, objectIds: string[], extra: Partial<KnowledgeCollection> = {}): KnowledgeCollection => ({
  id, slug: id, title: id, summary: "s", type: "guide", language: "fr", status: "published", visibility: "public", version: "1",
  items: objectIds.map((objectId) => ({ objectId })), ...at, ...extra,
});
const citation = (id: string, targetId: string, extra: Partial<KnowledgeCitation> = {}): KnowledgeCitation => ({
  id, sourceId: "source_public", targetId, purpose: "supports", status: "active", ...at, ...extra,
});
const source = (id: string, extra: Partial<KnowledgeSource> = {}): KnowledgeSource => ({
  id, type: "book", title: id, status: "active", visibility: "public", ...at, ...extra,
});
const media = (id: string, objectIds: string[], extra: Partial<MediaAsset> = {}): MediaAsset => ({
  id, type: "image", title: id, status: "active", visibility: "public", source: "/x.png", relatedObjectIds: objectIds, ...at, ...extra,
});
const rel = (sourceId: string, targetId: string, type: KnowledgeRelationship["type"]): KnowledgeRelationship => ({
  id: `rel_${sourceId}_${targetId}`, sourceId, targetId, type, strength: "strong", ...at,
});

const dataset: KnowledgeDataset = {
  id: "d",
  name: "d",
  objects: [
    object("ko_a", { metadata: { entities: ["entity_scaling", "entity_hidden"], collections: ["col_declared_private"] }, media: ["media_own"] }),
    object("ko_b", { citations: ["citation_own"] }),
    object("ko_draft", { status: "draft" }),
    object("ko_private", { visibility: "private" }),
  ],
  entities: [
    entity("entity_scaling", "Détartrage"),
    entity("entity_tartar", "Tartre"),
    entity("entity_incoming", "Curetage"),
    entity("entity_hidden", "Brouillon", "draft"),
    entity("entity_secretproject", "Projet"),
  ],
  relationships: [
    rel("ko_a", "entity_tartar", "mentions"),
    rel("entity_incoming", "ko_a", "related_to"),
    rel("ko_a", "ko_private", "mentions"),
    rel("ko_a", "ko_b", "part_of"),
    rel("ko_a", "source_private", "cites"),
    rel("ko_a", "media_private", "uses_media"),
    rel("ko_b", "entity_secretproject", "explains"),
  ],
  collections: [
    collection("col_public", ["ko_a"]),
    collection("col_other", ["ko_b"]),
    collection("col_private", ["ko_a"], { visibility: "private", domain: ["domaine-secret"], owner: "Owner secret" }),
    collection("col_internal", ["ko_a"], { visibility: "internal" }),
    collection("col_draft", ["ko_a"], { status: "draft" }),
    collection("col_declared_private", [], { visibility: "private" }),
  ],
  taxonomyTerms: [],
  glossaryEntries: [],
  sources: [source("source_public"), source("source_private", { visibility: "private" }), source("source_old", { status: "deprecated" })],
  citations: [
    citation("citation_a", "ko_a"),
    citation("citation_removed", "ko_a", { status: "removed" }),
    citation("citation_draft_status", "ko_a", { status: "draft" }),
    citation("citation_private_source", "ko_a", { sourceId: "source_private" }),
    citation("citation_on_draft", "ko_draft"),
    citation("citation_own", "entity_tartar"),
  ],
  media: [
    media("media_own", []),
    media("media_a", ["ko_a"]),
    media("media_b", ["ko_b"]),
    media("media_private", ["ko_a"], { visibility: "private" }),
    media("media_deprecated", ["ko_a"], { status: "deprecated" }),
  ],
  loadedAt: at.createdAt,
  diagnostics: [],
};

const pick = (d: { entities: string[]; collections: string[]; citations: string[]; media: string[] }) => ({
  entities: [...d.entities].sort(),
  collections: [...d.collections].sort(),
  citations: [...d.citations].sort(),
  media: [...d.media].sort(),
});

const expectedPublicA = {
  entities: ["entity_incoming", "entity_scaling", "entity_tartar"],
  collections: ["col_public"],
  citations: ["citation_a"],
  media: ["media_a", "media_own"],
};
const expectedPublicB = {
  entities: ["entity_secretproject"],
  collections: ["col_other"],
  citations: ["citation_own"],
  media: ["media_b"],
};

describe("references listed by search documents", () => {
  it("lists only linked, public references in public search results", () => {
    const byId = Object.fromEntries(searchKnowledge(dataset, { query: "titre" }).data!.map((d) => [d.sourceId, d]));
    expect(Object.keys(byId).sort()).toEqual(["ko_a", "ko_b"]);
    expect(pick(byId.ko_a)).toEqual(expectedPublicA);
    expect(pick(byId.ko_b)).toEqual(expectedPublicB);
  });

  it("never mentions a non-public id, or anything inherited from a private collection", () => {
    const payload = JSON.stringify(searchKnowledge(dataset, { query: "titre" }).data);
    for (const hidden of ["private", "citation_on_draft", "removed", "col_draft", "col_internal", "entity_hidden", "domaine-secret", "Owner secret"]) {
      expect(payload).not.toContain(hidden);
    }
  });

  it("does not let part of an unrelated entity id match", () => {
    expect(searchKnowledge(dataset, { query: "secretproject" }).data!.map((d) => d.sourceId)).not.toContain("ko_a");
    expect(searchKnowledge(dataset, { query: "entity_secretproject" }).data!.map((d) => d.sourceId)).toEqual(["ko_b"]);
    expect(searchKnowledge(dataset, { query: "entity_hidden" }).data).toEqual([]);
    expect(searchKnowledge(dataset, { query: "col_private" }).data).toEqual([]);
  });

  it("makes linked entities searchable by name instead of raw id", () => {
    const [a] = searchKnowledge(dataset, { query: "détartrage" }).data!;
    expect(a.sourceId).toBe("ko_a");
    expect(a.text).toContain("Détartrage");
    expect(a.text).not.toContain("entity_scaling");
  });

  it("lets internal callers see internal and draft references but never private ones", () => {
    const a = searchKnowledge(dataset, { query: "titre", visibility: "internal" }).data!.find((d) => d.sourceId === "ko_a")!;
    expect(a.collections).toEqual(expect.arrayContaining(["col_public", "col_internal", "col_draft"]));
    expect(a.entities).toContain("entity_hidden");
    expect(JSON.stringify(a)).not.toContain("private");
  });

  it("applies the same rules to the generated search index", () => {
    const index = generateSearchIndex({ ...dataset, visibility: "public" });
    const byId = Object.fromEntries(index.documents.map((d) => [d.sourceId, d]));
    expect(pick(byId.ko_a)).toEqual(expectedPublicA);
    expect(pick(byId.ko_b)).toEqual(expectedPublicB);
  });

  it("filters references of a public document created directly, using the catalogues given", () => {
    const { objects, ...catalogues } = dataset;
    expect(pick(createSearchDocumentFromKnowledgeObject({ object: objects[0], ...catalogues }))).toEqual(expectedPublicA);
  });

  it("tolerates datasets without the optional arrays", () => {
    const partial = { ...dataset, media: undefined, citations: undefined, sources: undefined } as unknown as KnowledgeDataset;
    expect(searchKnowledge(partial, { query: "titre" }).data).toHaveLength(2);
  });
});
