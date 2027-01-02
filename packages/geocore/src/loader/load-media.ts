import type { RawKnowledgeInput } from "../types/knowledge-loader.js";
import type { MediaAsset } from "../types/media.js";
import type { LoaderDiagnostic } from "../types/loader-diagnostic.js";
import { isRecord, createLoaderDiagnostic, createIsoTimestamp } from "./loader-utils.js";
import { checkHidingFields } from "./field-names.js";
import { findMediaClearanceIssues } from "../media/media-clearance.js";
import * as codes from "../validation/validation-codes.js";

/**
 * Loads a MediaAsset from raw knowledge input.
 */
export function loadMediaAsset(input: RawKnowledgeInput): {
  media?: MediaAsset;
  diagnostics: LoaderDiagnostic[];
} {
  const diagnostics: LoaderDiagnostic[] = [];
  const content = input.content;

  if (content === undefined || content === null) {
    diagnostics.push(
      createLoaderDiagnostic({
        severity: "error",
        code: codes.GC_LOADER_INPUT_CONTENT_MISSING,
        message: "Raw input content is missing.",
        sourcePath: input.sourcePath,
        inputId: input.id,
      })
    );
    return { diagnostics };
  }

  if (!isRecord(content)) {
    diagnostics.push(
      createLoaderDiagnostic({
        severity: "error",
        code: codes.GC_LOADER_INPUT_CONTENT_INVALID,
        message: "Raw input content for MediaAsset must be an object.",
        sourcePath: input.sourcePath,
        inputId: input.id,
      })
    );
    return { diagnostics };
  }

  const inputId = (content.id as string) || input.id;

  diagnostics.push(...checkHidingFields(content, input, inputId));

  if (!content.id) {
    diagnostics.push(
      createLoaderDiagnostic({
        severity: "error",
        code: codes.GC_LOADER_MEDIA_MISSING_ID,
        message: "Media Asset is missing 'id'.",
        sourcePath: input.sourcePath,
        inputId: inputId,
        field: "id",
      })
    );
  }

  const requiredFields = ["type", "title", "status", "source", "visibility"];
  requiredFields.forEach((field) => {
    if (!content[field]) {
      diagnostics.push(
        createLoaderDiagnostic({
          severity: "error",
          code: codes.GC_LOADER_INPUT_CONTENT_INVALID,
          message: `Media Asset is missing required field '${field}'.`,
          sourcePath: input.sourcePath,
          inputId: inputId,
          field,
        })
      );
    }
  });

  if (diagnostics.some((d) => d.severity === "error")) {
    return { diagnostics };
  }

  const now = createIsoTimestamp();
  // Required fields were checked above; this is the raw-input boundary.
  const media = {
    createdAt: now,
    updatedAt: now,
    ...(content as Partial<MediaAsset>),
  } as MediaAsset;

  // The asset asks to be published, and every public channel leaves it out: say why.
  if (media.status === "active" && media.visibility === "public") {
    for (const issue of findMediaClearanceIssues(media)) {
      diagnostics.push(
        createLoaderDiagnostic({ ...issue, severity: "warning", sourcePath: input.sourcePath, inputId })
      );
    }
  }

  return { media, diagnostics };
}
