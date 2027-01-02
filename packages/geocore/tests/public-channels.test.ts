import { describe, it, expect } from "vitest";
import { getAiContext } from "../src/api/context-api.js";
import { getCitation, listCitations } from "../src/api/citation-api.js";
import { getEntity, listEntities } from "../src/api/entity-api.js";
import { getMedia, listMedia } from "../src/api/media-api.js";
import { buildSitemap } from "../src/api/sitemap-api.js";
import { extractCitationsFromDataset } from "../src/citation/citation-extractor.js";
import { generateStaticExport } from "../src/export/static-exporter.js";
import { isPublicExportObject } from "../src/export/export-utils.js";
import { generateLlmsFullTxt } from "../src/llms/llms-full-generator.js";
import { generateLlmsTxt } from "../src/llms/llms-generator.js";
import { loadKnowledgeDataset } from "../src/loader/knowledge-loader.js";
import { createExposurePolicy } from "../src/metadata/exposure-policy.js";
import { resolveMetadata } from "../src/metadata/resolve-metadata.js";
import { runSchemaValidationStage } from "../src/pipeline/pipeline-stages.js";
import { runValidationPipeline } from "../src/pipeline/validation-pipeline.js";
import { createRouteEntryFromKnowledgeObject } from "../src/routing/route-resolver.js";
import { isPublicRouteObject } from "../src/routing/route-utils.js";
import { createArticleSchema } from "../src/schema/article-schema.js";
import { createCollectionSchema } from "../src/schema/collection-schema.js";
import { generateJsonLd } from "../src/schema/json-ld-generator.js";
import type { KnowledgeCitation, KnowledgeSource } from "../src/types/citation.js";
import type { KnowledgeCollection } from "../src/types/collection.js";
import type { KnowledgeEntity } from "../src/types/entity.js";
import { getKnowledgeObject, listKnowledgeObjects } from "../src/api/knowledge-api.js";
import { searchKnowledge } from "../src/api/search-api.js";
import { generateSearchIndex } from "../src/search/search-index-generator.js";
import type { KnowledgeDataset } from "../src/types/knowledge-dataset.js";
import type { KnowledgeObject } from "../src/types/knowledge-object.js";
import type { MediaAsset } from "../src/types/media.js";
import type { KnowledgeRelationship } from "../src/types/relationship.js";
import * as codes from "../src/validation/validation-codes.js";

