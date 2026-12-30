import type { KnowledgeObject } from "../types/knowledge-object.js";
import type { ResolvedMetadata } from "../types/metadata.js";
import type { KnowledgeRelationship } from "../types/relationship.js";
import type { KnowledgeEntity } from "../types/entity.js";
import type { KnowledgeCollection } from "../types/collection.js";
import type { KnowledgeCitation, KnowledgeSource } from "../types/citation.js";
import type { MediaAsset } from "../types/media.js";
import { isActiveCitation } from "../citation/citation-utils.js";
import { readString } from "../internal/read-field.js";
import { createExposurePolicy, type ExposurePolicy } from "../metadata/exposure-policy.js";
import { dedupeSearchValues } from "./search-utils.js";

/** Who will read the document: decides which linked references may be named. */
export type ReferenceAudience = "public" | "internal";

export type ReferenceCatalogues = {
  objects?: KnowledgeObject[];
  relationships?: KnowledgeRelationship[];
  entities?: KnowledgeEntity[];
  collections?: KnowledgeCollection[];
  citations?: KnowledgeCitation[];
  media?: MediaAsset[];
  sources?: KnowledgeSource[];
};

/** Lookup tables over the catalogues, built once and shared by every document of a run. */
export type ReferenceIndex = {
  entities?: Map<string, KnowledgeEntity>;
  collections?: Map<string, KnowledgeCollection>;
  citations?: Map<string, KnowledgeCitation>;
  media?: Map<string, MediaAsset>;
  sources?: Map<string, KnowledgeSource>;
  relationshipsByNode: Map<string, KnowledgeRelationship[]>;
  collectionsByObject: Map<string, string[]>;
  citationsByTarget: Map<string, string[]>;
  mediaByObject: Map<string, string[]>;
  hasObjects: boolean;
  policyFor(audience: ReferenceAudience): ExposurePolicy;
};

export type LinkedReferences = {
  entities: string[];
  collections: string[];
  citations: string[];
  media: string[];
  /** Searchable labels of the linked entities: names and aliases, or the id when unknown. */
  entityLabels: string[];
};

type ReferenceKind = "entities" | "collections" | "citations" | "media";

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function byId<T extends { id: string }>(items: T[] | undefined): Map<string, T> | undefined {
  return items ? new Map(items.map((item) => [item.id, item])) : undefined;
}

export function createReferenceIndex(catalogues: ReferenceCatalogues): ReferenceIndex {
  const policies = new Map<ReferenceAudience, ExposurePolicy>();
  const index: ReferenceIndex = {
    entities: byId(catalogues.entities),
    collections: byId(catalogues.collections),
    citations: byId(catalogues.citations),
    media: byId(catalogues.media),
    sources: byId(catalogues.sources),
    relationshipsByNode: new Map(),
    collectionsByObject: new Map(),
    citationsByTarget: new Map(),
    mediaByObject: new Map(),
    hasObjects: catalogues.objects !== undefined,
    policyFor: (audience) => {
      const policy = policies.get(audience) ?? createExposurePolicy(catalogues, audience);
      policies.set(audience, policy);
      return policy;
    },
  };

  for (const relationship of catalogues.relationships ?? []) {
    push(index.relationshipsByNode, relationship.sourceId, relationship);
    if (relationship.targetId !== relationship.sourceId) {
      push(index.relationshipsByNode, relationship.targetId, relationship);
    }
  }
  for (const collection of catalogues.collections ?? []) {
    for (const item of collection.items ?? []) push(index.collectionsByObject, item.objectId, collection.id);
  }
  for (const citation of catalogues.citations ?? []) {
    push(index.citationsByTarget, citation.targetId, citation.id);
  }
  for (const asset of catalogues.media ?? []) {
    for (const objectId of asset.relatedObjectIds ?? []) push(index.mediaByObject, objectId, asset.id);
  }

  return index;
}

/**
 * False only for an id that a catalogue knows and that this audience must not see, as decided
 * by the shared exposure policy.
 */
