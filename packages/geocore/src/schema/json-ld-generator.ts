import { KnowledgeObject } from "../types/knowledge-object.js";
import { ResolvedMetadata } from "../types/metadata.js";
import { KnowledgeRelationship } from "../types/relationship.js";
import { KnowledgeEntity } from "../types/entity.js";
import { KnowledgeCollection } from "../types/collection.js";
import { KnowledgeCitation } from "../types/citation.js";
import { KnowledgeSource } from "../types/citation.js";
import { MediaAsset } from "../types/media.js";
import { BreadcrumbItem } from "./breadcrumb-schema.js";
import { SchemaOutput } from "../types/schema.js";
import { SchemaDiagnostic } from "../types/schema-diagnostic.js";
import { mapKnowledgeObjectToSchemaType } from "./schema-mapper.js";
import { createArticleSchema } from "./article-schema.js";
import { createFaqSchema } from "./faq-schema.js";
import { createDefinedTermSchema } from "./defined-term-schema.js";
import { createCollectionSchema } from "./collection-schema.js";
import { createSchemaOutputId } from "./schema-utils.js";
import { validateJsonLd } from "./validate-json-ld.js";
import { JsonLdObject } from "../types/json-ld.js";
import { GlossaryEntry } from "../types/glossary.js";
import { readField } from "../internal/read-field.js";
import { collectObjectReferences } from "../metadata/exposure-policy.js";
import { isPublicKnowledgeObject } from "../metadata/object-visibility.js";
import { findMediaClearanceIssues } from "../media/media-clearance.js";
import * as codes from "../validation/validation-codes.js";

/** Types with a dedicated builder. */
const DEDICATED_SCHEMA_TYPES = new Set(["FAQPage", "DefinedTerm", "CollectionPage"]);

/** Pages and articles: all accept the properties of the Article builder (CreativeWork). */
const ARTICLE_SCHEMA_TYPES = new Set([
  "Article",
  "BlogPosting",
  "MedicalScholarlyArticle",
  "MedicalWebPage",
  "NewsArticle",
  "ScholarlyArticle",
  "TechArticle",
  "WebPage",
]);

export type GenerateJsonLdInput = {
  object: KnowledgeObject;
  metadata?: ResolvedMetadata;
  relationships?: KnowledgeRelationship[];
  entities?: KnowledgeEntity[];
  collections?: KnowledgeCollection[];
  citations?: KnowledgeCitation[];
  sources?: KnowledgeSource[];
  media?: MediaAsset[];
  breadcrumbs?: BreadcrumbItem[];
  schemaType?: string;
};

/**
 * Generates SchemaOutput containing a JSON-LD object for a KnowledgeObject and its dependencies.
 */
