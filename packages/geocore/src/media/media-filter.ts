import type { MediaAsset, MediaType, MediaStatus, MediaVisibility } from "../types/media.js";
import { isRenderableMedia } from "./media-utils.js";

export type MediaFilterOptions = {
  type?: MediaType;
  status?: MediaStatus;
  /** Exact declared visibility. Use `filterPublicMedia` for the assets that may be published. */
  visibility?: MediaVisibility;
  language?: string;
  relatedObjectId?: string;
  relatedEntityId?: string;
};

/**
 * Filters an array of MediaAssets based on filter options.
 */
export function filterMedia(
  assets: MediaAsset[],
  options: MediaFilterOptions
): MediaAsset[] {
  return assets.filter((asset) => {
    if (options.type !== undefined && asset.type !== options.type) {
      return false;
    }
    if (options.status !== undefined && asset.status !== options.status) {
      return false;
    }
    if (options.visibility !== undefined && asset.visibility !== options.visibility) {
      return false;
    }
    if (options.language !== undefined && asset.language !== options.language) {
      return false;
    }
    if (options.relatedObjectId !== undefined) {
      if (!asset.relatedObjectIds?.includes(options.relatedObjectId)) {
        return false;
      }
    }
    if (options.relatedEntityId !== undefined) {
      if (!asset.relatedEntityIds?.includes(options.relatedEntityId)) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Returns only the media assets that may be published (see `isRenderableMedia`).
 */
export function filterPublicMedia(assets: MediaAsset[]): MediaAsset[] {
  return assets.filter(isRenderableMedia);
}

/**
 * Returns all media assets related to a given object ID.
 */
export function filterMediaForObject(
  assets: MediaAsset[],
  objectId: string
): MediaAsset[] {
  return assets.filter((a) => a.relatedObjectIds?.includes(objectId));
}

/**
 * Returns all media assets related to a given entity ID.
 */
export function filterMediaForEntity(
  assets: MediaAsset[],
  entityId: string
): MediaAsset[] {
  return assets.filter((a) => a.relatedEntityIds?.includes(entityId));
}

/**
 * Returns only image-type media (image, diagram, screenshot, infographic).
 */
export function filterImageMedia(assets: MediaAsset[]): MediaAsset[] {
  const imageTypes = new Set<MediaType>(["image", "diagram", "screenshot", "infographic"]);
  return assets.filter((a) => imageTypes.has(a.type));
}

/**
 * Returns only video-type media.
 */
export function filterVideoMedia(assets: MediaAsset[]): MediaAsset[] {
  return assets.filter((a) => a.type === "video");
}