function isReferenceVisible(id: string, index: ReferenceIndex, audience: ReferenceAudience): boolean {
  const policy = index.policyFor(audience);
  const citation = index.citations?.get(id);
  if (citation && !(index.sources && index.hasObjects)) {
    // The policy needs the source and the target of a citation. Without these catalogues, rely
    // on the citation itself and on the ends that are known.
    const isPublic = audience === "public";
    const visibility = readString(citation, "visibility") ?? "public";
    if (isPublic && (!isActiveCitation(citation) || visibility !== "public")) return false;
    if (visibility === "private" || visibility === "hidden") return false;
    return !policy.isNodeWithheld(citation.sourceId) && !policy.isNodeWithheld(citation.targetId);
  }
  return !policy.isNodeWithheld(id);
}

/**
 * Tells what the other end of a relationship is: from the catalogues, else from the id
 * prefix. The relationship type is a last resort for callers that gave no catalogue of
 * that kind; otherwise "mentions" on another object would be listed as an entity.
 */
function classifyNode(id: string, index: ReferenceIndex, outgoingType?: KnowledgeRelationship["type"]): ReferenceKind | undefined {
  if (index.entities?.has(id)) return "entities";
  if (index.collections?.has(id)) return "collections";
  if (index.citations?.has(id) || index.sources?.has(id)) return "citations";
  if (index.media?.has(id)) return "media";

  if (id.startsWith("entity_")) return "entities";
  if (id.startsWith("col_") || id.startsWith("collection_")) return "collections";
  if (id.startsWith("source_") || id.startsWith("citation_")) return "citations";
  if (id.startsWith("media_")) return "media";

  if ((outgoingType === "explains" || outgoingType === "mentions") && !index.entities) return "entities";
  if (outgoingType === "part_of" && !index.collections) return "collections";
  if (outgoingType === "cites" && !index.citations) return "citations";
  if (outgoingType === "uses_media" && !index.media) return "media";
  return undefined;
}

/**
 * Collects the references that are really linked to an object: its own reference fields,
 * the relationships it takes part in, the citations that target it, the collections that
 * contain it and the media related to it. References the audience may not see are dropped.
 */
export function resolveLinkedReferences(input: {
  object: KnowledgeObject;
  metadata?: ResolvedMetadata;
  index: ReferenceIndex;
  audience: ReferenceAudience;
}): LinkedReferences {
  const { object, metadata, index, audience } = input;

  const linked: Record<ReferenceKind, string[]> = {
    entities: [...(metadata?.entities ?? []), ...(object.metadata?.entities ?? [])],
    collections: [
      ...(metadata?.collections ?? []),
      ...(object.metadata?.collections ?? []),
      ...(index.collectionsByObject.get(object.id) ?? []),
    ],
    citations: [
      ...(metadata?.citations ?? []),
      ...(object.metadata?.citations ?? []),
      ...(object.citations ?? []),
      ...(index.citationsByTarget.get(object.id) ?? []),
    ],
    media: [...(object.media ?? []), ...(index.mediaByObject.get(object.id) ?? [])],
  };

  for (const relationship of index.relationshipsByNode.get(object.id) ?? []) {
    const outgoing = relationship.sourceId === object.id;
    const otherId = outgoing ? relationship.targetId : relationship.sourceId;
    const kind = classifyNode(otherId, index, outgoing ? relationship.type : undefined);
    if (kind) linked[kind].push(otherId);
  }

  const visible = (ids: string[]): string[] =>
    dedupeSearchValues(ids).filter((id) => isReferenceVisible(id, index, audience));

  const entities = visible(linked.entities);
  const entityLabels = entities.flatMap((id) => {
    const entity = index.entities?.get(id);
    return entity?.canonicalName
      ? [entity.canonicalName, ...(entity.aliases ?? []), ...(entity.synonyms ?? [])]
      : [id];
  });

  return {
    entities,
    collections: visible(linked.collections),
    citations: visible(linked.citations),
    media: visible(linked.media),
    entityLabels: dedupeSearchValues(entityLabels),
  };
}
