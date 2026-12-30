import type { RawKnowledgeInput } from "../types/knowledge-loader.js";
import type { LoaderDiagnostic } from "../types/loader-diagnostic.js";
import { knowledgeObjectSchema } from "../schemas/knowledge-object.schema.js";
import {
  aiMetadataSchema,
  geoCoreMetadataSchema,
  seoMetadataSchema,
  technicalMetadataSchema,
} from "../schemas/metadata.schema.js";
import { GC_LOADER_FIELD_MISSPELLED, GC_LOADER_FIELD_UNKNOWN } from "../validation/validation-codes.js";
import { createLoaderDiagnostic, isRecord } from "./loader-utils.js";

/** Frontmatter fields written at the top level and stored in the object's `metadata`. */
export const FRONTMATTER_METADATA_FIELDS = new Set([
  "entities",
  "topics",
  "domains",
  "audiences",
  "collections",
  "citations",
  "trustLevel",
  "freshness",
  "seo",
  "ai",
  "technical",
]);

const METADATA_FIELDS = Object.keys(geoCoreMetadataSchema.shape);

const OBJECT_FIELDS = [
  ...Object.keys(knowledgeObjectSchema.shape),
  // Read from the object itself by resolveMetadata().
  "reviewer",
  "owner",
  "publishedAt",
  "reviewedAt",
  "archivedAt",
  "canonicalUrl",
  "trustLevel",
  "freshness",
  // Read by the JSON-LD generator to choose and fill the schema.
  "type",
  "faqItems",
  "questions",
  "term",
  "definition",
  "entityId",
  "$schema",
];

const NESTED_FIELDS: Record<string, string[]> = {
  seo: Object.keys(seoMetadataSchema.unwrap().shape),
  ai: Object.keys(aiMetadataSchema.unwrap().shape),
  technical: Object.keys(technicalMetadataSchema.unwrap().shape),
};

/**
 * Fields that decide whether an object is published, with the number of typing mistakes
 * accepted before a field name is considered unrelated.
 */
const EXPOSURE_FIELDS = [
  { name: "visibility", tolerance: 2 },
  { name: "status", tolerance: 1 },
];

const simplify = (name: string): string =>
  name.normalize("NFD").replace(/[\u0300-\u036f\s_-]/g, "").toLowerCase();

/** Edit distance where swapping two neighbouring letters counts as one mistake. */
function editDistance(a: string, b: string): number {
  const rows: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) rows[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const substitution = rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, substitution);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
      }
    }
  }
  return rows[a.length][b.length];
}

function closestField(name: string, known: string[]): string | undefined {
  const simplified = simplify(name);
  return known.find((field) => editDistance(simplified, simplify(field)) <= (field.length > 6 ? 2 : 1));
}

/**
 * Reports field names that the engine does not read. A misspelled `visibility` or `status`
 * is an error, because ignoring it could publish an object its author meant to keep
 * private; other unknown names give a warning. `metadata` may hold custom fields, so only
 * misspellings of these two are reported there.
 *
 * In Markdown, `metadata` also holds the top-level fields that the loader copied there.
 */
export function checkFieldNames(
  content: Record<string, unknown>,
  input: RawKnowledgeInput,
  inputId: string | undefined
): LoaderDiagnostic[] {
  const diagnostics: LoaderDiagnostic[] = [];
  const movedFields = input.type === "markdown" ? FRONTMATTER_METADATA_FIELDS : new Set<string>();

  const check = (record: Record<string, unknown>, path: string, known: string[], allowsCustomFields = false): void => {
    for (const name of Object.keys(record)) {
      if (known.includes(name)) continue;
      const field = path + name;
      const common = { sourcePath: input.sourcePath, inputId, field };

      const exposure = EXPOSURE_FIELDS.find(({ name: target, tolerance }) => editDistance(simplify(name), target) <= tolerance);
      if (exposure) {
        diagnostics.push(
          createLoaderDiagnostic({
            ...common,
            severity: "error",
            code: GC_LOADER_FIELD_MISSPELLED,
            message:
              name === exposure.name
                ? `Field '${field}' has no effect there: '${exposure.name}' is a top-level field.`
                : `Unknown field '${field}' looks like a misspelling of '${exposure.name}'.`,
            recommendation: `Use '${exposure.name}' at the top level, or rename the field.`,
          })
        );
        continue;
      }
      if (allowsCustomFields) continue;

      const suggestion =
        path === "" && METADATA_FIELDS.includes(name) ? `metadata.${name}` : closestField(name, known);
      diagnostics.push(
        createLoaderDiagnostic({
          ...common,
          severity: "warning",
          code: GC_LOADER_FIELD_UNKNOWN,
          message: `Unknown field '${field}' is ignored.`,
          recommendation:
            field === "relationships"
              ? "Declare relationships in their own JSON input of type 'relationship'."
              : suggestion
                ? `Did you mean '${suggestion}'?`
                : "Remove it, or put custom data under 'metadata'.",
        })
      );
    }
  };

  check(content, "", [...OBJECT_FIELDS, ...movedFields]);
  if (isRecord(content.metadata)) {
    check(content.metadata, "metadata.", [...METADATA_FIELDS, "visibility"], true);
    for (const [block, known] of Object.entries(NESTED_FIELDS)) {
      const nested = content.metadata[block];
      if (isRecord(nested)) check(nested, movedFields.has(block) ? `${block}.` : `metadata.${block}.`, known);
    }
  }
  return diagnostics;
}
