import type {
  GlossaryEntry,
  KnowledgeCitation,
  KnowledgeCollection,
  KnowledgeDataset,
  KnowledgeEntity,
  KnowledgeObject,
  KnowledgeRelationship,
  KnowledgeSource,
  MediaAsset,
  TaxonomyTerm,
} from "@mormo_mossaab/geocore";

const now = "2026-01-01T00:00:00Z";
const dates = { createdAt: now, updatedAt: now };

export function makeObject(id: string, overrides: Partial<KnowledgeObject> = {}): KnowledgeObject {
  return {
    id,
    slug: id,
    title: `Titre ${id}`,
    summary: "Résumé",
    body: "Corps",
    language: "fr",
    status: "published",
    version: "1.0.0",
    author: "author",
    ...dates,
    ...overrides,
  };
}

export function makeEntity(id: string, overrides: Partial<KnowledgeEntity> = {}): KnowledgeEntity {
  return { id, type: "concept", canonicalName: id, definition: "d", language: "fr", status: "published", ...dates, ...overrides };
}

export function makeSource(id: string, overrides: Partial<KnowledgeSource> = {}): KnowledgeSource {
  return { id, type: "official-website", title: id, status: "active", ...dates, ...overrides };
}

export function makeCitation(id: string, overrides: Partial<KnowledgeCitation> = {}): KnowledgeCitation {
  return { id, sourceId: "src_a", targetId: "ko_a", purpose: "supports", status: "active", ...dates, ...overrides };
}

export function makeMedia(id: string, overrides: Partial<MediaAsset> = {}): MediaAsset {
  return { id, type: "image", title: id, source: `https://example.com/${id}.png`, status: "active", visibility: "public", ...dates, ...overrides };
}

export function makeRelationship(id: string, overrides: Partial<KnowledgeRelationship> = {}): KnowledgeRelationship {
  return { id, sourceId: "ko_a", targetId: "ent_a", type: "explains", strength: "strong", ...dates, ...overrides };
}

export function makeCollection(id: string): KnowledgeCollection {
  return {
    id,
    slug: id,
    title: `Collection ${id}`,
    summary: "s",
    type: "guide",
    language: "fr",
    status: "published",
    visibility: "public",
    version: "1.0.0",
    items: [{ objectId: "ko_a", order: 1, required: true }],
    domain: ["dentistry"],
    ...dates,
  };
}

export function makeTaxonomyTerm(id: string): TaxonomyTerm {
  return { id, type: "topic", slug: id, label: { fr: "Hygiène", en: "Hygiene" }, description: "d", status: "published", childIds: ["t"], ...dates };
}

export function makeGlossaryEntry(id: string): GlossaryEntry {
  return { id, term: "Tartre", slug: id, definition: "Plaque calcifiée", language: "fr", audience: "patient", status: "published", synonyms: ["calcul"], ...dates };
}

export function makeDataset(overrides: Partial<KnowledgeDataset> = {}): KnowledgeDataset {
  return {
    id: "ds",
    name: "Dataset",
    objects: [makeObject("ko_a"), makeObject("ko_b")],
    entities: [makeEntity("ent_a"), makeEntity("ent_b")],
    relationships: [makeRelationship("rel_a"), makeRelationship("rel_b")],
    collections: [makeCollection("col_a"), makeCollection("col_b")],
    taxonomyTerms: [makeTaxonomyTerm("tax_a"), makeTaxonomyTerm("tax_b")],
    glossaryEntries: [makeGlossaryEntry("glo_a"), makeGlossaryEntry("glo_b")],
    sources: [makeSource("src_a"), makeSource("src_b")],
    citations: [makeCitation("cit_a"), makeCitation("cit_b")],
    media: [makeMedia("med_a"), makeMedia("med_b")],
    loadedAt: now,
    diagnostics: [],
    ...overrides,
  };
}
