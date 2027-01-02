import type { ConsentStatus, MediaAsset } from "../types/media.js";
import { GC_MEDIA_CONSENT_REQUIRED, GC_MEDIA_PRIVACY_RESTRICTED } from "../validation/validation-codes.js";

/** Why a media asset may not be published although its `status` and `visibility` allow it. */
export type MediaClearanceIssue = {
  field: "consentStatus" | "privacyLevel";
  code: string;
  message: string;
  recommendation: string;
};

const CONSENT_ALLOWING_PUBLICATION: readonly ConsentStatus[] = ["granted", "not-required"];

/**
 * The reasons why the consent or the privacy level of a media asset forbids its publication.
 * Both fields are optional, and an asset without them is not restricted. Once written, they must
 * clearly allow publication: a value that is empty or unknown does not.
 */
export function findMediaClearanceIssues(
  asset: Pick<MediaAsset, "id" | "consentStatus" | "privacyLevel">
): MediaClearanceIssue[] {
  const { id, consentStatus, privacyLevel } = asset;
  const issues: MediaClearanceIssue[] = [];
  if (consentStatus !== undefined && !CONSENT_ALLOWING_PUBLICATION.includes(consentStatus)) {
    issues.push({
      field: "consentStatus",
      code: GC_MEDIA_CONSENT_REQUIRED,
      message: `Media asset '${id}' may not be published: its consent is not confirmed (consentStatus: ${consentStatus}).`,
      recommendation:
        "Write 'consentStatus: granted' once the consent is given, or 'not-required' if none is needed. Otherwise use 'visibility: private'.",
    });
  }
  if (privacyLevel !== undefined && privacyLevel !== "public") {
    issues.push({
      field: "privacyLevel",
      code: GC_MEDIA_PRIVACY_RESTRICTED,
      message: `Media asset '${id}' may not be published: its privacy level is not public (privacyLevel: ${privacyLevel}).`,
      recommendation: "Use 'visibility: private', or 'privacyLevel: public' if everyone may see it.",
    });
  }
  return issues;
}

/** True when neither the consent nor the privacy level of the asset forbids its publication. */
export function isMediaCleared(asset: Pick<MediaAsset, "id" | "consentStatus" | "privacyLevel">): boolean {
  return findMediaClearanceIssues(asset).length === 0;
}
