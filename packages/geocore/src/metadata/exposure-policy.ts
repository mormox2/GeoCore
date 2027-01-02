import type { KnowledgeCitation, KnowledgeSource } from "../types/citation.js";
import type { KnowledgeCollection } from "../types/collection.js";
import type { KnowledgeEntity } from "../types/entity.js";
import type { KnowledgeDataset } from "../types/knowledge-dataset.js";
import type { KnowledgeObject } from "../types/knowledge-object.js";
import type { MediaAsset } from "../types/media.js";
import type { ResolvedMetadata } from "../types/metadata.js";
import type { KnowledgeRelationship } from "../types/relationship.js";
import { readField, readString } from "../internal/read-field.js";
import { isRenderableMedia } from "../media/media-utils.js";
import { isNeverExposedObject, isPublicKnowledgeObject } from "./object-visibility.js";

/** Who receives the data: anyone ("public") or an authenticated/internal caller ("internal"). */
export type ExposureVisibility = "public" | "internal";

/** The parts of a dataset the policy decides on. Lists that are not supplied are unknown, not empty. */
export type ExposureData = Partial<
  Pick<
    KnowledgeDataset,
    | "objects"
    | "entities"
    | "relationships"
    | "collections"
    | "citations"
    | "sources"
    | "media"
    | "taxonomyTerms"
    | "glossaryEntries"
  >
>;

/**
 * Single source of truth for what surrounds a Knowledge Object: which entities, collections,
 * sources, citations, media and relationships a channel may show. It extends
 * `isPublicKnowledgeObject` to the rest of the dataset.
 *
 * - "public": the item is published/active and public. A citation also needs a public, active
 *   source and a public target; a relationship needs two public ends; a media asset must not be
 *   restricted by its `consentStatus` or `privacyLevel`. An id the data does not know cannot be
 *   proven public, so it does not qualify.
 * - "internal": everything except `private`/`hidden` items and whatever is attached to them.
 */
export type ExposurePolicy = {
  visibility: ExposureVisibility;
  isEntityVisible(entity: KnowledgeEntity): boolean;
  isCollectionVisible(collection: KnowledgeCollection): boolean;
  isSourceVisible(source: KnowledgeSource): boolean;
  isMediaVisible(media: MediaAsset): boolean;
  isCitationVisible(citation: KnowledgeCitation): boolean;
  isRelationshipVisible(relationship: KnowledgeRelationship): boolean;
  /** True when the id may be shown as the end of a relationship or the target of a citation. */
  isNodeVisible(id: string): boolean;
  /** True when the data contains the id and it must not be shown. Unknown ids are not withheld. */
  isNodeWithheld(id: string): boolean;
  /** The same item without the ids of non-visible items it refers to. Never mutates the input. */
  exposeObject(object: KnowledgeObject): KnowledgeObject;
  exposeEntity(entity: KnowledgeEntity): KnowledgeEntity;
  exposeCollection(collection: KnowledgeCollection): KnowledgeCollection;
  exposeMedia(media: MediaAsset): MediaAsset;
  exposeMetadata(metadata: ResolvedMetadata): ResolvedMetadata;
};

const OBJECT_REFERENCES = [
  "entities",
  "collections",
  "citations",
  "media",
  "relationships",
  "glossaryReferences",
  "translations",
];
const ENTITY_REFERENCES = ["citations", "media", "parentId", "childIds", "relatedEntityIds"];
const COLLECTION_REFERENCES = ["relatedEntities", "relatedCollections"];
const MEDIA_REFERENCES = ["relatedEntityIds", "citationIds", "subtitleIds", "thumbnailId", "transcriptId"];
const METADATA_REFERENCES = ["entities", "collections", "citations"];

function hasPublicVisibility(item: unknown): boolean {
  const visibility = readField(item, "visibility");
  return visibility === undefined || visibility === "public";
}

function isNeverExposed(item: unknown): boolean {
  const visibility = readField(item, "visibility");
  return visibility === "private" || visibility === "hidden";
}

