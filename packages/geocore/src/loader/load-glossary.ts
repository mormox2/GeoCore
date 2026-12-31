import type { RawKnowledgeInput } from "../types/knowledge-loader.js";
import type { GlossaryEntry } from "../types/glossary.js";
import type { LoaderDiagnostic } from "../types/loader-diagnostic.js";
import { isRecord, createLoaderDiagnostic, createIsoTimestamp } from "./loader-utils.js";
import { checkHidingFields } from "./field-names.js";
import * as codes from "../validation/validation-codes.js";

/**
 * Loads a GlossaryEntry from raw knowledge input.
 */
export function loadGlossaryEntry(input: RawKnowledgeInput): {
  glossaryEntry?: GlossaryEntry;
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
        message: "Raw input content for GlossaryEntry must be an object.",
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
        code: codes.GC_LOADER_GLOSSARY_MISSING_ID,
        message: "Glossary Entry is missing 'id'.",
        sourcePath: input.sourcePath,
        inputId: inputId,
        field: "id",
      })
    );
  }

  const requiredFields = ["term", "slug", "definition", "language", "status", "audience"];
  requiredFields.forEach((field) => {
    if (!content[field]) {
      diagnostics.push(
        createLoaderDiagnostic({
          severity: "error",
          code: codes.GC_LOADER_INPUT_CONTENT_INVALID,
          message: `Glossary Entry is missing required field '${field}'.`,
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
  const glossaryEntry = {
    createdAt: now,
    updatedAt: now,
    ...(content as Partial<GlossaryEntry>),
  } as GlossaryEntry;

  return { glossaryEntry, diagnostics };
}
