import type { MediaAsset } from "../types/media.js";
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
 * Returns a single Media Asset by ID, respecting visibility rules.
 */
export function getMedia(
  dataset: KnowledgeDataset,
  request: ApiGetRequest
): ApiResponse<MediaAsset> {
  const visibility = request.visibility ?? "public";
  const media = dataset.media?.find((m) => m.id === request.id);

  if (!media) {
    return createNotFoundResponse(request.id, visibility);
  }

  const policy = createExposurePolicy(dataset, visibility);
  if (!policy.isMediaVisible(media)) {
    return createForbiddenResponse(
      visibility === "public"
        ? `Media asset '${request.id}' is not publicly available.`
        : `Media asset '${request.id}' is private and not accessible.`
    );
  }

  return createApiResponse(policy.exposeMedia(media), { visibility });
}

/**
 * Returns a list of media assets, respecting visibility rules.
 */
export function listMedia(
  dataset: KnowledgeDataset,
  request: ApiListRequest = {}
): ApiListResponse<MediaAsset> {
  const visibility = request.visibility ?? "public";

  const policy = createExposurePolicy(dataset, visibility);

  let media = (dataset.media ?? []).filter(policy.isMediaVisible);

  if (request.language) {
    media = media.filter((m) => m.language === request.language);
  }

  if (request.status && visibility === "internal") {
    media = media.filter((m) => m.status === request.status);
  }

  const total = media.length;

  if (request.offset !== undefined) {
    media = media.slice(request.offset);
  }
  if (request.limit !== undefined) {
    media = media.slice(0, request.limit);
  }

  return createApiListResponse(media.map(policy.exposeMedia), { visibility, total });
}
