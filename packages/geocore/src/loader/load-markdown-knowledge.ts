import type { RawKnowledgeInput } from "../types/knowledge-loader.js";
import type { KnowledgeObject } from "../types/knowledge-object.js";
import type { LoaderDiagnostic } from "../types/loader-diagnostic.js";
import { parseSimpleFrontmatter } from "./frontmatter-parser.js";
import { FRONTMATTER_METADATA_FIELDS } from "./field-names.js";
import { loadKnowledgeObject } from "./load-knowledge-object.js";
import { createLoaderDiagnostic, isRecord } from "./loader-utils.js";
import {
  GC_LOADER_INPUT_CONTENT_MISSING,
  GC_LOADER_INPUT_CONTENT_INVALID,
} from "../validation/validation-codes.js";

/**
 * Loads a KnowledgeObject from raw Markdown knowledge input.
 */
export function loadMarkdownKnowledge(input: RawKnowledgeInput): {
  object?: KnowledgeObject;
  diagnostics: LoaderDiagnostic[];
} {
  const diagnostics: LoaderDiagnostic[] = [];
  const content = input.content;

  if (content === undefined || content === null) {
    diagnostics.push(
      createLoaderDiagnostic({
        severity: "error",
        code: GC_LOADER_INPUT_CONTENT_MISSING,
        message: "Raw input content is missing.",
        sourcePath: input.sourcePath,
        inputId: input.id,
      })
    );
    return { diagnostics };
  }

  if (typeof content !== "string") {
    diagnostics.push(
      createLoaderDiagnostic({
        severity: "error",
        code: GC_LOADER_INPUT_CONTENT_INVALID,
        message: "Raw input content for Markdown knowledge must be a string.",
        sourcePath: input.sourcePath,
        inputId: input.id,
      })
    );
    return { diagnostics };
  }

  const { data, body, diagnostics: fmDiagnostics } = parseSimpleFrontmatter(content);
  const documentId = typeof data.id === "string" && data.id !== "" ? data.id : input.id;
  diagnostics.push(...fmDiagnostics.map((d) => ({ ...d, sourcePath: input.sourcePath, inputId: documentId })));

  const hasParseErrors = fmDiagnostics.some(
    (d) => d.severity === "error" || d.severity === "critical"
  );
  if (hasParseErrors) {
    return { diagnostics };
  }

  // Construct the object content by combining frontmatter data and parsed body.
  const objectContent: Record<string, unknown> = { ...data, body };

  // Place metadata fields into the nested metadata object
  // Only a mapping can be merged; a scalar `metadata:` value is ignored rather than
  // being spread character by character.
  const metadataObj: Record<string, unknown> = {
    ...(isRecord(data.metadata) ? data.metadata : {}),
  };

  for (const key of Object.keys(data)) {
    if (FRONTMATTER_METADATA_FIELDS.has(key)) {
      metadataObj[key] = data[key];
    }
  }

  if (Object.keys(metadataObj).length > 0) {
    objectContent.metadata = metadataObj;
  }

  // Delegate loading to the standard object loader
  const loadResult = loadKnowledgeObject({ ...input, content: objectContent });

  diagnostics.push(...loadResult.diagnostics);

  return {
    object: loadResult.object,
    diagnostics,
  };
}
