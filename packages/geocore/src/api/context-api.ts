import type { KnowledgeDataset } from "../types/knowledge-dataset.js";
import type { KnowledgeObject } from "../types/knowledge-object.js";
import type { KnowledgeEntity } from "../types/entity.js";
import type { KnowledgeRelationship } from "../types/relationship.js";
import type { KnowledgeCitation, KnowledgeSource } from "../types/citation.js";
import type { ResolvedMetadata } from "../types/metadata.js";
import type { ApiContextRequest, ApiResponse } from "./api-types.js";
import { createApiResponse, createNotFoundResponse, createForbiddenResponse } from "./api-response.js";
import { resolveMetadata } from "../metadata/resolve-metadata.js";
import { filterActiveCitations } from "../citation/citation-filter.js";
import { buildSourceMap } from "../citation/citation-utils.js";
import { createExposurePolicy } from "../metadata/exposure-policy.js";
import { isNeverExposedObject, isPublicKnowledgeObject } from "../metadata/object-visibility.js";

/**
 * AI Context Package — a structured bundle of knowledge for AI consumption.
 * Contains the Knowledge Object, its metadata, related entities, relationships, and citations.
 */
export type AiContextPackage = {
  object: KnowledgeObject;
  metadata: ResolvedMetadata;
  entities: KnowledgeEntity[];
  relationships: KnowledgeRelationship[];
  citations: KnowledgeCitation[];
  sources: KnowledgeSource[];
  relatedObjectIds: string[];
  generatedAt: string;
};

/**
 * Builds an AI Context Package for a specific Knowledge Object.
 * This is the primary endpoint for AI/RAG consumption.
 */
export function getAiContext(
  dataset: KnowledgeDataset,
  request: ApiContextRequest
): ApiResponse<AiContextPackage> {
  const visibility = request.visibility ?? "public";
  const object = dataset.objects.find((o) => o.id === request.objectId);

  if (!object || isNeverExposedObject(object)) {
    return createNotFoundResponse(request.objectId, visibility);
  }

  // Enforce visibility for public contexts: must be published and public
  if (visibility === "public" && !isPublicKnowledgeObject(object)) {
    return createForbiddenResponse(
      `Knowledge Object '${request.objectId}' is not published and not publicly available for AI context.`
    );
  }

  const policy = createExposurePolicy(dataset, visibility);
  const entityIdsInDataset = new Set(dataset.entities.map((e) => e.id));

  // Resolve metadata from visible items only, so that nothing is inherited from hidden ones
  const metadata = policy.exposeMetadata(
    resolveMetadata({
      object,
      entities: dataset.entities.filter(policy.isEntityVisible),
      collections: dataset.collections.filter(policy.isCollectionVisible),
      defaults: {},
    })
  );

  // Collect related relationships whose other endpoint is visible
  const relationships = dataset.relationships.filter(
    (r) => (r.sourceId === object.id || r.targetId === object.id) && policy.isRelationshipVisible(r)
  );

  // Collect related entity IDs from relationships and metadata
  const entityIds = new Set<string>([
    ...(metadata.entities ?? []),
    ...relationships
      .flatMap((r) => [r.sourceId, r.targetId])
      .filter((id) => entityIdsInDataset.has(id)),
  ]);

  const entities = dataset.entities
    .filter((e) => entityIds.has(e.id) && policy.isEntityVisible(e))
    .map(policy.exposeEntity);

  // Collect active citations for this object, dropping those backed by a non-visible source
  const citations = filterActiveCitations(dataset.citations ?? []).filter(
    (c) => c.targetId === object.id && policy.isCitationVisible(c)
  );

  // Resolve sources for citations
  const sourceMap = buildSourceMap(dataset.sources ?? []);
  const sources = [...new Set(citations.map((c) => c.sourceId))]
    .map((id) => sourceMap.get(id))
    .filter((s): s is KnowledgeSource => s !== undefined);

  // Collect related object IDs from relationships
  const relatedObjectIds = [
    ...new Set(
      relationships.flatMap((r) => [r.sourceId, r.targetId]).filter((id) => id !== object.id)
    ),
  ];

  const contextPackage: AiContextPackage = {
    object: policy.exposeObject(object),
    metadata,
    entities,
    relationships,
    citations,
    sources,
    relatedObjectIds,
    generatedAt: new Date().toISOString(),
  };

  return createApiResponse(contextPackage, { visibility });
}
