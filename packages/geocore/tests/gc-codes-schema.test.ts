import { describe, it, expect } from "vitest";
import {
  exportPathSchema,
  knowledgeCitationSchema,
  knowledgeObjectSchema,
  knowledgeSourceSchema,
  llmsOutputSchema,
  mediaAssetFullSchema,
  rawKnowledgeInputSchema,
  routeAlternateSchema,
  routeEntrySchema,
  routePathSchema,
  routeRegistrySchema,
  schemaOutputSchema,
  searchDocumentSchema,
  searchIndexSchema,
  sitemapEntrySchema,
  sitemapOutputSchema,
  staticExportAssetSchema,
  staticExportBundleSchema,
  validationPipelineConfigSchema,
} from "../src/index.js";

type CodesByField = Record<string, string>;

interface ParseIssue {
  path: PropertyKey[];
  message: string;
}

interface ParsingSchema {
  safeParse(input: unknown): { success: boolean; error?: { issues: ParseIssue[] } };
}

/** String fields: the code is the message when the field is missing or empty. */
const MISSING_CODES: [string, ParsingSchema, CodesByField][] = [
  ["knowledgeCitationSchema", knowledgeCitationSchema, {
    id: "GC_CITATION_ID_MISSING",
    sourceId: "GC_CITATION_SOURCE_ID_MISSING",
    targetId: "GC_CITATION_TARGET_ID_MISSING",
    createdAt: "GC_CITATION_CREATED_AT_MISSING",
    updatedAt: "GC_CITATION_UPDATED_AT_MISSING",
  }],
  ["knowledgeObjectSchema", knowledgeObjectSchema, {
    id: "GC_ID_MISSING",
    slug: "GC_SLUG_MISSING",
    title: "GC_TITLE_MISSING",
    summary: "GC_SUMMARY_MISSING",
    body: "GC_BODY_MISSING",
    language: "GC_LANGUAGE_MISSING",
    version: "GC_VERSION_MISSING",
    author: "GC_AUTHOR_MISSING",
  }],
  ["knowledgeSourceSchema", knowledgeSourceSchema, {
    id: "GC_CITATION_SOURCE_ID_MISSING",
    title: "GC_CITATION_SOURCE_TITLE_MISSING",
    createdAt: "GC_CITATION_SOURCE_CREATED_AT_MISSING",
    updatedAt: "GC_CITATION_SOURCE_UPDATED_AT_MISSING",
  }],
  ["llmsOutputSchema", llmsOutputSchema, {
    id: "GC_LLMS_OUTPUT_ID_MISSING",
    siteName: "GC_LLMS_SITE_NAME_MISSING",
    content: "GC_LLMS_CONTENT_MISSING",
    generatedAt: "GC_LLMS_GENERATED_AT_MISSING",
  }],
  ["mediaAssetFullSchema", mediaAssetFullSchema, {
    id: "GC_MEDIA_ID_MISSING",
    title: "GC_MEDIA_TITLE_MISSING",
    source: "GC_MEDIA_SOURCE_MISSING",
    createdAt: "GC_MEDIA_CREATED_AT_MISSING",
    updatedAt: "GC_MEDIA_UPDATED_AT_MISSING",
  }],
  ["routeAlternateSchema", routeAlternateSchema, {
    path: "GC_ROUTE_PATH_MISSING",
  }],
  ["routeEntrySchema", routeEntrySchema, {
    id: "GC_ROUTE_ID_MISSING",
    sourceId: "GC_ROUTE_SOURCE_ID_MISSING",
    sourceType: "GC_ROUTE_SOURCE_TYPE_MISSING",
    path: "GC_ROUTE_PATH_MISSING",
    generatedAt: "GC_ROUTE_GENERATED_AT_MISSING",
  }],
  ["routeRegistrySchema", routeRegistrySchema, {
    id: "GC_ROUTE_REGISTRY_ID_MISSING",
    generatedAt: "GC_ROUTE_REGISTRY_GENERATED_AT_MISSING",
  }],
  ["schemaOutputSchema", schemaOutputSchema, {
    id: "GC_SCHEMA_OUTPUT_ID_MISSING",
    sourceId: "GC_SCHEMA_SOURCE_ID_MISSING",
    sourceType: "GC_SCHEMA_SOURCE_TYPE_MISSING",
    schemaType: "GC_SCHEMA_TYPE_MISSING",
    generatedAt: "GC_SCHEMA_GENERATED_AT_MISSING",
  }],
  ["searchDocumentSchema", searchDocumentSchema, {
    id: "GC_SEARCH_DOCUMENT_ID_MISSING",
    sourceId: "GC_SEARCH_DOCUMENT_SOURCE_ID_MISSING",
    sourceType: "GC_SEARCH_DOCUMENT_SOURCE_TYPE_MISSING",
    title: "GC_SEARCH_DOCUMENT_TITLE_MISSING",
    language: "GC_SEARCH_DOCUMENT_LANGUAGE_MISSING",
    text: "GC_SEARCH_DOCUMENT_TEXT_MISSING",
    generatedAt: "GC_SEARCH_DOCUMENT_GENERATED_AT_MISSING",
  }],
  ["searchIndexSchema", searchIndexSchema, {
    id: "GC_SEARCH_INDEX_ID_MISSING",
    name: "GC_SEARCH_INDEX_NAME_MISSING",
  }],
  ["sitemapEntrySchema", sitemapEntrySchema, {
    id: "GC_SITEMAP_ENTRY_ID_MISSING",
    sourceId: "GC_SITEMAP_SOURCE_ID_MISSING",
    sourceType: "GC_SITEMAP_SOURCE_TYPE_MISSING",
    url: "GC_SITEMAP_URL_MISSING",
    status: "GC_SITEMAP_STATUS_MISSING",
    generatedAt: "GC_SITEMAP_GENERATED_AT_MISSING",
  }],
  ["sitemapOutputSchema", sitemapOutputSchema, {
    id: "GC_SITEMAP_OUTPUT_ID_MISSING",
    xml: "GC_SITEMAP_XML_MISSING",
    generatedAt: "GC_SITEMAP_GENERATED_AT_MISSING",
  }],
  ["staticExportAssetSchema", staticExportAssetSchema, {
    id: "GC_EXPORT_ASSET_ID_MISSING",
    path: "GC_EXPORT_ASSET_PATH_MISSING",
    mimeType: "GC_EXPORT_ASSET_MIME_TYPE_MISSING",
    generatedAt: "GC_EXPORT_ASSET_GENERATED_AT_MISSING",
  }],
  ["staticExportBundleSchema", staticExportBundleSchema, {
    id: "GC_EXPORT_BUNDLE_ID_MISSING",
    siteName: "GC_EXPORT_BUNDLE_SITE_NAME_MISSING",
    generatedAt: "GC_EXPORT_BUNDLE_GENERATED_AT_MISSING",
  }],
];

