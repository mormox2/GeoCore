import type { KnowledgeObject, MediaAsset } from "@mormo_mossaab/geocore";
import { isNeverExposedObject, isPublicKnowledgeObject } from "@mormo_mossaab/geocore";
import type { MediaAssetQueryFilter, ObjectQueryFilter } from "./repository-interface.js";

// Filters that cannot be expressed in portable SQL (they read JSON fields) live here, so
// that the memory and SQL adapters apply exactly the same rules.

/** True when the filter needs matchesObjectContent(), i.e. SQL columns are not enough. */
export function hasObjectContentFilter(filter: ObjectQueryFilter = {}): boolean {
  return Boolean(filter.visibility) || Boolean(filter.tags?.length);
}

/** Applies the `visibility` and `tags` filters. */
export function matchesObjectContent(object: KnowledgeObject, filter: ObjectQueryFilter = {}): boolean {
  if (filter.visibility === "public" && !isPublicKnowledgeObject(object)) return false;
  if (filter.visibility && isNeverExposedObject(object)) return false;
  if (filter.tags?.length && !filter.tags.some((tag) => object.tags?.includes(tag))) return false;
  return true;
}

/** Applies the `relatedObjectId` filter. */
export function matchesMediaContent(media: MediaAsset, filter: MediaAssetQueryFilter = {}): boolean {
  return !filter.relatedObjectId || Boolean(media.relatedObjectIds?.includes(filter.relatedObjectId));
}

/** Normalises a `limit`/`offset`: undefined when absent or not finite, never negative. */
export function toPageBound(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  return Math.max(0, Math.trunc(value));
}

export function paginate<T>(list: T[], page: { limit?: number; offset?: number } = {}): T[] {
  const start = toPageBound(page.offset) ?? 0;
  const limit = toPageBound(page.limit);
  return list.slice(start, limit === undefined ? undefined : start + limit);
}

/** Sorts by id, the listing order shared by every adapter. */
export function sortById<T extends { id: string }>(records: Iterable<T>): T[] {
  return [...records].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
