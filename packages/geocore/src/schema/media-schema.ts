import { MediaAsset } from "../types/media.js";
import { JsonLdObject } from "../types/json-ld.js";
import { isPublicMediaAsset, omitUndefined, mapMediaTypeToSchemaType } from "./schema-utils.js";

/**
 * Creates a Schema.org Media JSON-LD object.
 */
export function createMediaSchema(media: MediaAsset): JsonLdObject {
  const schemaType = mapMediaTypeToSchemaType(media.type);

  const isPublic = isPublicMediaAsset(media);
  const contentUrl = isPublic ? (media.canonicalUrl || media.source) : undefined;

  const base: JsonLdObject = {
    "@context": "https://schema.org",
    "@type": schemaType,
    name: media.title,
    description: media.description || undefined,
    caption: media.caption || undefined,
    contentUrl,
  };

  if (schemaType === "VideoObject") {
    (base as Record<string, unknown>).thumbnailUrl = isPublic && media.thumbnailId ? `/media/${media.thumbnailId}` : undefined;
    (base as Record<string, unknown>).duration = media.duration ? `PT${media.duration}S` : undefined;
  }

  return omitUndefined(base) as JsonLdObject;
}
