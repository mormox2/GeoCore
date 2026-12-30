import type { KnowledgeEntity } from "../types/entity.js";
import type { KnowledgeDataset } from "../types/knowledge-dataset.js";
import type { ApiGetRequest, ApiListRequest, ApiResponse, ApiListResponse } from "./api-types.js";
import {
  createApiResponse,
  createApiListResponse,
  createNotFoundResponse,
  createForbiddenResponse,
} from "./api-response.js";
import { createExposurePolicy } from "../metadata/exposure-policy.js";

/**
 * Returns a single Entity by ID, respecting visibility rules.
 */
export function getEntity(
  dataset: KnowledgeDataset,
  request: ApiGetRequest
): ApiResponse<KnowledgeEntity> {
  const visibility = request.visibility ?? "public";
  const entity = dataset.entities.find((e) => e.id === request.id);

  if (!entity) {
    return createNotFoundResponse(request.id, visibility);
  }

  const policy = createExposurePolicy(dataset, visibility);
  if (!policy.isEntityVisible(entity)) {
    return createForbiddenResponse(
      `Entity '${request.id}' is not published and not publicly available.`
    );
  }

  return createApiResponse(policy.exposeEntity(entity), { visibility });
}

/**
 * Returns a list of entities, respecting visibility rules.
 */
export function listEntities(
  dataset: KnowledgeDataset,
  request: ApiListRequest = {}
): ApiListResponse<KnowledgeEntity> {
  const visibility = request.visibility ?? "public";

  const policy = createExposurePolicy(dataset, visibility);

  let entities = dataset.entities.filter(policy.isEntityVisible);

  if (request.language) {
    entities = entities.filter((e) => e.language === request.language);
  }

  if (request.status && visibility === "internal") {
    entities = entities.filter((e) => e.status === request.status);
  }

  const total = entities.length;

  if (request.offset !== undefined) {
    entities = entities.slice(request.offset);
  }
  if (request.limit !== undefined) {
    entities = entities.slice(0, request.limit);
  }

  return createApiListResponse(entities.map(policy.exposeEntity), { visibility, total });
}