/** Array fields: the code is the message when the field has the wrong type. */
const WRONG_TYPE_CODES: [string, ParsingSchema, CodesByField][] = [
  ["llmsOutputSchema", llmsOutputSchema, { sourceObjectIds: "GC_LLMS_SOURCE_OBJECT_IDS_INVALID", diagnostics: "GC_LLMS_DIAGNOSTICS_INVALID" }],
  ["routeEntrySchema", routeEntrySchema, { alternates: "GC_ROUTE_ALTERNATES_INVALID", redirects: "GC_ROUTE_REDIRECTS_INVALID" }],
  ["routeRegistrySchema", routeRegistrySchema, { routes: "GC_ROUTE_REGISTRY_ROUTES_INVALID", diagnostics: "GC_ROUTE_REGISTRY_DIAGNOSTICS_INVALID" }],
  ["schemaOutputSchema", schemaOutputSchema, { diagnostics: "GC_SCHEMA_DIAGNOSTICS_INVALID" }],
  ["searchDocumentSchema", searchDocumentSchema, {
    entities: "GC_SEARCH_DOCUMENT_ARRAY_INVALID",
    collections: "GC_SEARCH_DOCUMENT_ARRAY_INVALID",
    citations: "GC_SEARCH_DOCUMENT_ARRAY_INVALID",
    media: "GC_SEARCH_DOCUMENT_ARRAY_INVALID",
    taxonomy: "GC_SEARCH_DOCUMENT_ARRAY_INVALID",
    keywords: "GC_SEARCH_DOCUMENT_ARRAY_INVALID",
    aliases: "GC_SEARCH_DOCUMENT_ARRAY_INVALID",
  }],
  ["sitemapEntrySchema", sitemapEntrySchema, { alternates: "GC_SITEMAP_ALTERNATES_INVALID", images: "GC_SITEMAP_IMAGES_INVALID" }],
  ["sitemapOutputSchema", sitemapOutputSchema, { entries: "GC_SITEMAP_ENTRIES_INVALID" }],
  ["staticExportAssetSchema", staticExportAssetSchema, { sourceIds: "GC_EXPORT_ASSET_SOURCE_IDS_INVALID", diagnostics: "GC_EXPORT_ASSET_DIAGNOSTICS_INVALID" }],
  ["staticExportBundleSchema", staticExportBundleSchema, { assets: "GC_EXPORT_BUNDLE_ASSETS_INVALID", diagnostics: "GC_EXPORT_BUNDLE_DIAGNOSTICS_INVALID" }],
];

