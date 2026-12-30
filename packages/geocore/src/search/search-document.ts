import { KnowledgeObject } from "../types/knowledge-object.js";
import { ResolvedMetadata } from "../types/metadata.js";
import { KnowledgeRelationship } from "../types/relationship.js";
import { KnowledgeEntity } from "../types/entity.js";
import { KnowledgeCollection } from "../types/collection.js";
import { KnowledgeCitation, KnowledgeSource } from "../types/citation.js";
import { MediaAsset } from "../types/media.js";
import { SearchDocument } from "../types/search-document.js";
import { SearchDocumentVisibility } from "../types/search.js";
import { createSearchDocumentId, dedupeSearchValues } from "./search-utils.js";
import { isNeverExposedObject, isPublicKnowledgeObject, readObjectVisibility } from "../metadata/object-visibility.js";
import { extractSearchText } from "./search-text-extractor.js";
import {
  createReferenceIndex,
  resolveLinkedReferences,
  type ReferenceAudience,
  type ReferenceIndex,
} from "./linked-references.js";

export type CreateSearchDocumentInput = {
  object: KnowledgeObject;
  metadata?: ResolvedMetadata;
  /**
   * Catalogues used to look up what is linked to the object. They may cover a whole
   * dataset: only the items linked to this object are listed on its document.
   */
  relationships?: KnowledgeRelationship[];
  entities?: KnowledgeEntity[];
  collections?: KnowledgeCollection[];
  citations?: KnowledgeCitation[];
  media?: MediaAsset[];
  /** Needed to leave out citations whose source is not public. */
  sources?: KnowledgeSource[];
  visibility?: SearchDocumentVisibility;
  /** Who will read the document. Defaults to "public" for a public document. */
  audience?: ReferenceAudience;
  /** Lookup tables over the catalogues, for callers that create many documents from them. */
  referenceIndex?: ReferenceIndex;
};

/**
 * Creates a SearchDocument from a KnowledgeObject, enriching it with optional metadata,
 * relationships, and assets.
 */
export function createSearchDocumentFromKnowledgeObject(
  input: CreateSearchDocumentInput
): SearchDocument {
  const { object, metadata, visibility: inputVisibility } = input;

  const sourceId = object.id;
  const sourceType = "knowledge-object";
  const id = createSearchDocumentId(sourceType, sourceId);

  // 1. Determine visibility
  // default visibility to public only for published, public objects; keep private/hidden declarations.
  const visibility =
    inputVisibility ||
    (isPublicKnowledgeObject(object)
      ? "public"
      : isNeverExposedObject(object)
        ? (readObjectVisibility(object) as SearchDocumentVisibility)
        : "internal");

  // 2. Gather the entities, collections, citations and media linked to the object
  const references = resolveLinkedReferences({
    object,
    metadata,
    index: input.referenceIndex ?? createReferenceIndex(input),
    audience: input.audience ?? (visibility === "public" ? "public" : "internal"),
  });

  // 3. Gather taxonomy from metadata and object
  const taxonomy: string[] = [];
  if (metadata?.topics) {
    taxonomy.push(...metadata.topics);
  }
  if (metadata?.domains) {
    taxonomy.push(...metadata.domains);
  }
  if (object.categories) {
    taxonomy.push(...object.categories);
  }

  // 4. Gather keywords and aliases
  const keywords: string[] = [];
  if (metadata?.seo?.keywords) {
    keywords.push(...metadata.seo.keywords);
  }
  if (object.tags) {
    keywords.push(...object.tags);
  }

  const aliases = object.aliases ? [...object.aliases] : [];

  // Deduplicate all arrays preserving order
  const dedupedTaxonomy = dedupeSearchValues(taxonomy);
  const dedupedKeywords = dedupeSearchValues(keywords);
  const dedupedAliases = dedupeSearchValues(aliases);

  // 5. Generate search text using extractSearchText
  const text = extractSearchText({
    title: object.title,
    summary: object.summary,
    body: object.body,
    entities: references.entityLabels,
    aliases: dedupedAliases,
    keywords: dedupedKeywords,
  });

  // 6. Map metadata fields, without inventing fields
  const documentMetadata: SearchDocument["metadata"] = {
    author: metadata?.author || object.author,
    reviewer: metadata?.reviewer,
    owner: metadata?.owner,
    trustLevel: metadata?.trustLevel,
    freshness: metadata?.freshness,
    createdAt: metadata?.createdAt || object.createdAt,
    updatedAt: metadata?.updatedAt || object.updatedAt,
    publishedAt: metadata?.publishedAt,
    reviewedAt: metadata?.reviewedAt,
  };

  const canonicalUrl = metadata?.canonicalUrl || metadata?.seo?.canonicalUrl;

  const doc: SearchDocument = {
    id,
    type: sourceType,
    sourceId,
    sourceType,
    sourceVersion: object.version,
    title: object.title,
    summary: object.summary,
    body: object.body,
    language: object.language,
    status: object.status,
    visibility,
    slug: object.slug || metadata?.slug,
    canonicalUrl,
    entities: references.entities,
    collections: references.collections,
    citations: references.citations,
    media: references.media,
    taxonomy: dedupedTaxonomy,
    keywords: dedupedKeywords,
    aliases: dedupedAliases,
    text,
    metadata: documentMetadata,
    generatedAt: new Date().toISOString(),
  };

  return doc;
}