export function generateJsonLd(input: GenerateJsonLdInput): SchemaOutput {
  const {
    object,
    metadata,
    media = [],
    sources = [],
  } = input;

  const diagnostics: SchemaDiagnostic[] = [];

  // 1. Determine schema type
  const requestedType = input.schemaType || mapKnowledgeObjectToSchemaType({
    object,
    metadata,
  });
  const isSupported = DEDICATED_SCHEMA_TYPES.has(requestedType) || ARTICLE_SCHEMA_TYPES.has(requestedType);
  const schemaType = isSupported ? requestedType : "Article";
  if (!isSupported) {
    diagnostics.push({
      id: `${codes.GC_SCHEMA_TYPE_UNSUPPORTED}_${object.id}`,
      severity: "warning",
      code: codes.GC_SCHEMA_TYPE_UNSUPPORTED,
      message: `Schema type "${requestedType}" is not supported; "Article" is used instead.`,
      sourceId: object.id,
      schemaType,
    });
  }

  // 2. Generate JSON-LD object depending on schema type
  let jsonLd: JsonLdObject = {
    "@context": "https://schema.org",
    "@type": schemaType,
  };

  if (schemaType === "FAQPage") {
    jsonLd = createFaqSchema(input);
  } else if (schemaType === "DefinedTerm") {
    // The schema input may already be a glossary entry (it then carries `term`).
    const glossaryEntry: GlossaryEntry = typeof readField(object, "term") === "string"
      ? (object as unknown as GlossaryEntry)
      : {
          id: object.id,
          term: object.title,
          slug: object.slug,
          definition: object.body,
          language: object.language,
          audience: metadata?.audiences?.[0] ?? "general",
          status: object.status,
          createdAt: object.createdAt,
          updatedAt: object.updatedAt,
        };
    jsonLd = createDefinedTermSchema({ glossary: glossaryEntry, metadata });
  } else if (schemaType === "CollectionPage") {
    const collection = (readField(input, "collection") as KnowledgeCollection | undefined) || {
      id: object.id,
      slug: object.slug,
      title: object.title,
      summary: object.summary,
      type: "guide",
      language: object.language,
      status: object.status,
      visibility: "public",
      version: object.version,
      items: [],
      createdAt: object.createdAt,
      updatedAt: object.updatedAt,
    };
    jsonLd = createCollectionSchema({ collection, objects: [object] });
  } else {
    jsonLd = { ...createArticleSchema(input), "@type": schemaType };
  }

  // 3. A public object must not rely on a non-public source or media asset. The generators drop
  // such items, so report the ones this object references; others in the dataset are fine.
  if (isPublicKnowledgeObject(object)) {
    const references = collectObjectReferences(object, metadata, input.relationships);
    for (const citation of input.citations ?? []) {
      if (citation.status === "active" && (citation.targetId === object.id || references.has(citation.id))) {
        references.add(citation.sourceId);
      }
    }

    for (const src of sources) {
      if (src.visibility !== undefined && src.visibility !== "public" && references.has(src.id)) {
        diagnostics.push({
          id: `${codes.GC_SCHEMA_CITATION_PRIVATE_SOURCE}_${src.id}`,
          severity: "error",
          code: codes.GC_SCHEMA_CITATION_PRIVATE_SOURCE,
          message: `Public object "${object.id}" cites private/internal source: ${src.id}`,
          sourceId: object.id,
          schemaType,
        });
      }
    }

    for (const m of media) {
      const isReferenced = references.has(m.id) || m.relatedObjectIds?.includes(object.id);
      if (!isReferenced) continue;
      // An asset that is not active yet may still be waiting for its consent.
      const reasons =
        m.visibility !== "public"
          ? [`Public object "${object.id}" uses private/internal media asset: ${m.id}`]
          : m.status === "active"
            ? findMediaClearanceIssues(m).map((i) => `Public object "${object.id}" uses a media asset it cannot show. ${i.message}`)
            : [];
      if (reasons.length > 0) {
        diagnostics.push({
          id: `${codes.GC_SCHEMA_MEDIA_PRIVATE_OUTPUT}_${m.id}`,
          severity: "error",
          code: codes.GC_SCHEMA_MEDIA_PRIVATE_OUTPUT,
          message: reasons.join(" "),
          sourceId: object.id,
          schemaType,
        });
      }
    }
  }

  const generatedAt = new Date().toISOString();
  const id = createSchemaOutputId("knowledge-object", object.id, schemaType);

  const output: SchemaOutput = {
    id,
    sourceId: object.id,
    sourceType: "knowledge-object",
    schemaType,
    jsonLd,
    generatedAt,
    diagnostics,
  };

  // 4. Validate output
  const validation = validateJsonLd(output);
  if (!validation.valid || validation.issues.length > 0) {
    for (const issue of validation.issues) {
      // Do not duplicate duplicate diagnostics
      const exists = diagnostics.some((d) => d.code === issue.code && d.field === issue.field);
      if (!exists) {
        diagnostics.push({
          id: issue.id,
          severity: issue.severity,
          code: issue.code,
          message: issue.message,
          sourceId: object.id,
          schemaType,
          field: issue.field,
          recommendation: issue.recommendation,
        });
      }
    }
  }

  return output;
}