function issuesOf(schema: ParsingSchema, input: unknown): ParseIssue[] {
  return schema.safeParse(input).error?.issues ?? [];
}

/** First GC_* code reported for each top-level field. */
function codesByField(schema: ParsingSchema, input: unknown): CodesByField {
  const codes: CodesByField = {};
  for (const issue of issuesOf(schema, input)) {
    const field = String(issue.path[0]);
    if (issue.path.length === 1 && issue.message.startsWith("GC_")) codes[field] ??= issue.message;
  }
  return codes;
}

function fill(codes: CodesByField, value: unknown): Record<string, unknown> {
  return Object.fromEntries(Object.keys(codes).map((field) => [field, value]));
}

describe("GC_* codes reported by the schemas", () => {
  it.each(MISSING_CODES)("%s reports its codes for missing fields", (_name, schema, codes) => {
    expect(codesByField(schema, {})).toEqual(codes);
    expect(codesByField(schema, fill(codes, undefined))).toEqual(codes);
  });

  it.each(MISSING_CODES)("%s reports its codes for empty strings", (name, schema, codes) => {
    // An empty sitemap URL has always been reported as invalid rather than missing.
    const expected = name === "sitemapEntrySchema" ? { ...codes, url: "GC_SITEMAP_URL_INVALID" } : codes;
    expect(codesByField(schema, fill(codes, ""))).toEqual(expected);
  });

  it.each(MISSING_CODES)("%s does not call a wrong type missing", (_name, schema, codes) => {
    for (const value of [42, null, true, { a: 1 }]) {
      const input = fill(codes, value);
      expect(codesByField(schema, input)).toEqual({});
      const failing = issuesOf(schema, input).map((issue) => String(issue.path[0]));
      expect(failing).toEqual(expect.arrayContaining(Object.keys(codes)));
    }
  });

  it.each(WRONG_TYPE_CODES)("%s reports its codes for fields that are not arrays", (_name, schema, codes) => {
    for (const value of ["text", 42, null, {}]) {
      expect(codesByField(schema, fill(codes, value))).toMatchObject(codes);
    }
  });

  it.each(WRONG_TYPE_CODES)("%s still rejects missing arrays, without a code", (_name, schema, codes) => {
    const issues = issuesOf(schema, {}).filter((issue) => String(issue.path[0]) in codes);
    expect(issues.map((issue) => issue.path[0])).toEqual(Object.keys(codes));
    expect(issues.some((issue) => issue.message.startsWith("GC_"))).toBe(false);
  });

  it("reports path codes for missing, empty and malformed paths", () => {
    const messages = (schema: ParsingSchema, input: unknown) => issuesOf(schema, input).map((i) => i.message);
    expect(messages(routePathSchema, undefined)).toEqual(["GC_ROUTE_PATH_MISSING"]);
    expect(messages(routePathSchema, "")).toEqual(["GC_ROUTE_PATH_MISSING", "GC_ROUTE_PATH_INVALID"]);
    expect(messages(routePathSchema, "/a b?c")).toEqual(["GC_ROUTE_PATH_INVALID", "GC_ROUTE_PATH_INVALID"]);
    expect(messages(exportPathSchema, undefined)).toEqual(["GC_EXPORT_ASSET_PATH_MISSING"]);
    expect(messages(exportPathSchema, "")).toEqual(["GC_EXPORT_ASSET_PATH_MISSING"]);
    expect(messages(exportPathSchema, "../secret")).toEqual(["GC_EXPORT_ASSET_PATH_INVALID"]);
  });

  it("reports the content code through the string-or-record union", () => {
    expect(codesByField(staticExportAssetSchema, { content: "" })).toMatchObject({
      content: "GC_EXPORT_ASSET_CONTENT_MISSING",
    });
  });
});

describe("Optional keys kept across Zod versions", () => {
  it("accepts a pipeline config that lists only some stages", () => {
    const config = { stages: { dataset: true, routes: false } };
    expect(validationPipelineConfigSchema.parse(config)).toEqual(config);
  });

  it("rejects unknown stages and non-boolean stage flags", () => {
    expect(validationPipelineConfigSchema.safeParse({ stages: { nope: true } }).success).toBe(false);
    expect(validationPipelineConfigSchema.safeParse({ stages: { dataset: "yes" } }).success).toBe(false);
  });

  it("accepts a raw input without content", () => {
    expect(rawKnowledgeInputSchema.safeParse({ type: "entity" }).success).toBe(true);
  });
});
