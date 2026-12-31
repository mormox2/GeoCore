import type { RawKnowledgeInput } from "../types/knowledge-loader.js";
import type { KnowledgeSource, KnowledgeCitation } from "../types/citation.js";
import type { LoaderDiagnostic } from "../types/loader-diagnostic.js";
import { isRecord, createLoaderDiagnostic, createIsoTimestamp } from "./loader-utils.js";
import { checkHidingFields } from "./field-names.js";
import * as codes from "../validation/validation-codes.js";

/**
 * Loads a KnowledgeSource from raw knowledge input.
 */
export function loadSource(input: RawKnowledgeInput): {
  source?: KnowledgeSource;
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
        message: "Raw input content for KnowledgeSource must be an object.",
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
        code: codes.GC_LOADER_SOURCE_MISSING_ID,
        message: "Source is missing 'id'.",
        sourcePath: input.sourcePath,
        inputId: inputId,
        field: "id",
      })
    );
  }

  const requiredFields = ["type", "title", "status"];
  requiredFields.forEach((field) => {
    if (!content[field]) {
      diagnostics.push(
        createLoaderDiagnostic({
          severity: "error",
          code: codes.GC_LOADER_INPUT_CONTENT_INVALID,
          message: `Source is missing required field '${field}'.`,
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
  const source = {
    createdAt: now,
    updatedAt: now,
    ...(content as Partial<KnowledgeSource>),
  } as KnowledgeSource;

  return { source, diagnostics };
}

/**
 * Loads a KnowledgeCitation from raw knowledge input.
 */
export function loadCitation(input: RawKnowledgeInput): {
  citation?: KnowledgeCitation;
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
        message: "Raw input content for KnowledgeCitation must be an object.",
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
        code: codes.GC_LOADER_CITATION_MISSING_ID,
        message: "Citation is missing 'id'.",
        sourcePath: input.sourcePath,
        inputId: inputId,
        field: "id",
      })
    );
  }

  const requiredFields = ["sourceId", "targetId", "purpose", "status"];
  requiredFields.forEach((field) => {
    if (!content[field]) {
      diagnostics.push(
        createLoaderDiagnostic({
          severity: "error",
          code: codes.GC_LOADER_INPUT_CONTENT_INVALID,
          message: `Citation is missing required field '${field}'.`,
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
  const citation = {
    createdAt: now,
    updatedAt: now,
    ...(content as Partial<KnowledgeCitation>),
  } as KnowledgeCitation;

  return { citation, diagnostics };
}
