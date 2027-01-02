import { mediaAssetFullSchema } from "../schemas/media.schema.js";
import { ValidationResult, ValidationIssue } from "../validation/validation-result.js";
import * as codes from "../validation/validation-codes.js";
import type { MediaAsset } from "../types/media.js";
import { readString } from "../internal/read-field.js";
import { findMediaClearanceIssues } from "./media-clearance.js";

/**
 * Validates a MediaAsset using the Zod schema and business rules.
 * Returns a ValidationResult with zero or more issues.
 */
export function validateMediaAsset(asset: unknown): ValidationResult {
  const checkedAt = new Date().toISOString();

  if (!asset || typeof asset !== "object") {
    return {
      valid: false,
      publishable: false,
      checkedAt,
      issues: [
        {
          id: "GC_MEDIA_NULL",
          severity: "error",
          code: codes.GC_MEDIA_ID_MISSING,
          message: "Media asset must be a non-null object.",
        },
      ],
    };
  }

  const parsed = mediaAssetFullSchema.safeParse(asset);
  const issues: ValidationIssue[] = [];

  if (!parsed.success) {
    for (const err of parsed.error.issues) {
      const field = err.path.join(".");
      issues.push({
        id: `GC_MEDIA_${field.toUpperCase()}_INVALID`,
        severity: "error",
        code: err.message.startsWith("GC_") ? err.message : codes.GC_MEDIA_ID_MISSING,
        message: err.message,
        field,
        objectId: readString(asset, "id"),
      });
    }
    return { valid: false, publishable: false, checkedAt, issues };
  }

  const a = parsed.data as MediaAsset;

  // Business rule: public active images should have alt text
  if (
    a.visibility === "public" &&
    a.status === "active" &&
    (a.type === "image" || a.type === "diagram" || a.type === "infographic" || a.type === "screenshot") &&
    !a.altText
  ) {
    issues.push({
      id: `GC_MEDIA_ALT_TEXT_MISSING_${a.id}`,
      severity: "warning",
      code: codes.GC_MEDIA_ALT_TEXT_MISSING,
      message: `Public image media asset '${a.id}' is missing altText for accessibility.`,
      objectId: a.id,
      field: "altText",
    });
  }

  // Business rule: private media must not have a canonicalUrl
  if ((a.visibility === "private" || a.visibility === "hidden") && a.canonicalUrl) {
    issues.push({
      id: `GC_MEDIA_PRIVATE_EXPOSED_${a.id}`,
      severity: "error",
      code: codes.GC_MEDIA_PRIVATE_EXPOSED,
      message: `Media asset '${a.id}' is private/hidden but has a canonicalUrl — this could expose private media publicly.`,
      objectId: a.id,
      field: "canonicalUrl",
    });
  }

  // Business rule: the consent and the privacy level can withhold an active public asset
  const clearanceIssues = a.status === "active" && a.visibility === "public" ? findMediaClearanceIssues(a) : [];
  for (const { field, code, message, recommendation } of clearanceIssues) {
    issues.push({ id: `${code}_${a.id}`, severity: "warning", code, message, objectId: a.id, field, recommendation });
  }

  const valid = issues.filter((i) => i.severity === "error").length === 0;
  const publishable = valid && clearanceIssues.length === 0;

  return { valid, publishable, checkedAt, issues };
}