/** Drops the ids that are not allowed from the given id, id-list or id-map fields, copying only when needed. */
function withoutReferences<T extends object>(item: T, fields: string[], isAllowed: (id: string) => boolean): T {
  const changes: Record<string, unknown> = {};
  for (const field of fields) {
    const value = readField(item, field);
    if (typeof value === "string" && !isAllowed(value)) {
      changes[field] = undefined;
    } else if (Array.isArray(value)) {
      const kept = value.filter((id) => typeof id !== "string" || isAllowed(id));
      if (kept.length !== value.length) changes[field] = kept;
    } else if (value !== null && typeof value === "object") {
      const entries = Object.entries(value);
      const kept = entries.filter(([, id]) => typeof id !== "string" || isAllowed(id));
      if (kept.length !== entries.length) changes[field] = Object.fromEntries(kept);
    }
  }
  return Object.keys(changes).length > 0 ? { ...item, ...changes } : item;
}

export function createExposurePolicy(
  data: ExposureData,
  visibility: ExposureVisibility = "public"
): ExposurePolicy {
  const isPublic = visibility === "public";

  const isObjectVisible = (object: KnowledgeObject): boolean =>
    isPublic ? isPublicKnowledgeObject(object) : !isNeverExposedObject(object);

  // Entities, collections, taxonomy terms and glossary entries share the same rule.
  const isPublishedItemVisible = (item: { status: string }): boolean =>
    isPublic ? item.status === "published" && hasPublicVisibility(item) : !isNeverExposed(item);

  const isSourceVisible = (source: KnowledgeSource): boolean =>
    isPublic ? source.status === "active" && hasPublicVisibility(source) : !isNeverExposed(source);

  const isMediaVisible = (media: MediaAsset): boolean =>
    isPublic ? isRenderableMedia(media) : !isNeverExposed(media);

  // Every id the data knows, split by whether it may be shown. An id used by several items is
  // shown only when all of them are visible.
  const visibleIds = new Set<string>();
  const withheldIds = new Set<string>();
  const register = <T extends { id: string }>(items: T[] | undefined, isVisible: (item: T) => boolean): void => {
    for (const item of items ?? []) {
      if (item) (isVisible(item) ? visibleIds : withheldIds).add(item.id);
    }
  };
  register(data.objects, isObjectVisible);
  register(data.entities, isPublishedItemVisible);
  register(data.collections, isPublishedItemVisible);
  register(data.taxonomyTerms, isPublishedItemVisible);
  register(data.glossaryEntries, isPublishedItemVisible);
  register(data.sources, isSourceVisible);
  register(data.media, isMediaVisible);

  // Authors and reviewers are often plain ids without an entity; they are shown with the object.
  const contributorIds = new Set<string>();
  for (const object of data.objects ?? []) {
    if (!object || !isObjectVisible(object)) continue;
    for (const holder of [object, object.metadata]) {
      for (const field of ["author", "reviewer"]) {
        const id = readString(holder, field);
        if (id) contributorIds.add(id);
      }
    }
  }

  const isNodeWithheld = (id: string): boolean => withheldIds.has(id);
  const isNodeVisible = (id: string): boolean => {
    if (withheldIds.has(id)) return false;
    return !isPublic || visibleIds.has(id) || contributorIds.has(id);
  };

  const isCitationVisible = (citation: KnowledgeCitation): boolean => {
    if (isPublic ? citation.status !== "active" || !hasPublicVisibility(citation) : isNeverExposed(citation)) {
      return false;
    }
    return isNodeVisible(citation.sourceId) && isNodeVisible(citation.targetId);
  };
  const isRelationshipVisible = (relationship: KnowledgeRelationship): boolean =>
    isNodeVisible(relationship.sourceId) && isNodeVisible(relationship.targetId);
  // Registered last: citations and relationships depend on the items they connect.
  register(data.citations, isCitationVisible);
  register(data.relationships, isRelationshipVisible);

  const isReferenceAllowed = (id: string): boolean => !isNodeWithheld(id);
  // The object list is always supplied in full, so an unknown object id is an excluded draft or a typo.
  const isObjectReferenceAllowed = data.objects ? isNodeVisible : isReferenceAllowed;

  return {
    visibility,
    isEntityVisible: isPublishedItemVisible,
    isCollectionVisible: isPublishedItemVisible,
    isSourceVisible,
    isMediaVisible,
    isCitationVisible,
    isRelationshipVisible,
    isNodeVisible,
    isNodeWithheld,
    exposeObject: (object) => {
      const expose = <T extends object>(holder: T): T =>
        withoutReferences(
          withoutReferences(holder, OBJECT_REFERENCES, isReferenceAllowed),
          ["relatedObjects"],
          isObjectReferenceAllowed
        );
      const exposed = expose(object);
      const metadata = object.metadata && expose(object.metadata);
      return metadata === object.metadata ? exposed : { ...exposed, metadata };
    },
    exposeEntity: (entity) => withoutReferences(entity, ENTITY_REFERENCES, isReferenceAllowed),
    exposeCollection: (collection) => {
      const exposed = withoutReferences(collection, COLLECTION_REFERENCES, isReferenceAllowed);
      const items = (collection.items ?? []).filter((item) => isObjectReferenceAllowed(item.objectId));
      return items.length === (collection.items ?? []).length ? exposed : { ...exposed, items };
    },
    exposeMedia: (media) =>
      withoutReferences(
        withoutReferences(media, MEDIA_REFERENCES, isReferenceAllowed),
        ["relatedObjectIds"],
        isObjectReferenceAllowed
      ),
    exposeMetadata: (metadata) => withoutReferences(metadata, METADATA_REFERENCES, isReferenceAllowed),
  };
}