const at = { createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" };

const object = (id: string, over: Partial<KnowledgeObject> = {}): KnowledgeObject => ({
  id,
  slug: id.replaceAll("_", "-"),
  title: `Title ${id}`,
  summary: `Summary ${id}`,
  body: `Body ${id}`,
  language: "fr",
  status: "published",
  version: "1.0.0",
  author: "author_dentist",
  ...at,
  ...over,
});
const entity = (id: string, over: Partial<KnowledgeEntity> = {}): KnowledgeEntity => ({
  id, type: "concept", canonicalName: `Name ${id}`, definition: `Definition ${id}`, language: "fr", status: "published", ...at, ...over,
});
const source = (id: string, over: Partial<KnowledgeSource> = {}): KnowledgeSource => ({
  id, type: "book", title: `Title ${id}`, status: "active", visibility: "public", ...at, ...over,
});
const citation = (id: string, sourceId: string, targetId: string, over: Partial<KnowledgeCitation> = {}): KnowledgeCitation => ({
  id, sourceId, targetId, purpose: "supports", status: "active", quote: `Quote ${id}`, ...at, ...over,
});
const media = (id: string, over: Partial<MediaAsset> = {}): MediaAsset => ({
  id, type: "image", title: `Title ${id}`, status: "active", visibility: "public", source: `/${id}.png`, altText: id, ...at, ...over,
});
const collection = (id: string, objectIds: string[], over: Partial<KnowledgeCollection> = {}): KnowledgeCollection => ({
  id, slug: id, title: `Title ${id}`, summary: "s", type: "guide", language: "fr", status: "published", visibility: "public", version: "1",
  items: objectIds.map((objectId) => ({ objectId, label: `Label ${objectId}` })), ...at, ...over,
});
const link = (id: string, sourceId: string, targetId: string, type: KnowledgeRelationship["type"] = "mentions"): KnowledgeRelationship => ({
  id, sourceId, targetId, type, strength: "strong", ...at,
});

/** "nope" marks everything a public channel must not show; "never" what nobody may see. */
const dataset: KnowledgeDataset = {
  id: "ds",
  name: "Dataset",
  objects: [
    object("ko_pub", { citations: ["cit_pub"], metadata: { entities: ["ent_pub", "ent_nope"], citations: ["cit_pub", "cit_removed_nope"] } }),
    object("ko_other"),
    object("ko_draft_nope", { status: "draft" }),
    object("ko_internal_nope", { visibility: "internal" }),
    object("ko_private_never", { visibility: "private" }),
    object("ko_hidden_never", { metadata: { visibility: "hidden" } as KnowledgeObject["metadata"] }),
  ],
  entities: [
    entity("ent_pub", { citations: ["cit_pub", "cit_private_source_never"], media: ["med_private_never"], relatedEntityIds: ["ent_nope"] }),
    entity("ent_unrelated"),
    entity("ent_nope", { status: "draft" }),
    entity("author_dentist", { type: "person", canonicalName: "Dr Test Dentist" }),
  ],
  relationships: [
    link("rel_pub", "ko_pub", "ent_pub"),
    link("rel_authored", "ko_pub", "author_dentist", "authored_by"),
    link("rel_other", "ko_other", "ent_unrelated"),
    link("rel_draft_nope", "ko_draft_nope", "ko_pub", "related_to"),
    link("rel_to_draft_nope", "ko_pub", "ko_draft_nope"),
    link("rel_entity_nope", "ko_pub", "ent_nope"),
    link("rel_private_never", "ko_pub", "ko_private_never", "related_to"),
    link("rel_unknown_nope", "ko_pub", "ko_excluded_file"),
  ],
  collections: [
    collection("col_pub", ["ko_pub", "ko_draft_nope", "ko_private_never"]),
    collection("col_other", ["ko_other"]),
    collection("col_draft_nope", ["ko_pub"], { status: "draft" }),
    collection("col_private_never", ["ko_pub"], { visibility: "private" }),
  ],
  taxonomyTerms: [],
  glossaryEntries: [],
  sources: [
    source("src_pub", { url: "https://example.org/book" }),
    source("src_archived_nope", { status: "archived" }),
    source("src_internal_nope", { visibility: "internal" }),
    source("src_private_never", { visibility: "private" }),
  ],
  citations: [
    citation("cit_pub", "src_pub", "ko_pub"),
    citation("cit_other", "src_pub", "ko_other"),
    citation("cit_removed_nope", "src_pub", "ko_pub", { status: "removed" }),
    citation("cit_draft_nope", "src_pub", "ko_draft_nope"),
    citation("cit_archived_source_nope", "src_archived_nope", "ko_other"),
    citation("cit_internal_source_nope", "src_internal_nope", "ko_other"),
    citation("cit_missing_source_nope", "src_missing", "ko_other"),
    citation("cit_private_source_never", "src_private_never", "ko_other"),
    citation("cit_private_target_never", "src_pub", "ko_private_never"),
    citation("cit_hidden_target_never", "src_pub", "ko_hidden_never"),
  ],
  media: [
    media("med_pub", { relatedObjectIds: ["ko_pub", "ko_draft_nope", "ko_private_never"] }),
    media("med_other", { relatedObjectIds: ["ko_other"] }),
    media("med_draft_nope", { status: "draft", relatedObjectIds: ["ko_pub"] }),
    media("med_internal_nope", { visibility: "internal", relatedObjectIds: ["ko_pub"] }),
    media("med_private_never", { visibility: "private", relatedObjectIds: ["ko_pub"] }),
    media("med_hidden_never", { visibility: "hidden", relatedObjectIds: ["ko_pub"] }),
    media("med_confidential_nope", { privacyLevel: "confidential", relatedObjectIds: ["ko_pub"] }),
    media("med_denied_nope", { consentStatus: "denied", relatedObjectIds: ["ko_pub"] }),
  ],
  loadedAt: at.createdAt,
  diagnostics: [],
};

const metadata = Object.fromEntries(
  dataset.objects.map((o) => [o.id, resolveMetadata({ object: o, collections: dataset.collections, entities: dataset.entities, citations: dataset.citations })])
);
const ids = (items: Array<{ id: string }> | undefined) => (items ?? []).map((item) => item.id).sort();

describe("static export of a dataset with non-public items", () => {
  const run = (visibility: "public" | "internal", withMetadata = true) =>
    generateStaticExport({ ...dataset, id: "x", siteName: "Site", siteUrl: "https://example.org", visibility, metadata: withMetadata ? metadata : undefined });
  const json = (bundle: ReturnType<typeof run>, slug: string) =>
    bundle.assets.find((a) => a.path === `fr/${slug}.json`)!.content as unknown as Record<string, Array<{ id: string }>>;

  it.each([true, false])("no public asset mentions a non-public item (resolved metadata: %s)", (withMetadata) => {
    for (const asset of run("public", withMetadata).assets) {
      const text = JSON.stringify(asset.content);
      expect(text, asset.path).not.toMatch(/nope|never|ko_excluded_file/);
    }
  });

  it("no internal asset mentions a private or hidden item", () => {
    const bundle = run("internal");
    for (const asset of bundle.assets) {
      expect(JSON.stringify(asset.content), asset.path).not.toMatch(/never/);
    }
    expect(ids(json(bundle, "ko-pub").media)).toEqual([
      "med_confidential_nope", "med_denied_nope", "med_draft_nope", "med_internal_nope", "med_pub",
    ]);
  });

  it("each JSON asset holds only what relates to its object", () => {
    const doc = json(run("public"), "ko-pub");
    expect(ids(doc.relationships)).toEqual(["rel_authored", "rel_pub"]);
    expect(ids(doc.entities)).toEqual(["author_dentist", "ent_pub"]);
    expect(ids(doc.collections)).toEqual(["col_pub"]);
    expect(ids(doc.citations)).toEqual(["cit_pub"]);
    expect(ids(doc.media)).toEqual(["med_pub"]);
    const other = json(run("public"), "ko-other");
    expect(ids(other.citations)).toEqual(["cit_other"]);
    expect(ids(other.entities)).toEqual(["ent_unrelated"]);
  });

  it("does not change the input", () => {
    const before = JSON.stringify(dataset);
    run("public");
    expect(JSON.stringify(dataset)).toBe(before);
  });
});

describe("citation API", () => {
  it("lists only citations with a public source and a public target, and counts only those", () => {
    const res = listCitations(dataset, { limit: 1 });
    expect(res.meta.total).toBe(2);
    expect(ids(listCitations(dataset).data)).toEqual(["cit_other", "cit_pub"]);
    expect(listCitations(dataset, { targetId: "ko_draft_nope" }).meta.total).toBe(0);
    expect(listCitations(dataset, { sourceId: "src_private_never" }).meta.total).toBe(0);
  });

  it("answers a non-public citation exactly like a missing one", () => {
    expect(getCitation(dataset, { id: "cit_pub" }).status).toBe("ok");
    for (const c of dataset.citations.filter((c) => /nope|never/.test(c.id))) {
      const res = getCitation(dataset, { id: c.id });
      const missing = getCitation({ ...dataset, citations: [] }, { id: c.id });
      expect({ ...res, meta: { ...res.meta, generatedAt: "" } }).toEqual({ ...missing, meta: { ...missing.meta, generatedAt: "" } });
    }
  });

  it("hides citations of private sources and of private/hidden objects from internal callers", () => {
    const list = listCitations(dataset, { visibility: "internal" });
    expect(ids(list.data).filter((id) => id.includes("never"))).toEqual([]);
    expect(ids(list.data)).toContain("cit_draft_nope");
    expect(list.meta.total).toBe(7);
    expect(getCitation(dataset, { id: "cit_private_source_never", visibility: "internal" }).status).toBe("not-found");
    expect(getCitation(dataset, { id: "cit_hidden_target_never", visibility: "internal" }).status).toBe("not-found");
    expect(getCitation(dataset, { id: "cit_internal_source_nope", visibility: "internal" }).status).toBe("ok");
  });

  it("extractCitationsFromDataset({ publicOnly }) follows the same rule", () => {
    expect(ids(extractCitationsFromDataset(dataset, { publicOnly: true }).citations)).toEqual(["cit_other", "cit_pub"]);
  });
});

describe("entity, media and context API", () => {
  it("does not reveal the ids of non-public items through references", () => {
    for (const res of [
      getEntity(dataset, { id: "ent_pub" }),
      listEntities(dataset),
      getMedia(dataset, { id: "med_pub" }),
      listMedia(dataset),
    ]) {
      expect(JSON.stringify(res)).not.toMatch(/nope|never/);
    }
    expect(JSON.stringify(listEntities(dataset, { visibility: "internal" }))).not.toMatch(/never/);
    expect(JSON.stringify(listMedia(dataset, { visibility: "internal" }))).not.toMatch(/never/);
  });

  it("respects a visibility declared on an entity", () => {
    const withPrivate = { ...dataset, entities: [{ ...entity("ent_secret"), visibility: "private" }] };
    expect(getEntity(withPrivate, { id: "ent_secret" }).status).not.toBe("ok");
    expect(getEntity(withPrivate, { id: "ent_secret", visibility: "internal" }).status).not.toBe("ok");
    expect(listEntities(withPrivate, { visibility: "internal" }).meta.total).toBe(0);
  });

  it("filters the resolved metadata and everything around the object in the AI context", () => {
    const context = getAiContext(dataset, { objectId: "ko_pub" }).data!;
    expect(JSON.stringify(context)).not.toMatch(/nope|never|ko_excluded_file/);
    expect(context.metadata.collections).toEqual(["col_pub"]);
    expect(context.relatedObjectIds.sort()).toEqual(["author_dentist", "ent_pub"]);
    const internal = getAiContext(dataset, { objectId: "ko_pub", visibility: "internal" }).data!;
    expect(JSON.stringify(internal)).not.toMatch(/never/);
  });

  it("removes the non-public ids an object declares from the object and search APIs", () => {
    const secretEntity = { ...entity("ent_secret_never"), visibility: "private" };
    const hiddenIds = [...dataset.citations, ...dataset.media, ...dataset.entities, ...dataset.collections]
      .map((item) => item.id)
      .filter((id) => /nope|never/.test(id));
    const declaring = {
      ...object("ko_declaring"),
      citations: ["cit_pub", ...hiddenIds],
      media: ["med_pub", ...hiddenIds],
      metadata: { entities: ["ent_pub", "ent_secret_never", ...hiddenIds] },
    } as unknown as KnowledgeObject;
    const data = { ...dataset, entities: [...dataset.entities, secretEntity], objects: [...dataset.objects, declaring] };

    const answers = [
      getKnowledgeObject(data, { id: "ko_declaring" }),
      listKnowledgeObjects(data),
      searchKnowledge(data, { query: "ko_declaring" }),
      searchKnowledge(data, { query: "ent_pub" }),
    ];
    for (const answer of answers) {
      expect(answer.status).toBe("ok");
      expect(JSON.stringify(answer.data)).toContain("cit_pub");
      expect(JSON.stringify(answer.data)).not.toMatch(/nope|never/);
    }
    expect(searchKnowledge(data, { query: "ent_secret_never" }).data).toEqual([]);

    const index = generateSearchIndex({ ...data, id: "s", name: "S", visibility: "public" });
    expect(JSON.stringify(index.documents)).not.toMatch(/nope|never/);

    // Internal callers see internal items, never private or hidden ones.
    const internal = JSON.stringify(getKnowledgeObject(data, { id: "ko_declaring", visibility: "internal" }).data);
    expect(internal).toMatch(/nope/);
    expect(internal).not.toMatch(/never/);
  });

  it("removes the non-public ids the object itself declares from the AI context", () => {
    const declaring = object("ko_declaring", {
      relatedObjects: ["ko_other", "ko_draft_nope", "ko_private_never", "ko_excluded_file"],
      citations: ["cit_other", "cit_private_source_never"],
      media: ["med_other", "med_private_never"],
      translations: { en: "ko_draft_nope", ar: "ko_other" },
      metadata: { collections: ["col_other", "col_draft_nope"], relationships: ["rel_pub", "rel_to_draft_nope"] } as KnowledgeObject["metadata"],
    });
    const before = JSON.stringify(declaring);
    const context = getAiContext({ ...dataset, objects: [...dataset.objects, declaring] }, { objectId: "ko_declaring" }).data!;
    expect(JSON.stringify(context)).not.toMatch(/nope|never|ko_excluded_file/);
    expect(context.object).toMatchObject({
      relatedObjects: ["ko_other"],
      citations: ["cit_other"],
      media: ["med_other"],
      translations: { ar: "ko_other" },
      metadata: { collections: ["col_other"], relationships: ["rel_pub"] },
    });
    expect(JSON.stringify(declaring)).toBe(before);
  });
});

describe("sitemap and llms outputs", () => {
  it("only public, active images enter the sitemap", () => {
    const xml = buildSitemap(dataset, "https://example.org").data!.xml;
    expect(xml).toContain("med_pub.png");
    expect(xml).not.toMatch(/med_\w*(nope|never)/);
  });

  it("llms.txt and llms-full.txt do not list non-public items", () => {
    const input = { ...dataset, id: "l", siteName: "Site", metadata };
    expect(generateLlmsTxt(input).content).not.toMatch(/nope|never/);
    const full = generateLlmsFullTxt(input).content;
    expect(full).not.toMatch(/nope|never/);
    expect(full).toContain("- ent_pub");
  });
});

describe("JSON-LD", () => {
  it("cites only active, public citations of the object, as readable works", () => {
    const schema = createArticleSchema({ ...dataset, object: dataset.objects[0], metadata: metadata.ko_pub });
    expect(schema.citation).toEqual([{ "@type": "CreativeWork", name: "Title src_pub", url: "https://example.org/book" }]);
    const draftOnly = createArticleSchema({ ...dataset, object: object("ko_uncited") });
    expect(draftOnly.citation).toBeUndefined();
  });

  it("lists a source once when several citations quote the same page", () => {
    const schema = createArticleSchema({
      ...dataset,
      object: dataset.objects[0],
      citations: [citation("a", "src_pub", "ko_pub"), citation("b", "src_pub", "ko_pub"), citation("c", "src_pub", "ko_pub", { url: "https://example.org/book#p2" })],
    });
    expect((schema.citation as Array<{ url: string }>).map((c) => c.url)).toEqual(["https://example.org/book", "https://example.org/book#p2"]);
  });

  it("names the author from the author entity, keeps a real name and omits a raw id", () => {
    const author = (value: string, entities: KnowledgeEntity[] = dataset.entities) =>
      createArticleSchema({ object: object("ko_a", { author: value }), entities }).author;
    expect(author("author_dentist")).toEqual({ "@type": "Person", name: "Dr Test Dentist" });
    expect(author("team", [entity("team", { type: "organization", canonicalName: "The Team" })])).toEqual({ "@type": "Organization", name: "The Team" });
    expect(author("Dr Mossaab Rtimi")).toEqual({ "@type": "Person", name: "Dr Mossaab Rtimi" });
    expect(author("Jean-Pierre")).toEqual({ "@type": "Person", name: "Jean-Pierre" });
    expect(author("author_unknown")).toBeUndefined();
    expect(author("dr-unknown")).toBeUndefined();
    expect(author("author_dentist", [entity("author_dentist", { status: "draft" })])).toBeUndefined();
  });

  it("leaves non-public objects out of a CollectionPage", () => {
    const schema = createCollectionSchema({ collection: dataset.collections[0], objects: dataset.objects });
    expect(JSON.stringify(schema)).not.toMatch(/nope|never/);
    expect(JSON.stringify(schema)).toContain("ko_pub");
  });
});

describe("validation of private items", () => {
  const errorsFor = (over: Partial<KnowledgeDataset>, mode: "public" | "internal" = "public") =>
    runValidationPipeline({
      dataset: { ...dataset, objects: [object("ko_pub"), object("ko_draft", { status: "draft" })], entities: [], relationships: [], collections: [], sources: [], citations: [], media: [], ...over },
      config: { mode },
    }).issues.filter((i) => i.severity === "error" || i.severity === "critical").map((i) => i.code);
  const privateSource = source("src_private", { visibility: "private" });
  const privateMedia = media("med_private", { visibility: "private" });

  it("accepts private items that no public object references", () => {
    expect(errorsFor({ sources: [privateSource], media: [privateMedia] })).toEqual([]);
    expect(errorsFor({
      sources: [privateSource],
      citations: [citation("c1", "src_private", "ko_draft"), citation("c2", "src_private", "ko_pub", { status: "removed" })],
      media: [{ ...privateMedia, relatedObjectIds: ["ko_draft"] }],
    })).toEqual([]);
  });

  it("reports a private source cited by a public object, once and for that object", () => {
    const report = runSchemaValidationStage({
      dataset: { ...dataset, objects: [object("ko_pub"), object("ko_other")], sources: [privateSource], citations: [citation("c1", "src_private", "ko_pub")], media: [] },
    });
    const found = report.issues.filter((i) => i.code === codes.GC_SCHEMA_CITATION_PRIVATE_SOURCE);
    expect(found.map((i) => i.objectId)).toEqual(["ko_pub"]);
  });

  it("reports private media attached to a public object in any supported way", () => {
    const code = codes.GC_SCHEMA_MEDIA_PRIVATE_OUTPUT;
    expect(errorsFor({ media: [{ ...privateMedia, relatedObjectIds: ["ko_pub"] }] })).toContain(code);
    expect(errorsFor({ media: [privateMedia], objects: [object("ko_pub", { media: ["med_private"] })] })).toContain(code);
    expect(errorsFor({ media: [privateMedia], relationships: [link("r", "ko_pub", "med_private", "uses_media")] })).toContain(code);
  });

  it("reports active media without clearance attached to a public object, with the reason", () => {
    const report = (over: Partial<MediaAsset>) =>
      runSchemaValidationStage({
        dataset: { ...dataset, objects: [object("ko_pub"), object("ko_other")], sources: [], citations: [], media: [media("med_a", { relatedObjectIds: ["ko_pub"], ...over })] },
      }).issues.filter((i) => i.code === codes.GC_SCHEMA_MEDIA_PRIVATE_OUTPUT);

    expect(report({ consentStatus: "denied" })).toMatchObject([{ severity: "error", objectId: "ko_pub" }]);
    expect(report({ consentStatus: "denied" })[0].message).toContain("consentStatus: denied");
    expect(report({ privacyLevel: "confidential" })[0].message).toContain("privacyLevel: confidential");
    expect(report({ consentStatus: "granted", privacyLevel: "public" })).toEqual([]);
    // A draft is not published: waiting for consent there is the normal course of things.
    expect(report({ consentStatus: "required", status: "draft" })).toEqual([]);
    expect(report({ consentStatus: "denied", relatedObjectIds: [] })).toEqual([]);
  });
});

describe("requested schema type", () => {
  it.each(["Article", "MedicalWebPage", "WebPage", "TechArticle"])("%s is the @type of the JSON-LD", (schemaType) => {
    const output = generateJsonLd({ object: object("ko_pub"), schemaType });
    expect(output.schemaType).toBe(schemaType);
    expect(output.jsonLd).toMatchObject({ "@type": schemaType, headline: "Title ko_pub" });
    expect(output.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  });

  it("reads the type declared in the object metadata", () => {
    const declaring = object("ko_pub", { metadata: { schemaType: "MedicalWebPage" } as KnowledgeObject["metadata"] });
    expect(generateJsonLd({ object: declaring }).jsonLd["@type"]).toBe("MedicalWebPage");
  });

  it("falls back to Article, and says so, for a type it cannot build", () => {
    const output = generateJsonLd({ object: object("ko_pub"), schemaType: "MedicalCondition" });
    expect([output.schemaType, output.jsonLd["@type"]]).toEqual(["Article", "Article"]);
    const found = output.diagnostics.find((d) => d.code === codes.GC_SCHEMA_TYPE_UNSUPPORTED);
    expect(found).toMatchObject({ severity: "warning", sourceId: "ko_pub" });
  });
});

describe("loader diagnostics", () => {
  const input = (status: string) => ({ id: "x", type: "knowledge-object" as const, content: { ...object("ko_x"), status } });

  it("reach the dataset stage with their severity and block publication", () => {
    const report = runValidationPipeline({
      dataset: loadKnowledgeDataset({ id: "d", name: "D", inputs: [input("published"), input("publishd"), { id: "e", type: "entity", content: {} }] }),
    });
    const stage = report.stages.find((s) => s.id === "dataset")!;
    expect(stage.issues.find((i) => i.code === codes.GC_LOADER_OBJECT_INVALID_STATUS)?.severity).toBe("critical");
    expect(stage.issues.find((i) => i.code === codes.GC_LOADER_ENTITY_MISSING_ID)?.severity).toBe("error");
    expect(report.publishable).toBe(false);
  });

  it("block publication on their own when they are errors, whatever their code", () => {
    const publishable = (diagnostics: KnowledgeDataset["diagnostics"]) =>
      runValidationPipeline({
        dataset: { ...loadKnowledgeDataset({ id: "d", name: "D", inputs: [input("published")] }), diagnostics },
      }).publishable;
    const diagnostic = (code: string, severity: "error" | "warning") => ({ id: `${code}_x`, severity, code, message: "m", field: "visiblity" });
    expect(publishable([])).toBe(true);
    for (const code of ["GC_LOADER_FIELD_UNKNOWN", "GC_LOADER_FRONTMATTER_AMBIGUOUS"]) {
      expect(publishable([diagnostic(code, "warning")]), code).toBe(true);
    }
    for (const code of ["GC_LOADER_FIELD_MISSPELLED", "GC_LOADER_FRONTMATTER_UNSUPPORTED"]) {
      expect(publishable([diagnostic(code, "error")]), code).toBe(false);
    }
  });

  it("keeps warnings non-blocking", () => {
    const report = runValidationPipeline({
      dataset: {
        ...dataset, objects: [object("ko_x")], entities: [], relationships: [], collections: [], sources: [], citations: [], media: [],
        diagnostics: [{ id: "w", severity: "warning", code: "GC_LOADER_TIMESTAMP_DEFAULTED", message: "m", inputId: "ko_x" }],
      },
    });
    expect(report.stages[0].issues).toContainEqual(expect.objectContaining({ severity: "warning", code: "GC_LOADER_TIMESTAMP_DEFAULTED", objectId: "ko_x" }));
    expect(report.publishable).toBe(true);
  });
});

describe("single public-object rule", () => {
  const nonPublic = [
    object("a", { visibility: "private" }),
    object("b", { visibility: "hidden" }),
    object("c", { visibility: "internal" }),
    object("d", { metadata: { visibility: "private" } as KnowledgeObject["metadata"] }),
    object("e", { status: "draft" }),
  ];

  it("is used by the export and route predicates", () => {
    for (const o of nonPublic) {
      expect(isPublicExportObject(o), o.id).toBe(false);
      expect(isPublicRouteObject(o), o.id).toBe(false);
    }
    expect(isPublicExportObject(object("ok"))).toBe(true);
  });

  it("decides the visibility of a route entry", () => {
    const visibility = nonPublic.map((o) => createRouteEntryFromKnowledgeObject({ object: o, pattern: "/:language/:slug" })!.visibility);
    expect(visibility).toEqual(["private", "hidden", "internal", "private", "internal"]);
  });

  it("decides which objects the schema stage checks", () => {
    const invalid = nonPublic.map((o) => ({ ...o, title: "" }));
    expect(runSchemaValidationStage({ dataset: { ...dataset, objects: invalid } }).issues).toEqual([]);
    const internal = runSchemaValidationStage({ dataset: { ...dataset, objects: invalid }, mode: "internal" });
    expect(new Set(internal.issues.map((i) => i.objectId))).toEqual(new Set(["c", "e"]));
  });

  it("lets a published internal object through internal validation", () => {
    const report = runValidationPipeline({
      dataset: { ...dataset, objects: [object("ko_i", { visibility: "internal" })], entities: [], relationships: [], collections: [], sources: [], citations: [], media: [] },
      config: { mode: "internal" },
    });
    expect(report.issues.filter((i) => i.severity === "error")).toEqual([]);
  });
});

describe("createExposurePolicy", () => {
  it("does not treat an unknown id as public", () => {
    const policy = createExposurePolicy(dataset);
    expect(policy.isNodeVisible("ko_excluded_file")).toBe(false);
    expect(policy.isNodeWithheld("ko_excluded_file")).toBe(false);
    expect(createExposurePolicy(dataset, "internal").isNodeVisible("ko_excluded_file")).toBe(true);
  });

  it("treats the author id of a public object as public even without an entity", () => {
    const policy = createExposurePolicy({ ...dataset, entities: [] });
    expect(policy.isRelationshipVisible(link("r", "ko_pub", "author_dentist", "authored_by"))).toBe(true);
  });
});