/** What a channel may show besides the objects themselves. */
export type ExposedContext = {
  relationships: KnowledgeRelationship[];
  entities: KnowledgeEntity[];
  collections: KnowledgeCollection[];
  citations: KnowledgeCitation[];
  sources: KnowledgeSource[];
  media: MediaAsset[];
};

/** Keeps only the items the policy allows, without references to the ones it withholds. */
export function filterExposedContext(data: ExposureData, policy: ExposurePolicy): ExposedContext {
  return {
    relationships: (data.relationships ?? []).filter(policy.isRelationshipVisible),
    entities: (data.entities ?? []).filter(policy.isEntityVisible).map(policy.exposeEntity),
    collections: (data.collections ?? []).filter(policy.isCollectionVisible).map(policy.exposeCollection),
    citations: (data.citations ?? []).filter(policy.isCitationVisible),
    sources: (data.sources ?? []).filter(policy.isSourceVisible),
    media: (data.media ?? []).filter(policy.isMediaVisible).map(policy.exposeMedia),
  };
}

/**
 * Ids the object itself refers to: the lists it declares (at the top level, as in Markdown
 * frontmatter, or in its metadata) and the relationships that start from it.
 */
export function collectObjectReferences(
  object: KnowledgeObject,
  metadata?: ResolvedMetadata,
  relationships: KnowledgeRelationship[] = []
): Set<string> {
  const ids = new Set<string>();
  for (const holder of [object, object.metadata, metadata]) {
    for (const field of ["entities", "collections", "citations", "media"]) {
      const value = readField(holder, field);
      if (!Array.isArray(value)) continue;
      for (const id of value) if (typeof id === "string") ids.add(id);
    }
  }
  for (const relationship of relationships) {
    if (relationship.sourceId === object.id) ids.add(relationship.targetId);
  }
  return ids;
}

/** Narrows an exposed context to the items that relate to one object. */
export function selectObjectContext(
  object: KnowledgeObject,
  context: ExposedContext,
  metadata?: ResolvedMetadata
): ExposedContext {
  const relationships = context.relationships.filter(
    (r) => r.sourceId === object.id || r.targetId === object.id
  );
  const related = collectObjectReferences(object, metadata, relationships);
  for (const relationship of relationships) related.add(relationship.sourceId);

  const citations = context.citations.filter((c) => c.targetId === object.id || related.has(c.id));
  const citedSourceIds = new Set(citations.map((c) => c.sourceId));

  return {
    relationships,
    entities: context.entities.filter((e) => related.has(e.id)),
    collections: context.collections.filter(
      (c) => related.has(c.id) || c.items.some((item) => item.objectId === object.id)
    ),
    citations,
    sources: context.sources.filter((s) => citedSourceIds.has(s.id) || related.has(s.id)),
    media: context.media.filter((m) => related.has(m.id) || m.relatedObjectIds?.includes(object.id)),
  };
}
