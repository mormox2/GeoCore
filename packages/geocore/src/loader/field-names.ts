import type { RawKnowledgeInput } from "../types/knowledge-loader.js";
import type { LoaderDiagnostic } from "../types/loader-diagnostic.js";
import { knowledgeObjectSchema } from "../schemas/knowledge-object.schema.js";
import {
  aiMetadataSchema,
  geoCoreMetadataSchema,
  seoMetadataSchema,
  technicalMetadataSchema,
} from "../schemas/metadata.schema.js";
import {
  GC_LOADER_FIELD_INEFFECTIVE,
  GC_LOADER_FIELD_MISPLACED,
  GC_LOADER_FIELD_MISSPELLED,
  GC_LOADER_FIELD_UNKNOWN,
} from "../validation/validation-codes.js";
import { asString, createLoaderDiagnostic, isRecord } from "./loader-utils.js";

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

/**
 * Fields that other tools use to hide a page and that the engine does not read, under their
 * simplified name: the value that asks to hide the object, and what to write instead.
 */
const INEFFECTIVE_FIELDS = new Map<string, { hidesWhen: boolean; replacement: string }>([
  ["draft", { hidesWhen: true, replacement: "status: draft" }],
  ["brouillon", { hidesWhen: true, replacement: "status: draft" }],
  ["unpublished", { hidesWhen: true, replacement: "status: draft" }],
  ["published", { hidesWhen: false, replacement: "status: draft" }],
  ["publie", { hidesWhen: false, replacement: "status: draft" }],
  ["archived", { hidesWhen: true, replacement: "status: archived" }],
  ["private", { hidesWhen: true, replacement: "visibility: private" }],
  ["prive", { hidesWhen: true, replacement: "visibility: private" }],
  ["hidden", { hidesWhen: true, replacement: "visibility: private" }],
  ["unlisted", { hidesWhen: true, replacement: "visibility: private" }],
  ["internal", { hidesWhen: true, replacement: "visibility: internal" }],
  ["visible", { hidesWhen: false, replacement: "visibility: private" }],
  ["public", { hidesWhen: false, replacement: "visibility: private" }],
]);

/** Reads a yes/no value; frontmatter values are text. Anything else is `undefined`. */
function asBoolean(value: unknown): boolean | undefined {
  if (typeof value === "object") return undefined;
  const text = String(value).trim().toLowerCase();
  if (["true", "yes", "on", "1", "oui"].includes(text)) return true;
  if (["false", "no", "off", "0", "non"].includes(text)) return false;
  return undefined;
}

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

/** The exposure field this name is, or is a misspelling of. */
const findExposureField = (name: string) =>
  EXPOSURE_FIELDS.find((field) => editDistance(simplify(name), field.name) <= field.tolerance);

const findIneffectiveField = (name: string) => INEFFECTIVE_FIELDS.get(simplify(name).replace(/^is/, ""));

function closestField(name: string, known: string[]): string | undefined {
  const simplified = simplify(name);
  return known.find((field) => editDistance(simplified, simplify(field)) <= (field.length > 6 ? 2 : 1));
}

/**
 * Reports field names that the engine does not read. A misspelled `visibility` or `status`
 * is an error, because ignoring it could publish an object its author meant to keep
 * private. For the same reason, `draft: true`, `public: false` and the like are errors, and so
 * is any value of these fields that does not clearly ask to publish (`draft:` left empty, a
 * date). `draft: false` hides nothing, so it gives a warning like other unknown names.
 *
 * `metadata` may hold custom fields, so only misspellings of these two and explicit requests
 * to hide the object are reported there.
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

      const exposure = findExposureField(name);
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

      const ineffective = findIneffectiveField(name);
      const requested = ineffective && asBoolean(record[name]);
      if (ineffective && (requested === ineffective.hidesWhen || (requested === undefined && !allowsCustomFields))) {
        diagnostics.push(
          createLoaderDiagnostic({
            ...common,
            severity: "error",
            code: GC_LOADER_FIELD_INEFFECTIVE,
            message: `Field '${field}' has no effect and does not hide the object: use '${ineffective.replacement}'.`,
            recommendation:
              `Replace it with '${ineffective.replacement}' at the top level, or remove it if the object may be published.` +
              (ineffective.replacement === "status: draft" && !ineffective.hidesWhen ? " For a publication date, use 'publishedAt'." : ""),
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
              : ineffective
                ? "Remove it: only 'status' and 'visibility' decide whether the object is published."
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

/**
 * Reports the fields written beside `content` in a source file, which the engine does not read.
 * Whatever its value, a field that decides on publication, or looks like it does, is an error:
 * its author may believe the content is hidden. That includes the ones inside an outer block,
 * such as a misplaced `metadata`. Other fields give a warning.
 */
export function checkOuterFields(input: RawKnowledgeInput): LoaderDiagnostic[] {
  const diagnostics: LoaderDiagnostic[] = [];
  const inputId = (isRecord(input.content) && asString(input.content.id)) || input.id;

  const check = (record: Record<string, unknown>, path: string): void => {
    for (const [name, value] of Object.entries(record)) {
      const field = path + name;
      const common = { sourcePath: input.sourcePath, inputId, field };
      const exposure = findExposureField(name);
      const ineffective = findIneffectiveField(name);

      if (exposure || ineffective) {
        let advice: string;
        if (input.type === "relationship") {
          advice = "remove it. A relationship has no visibility of its own: it is hidden when one of its two ends is";
        } else if (exposure) {
          advice = `move it inside 'content'${field === exposure.name ? "" : ` as '${exposure.name}'`}`;
        } else {
          advice = `write '${ineffective?.replacement}' inside 'content' instead`;
        }
        diagnostics.push(
          createLoaderDiagnostic({
            ...common,
            severity: "error",
            code: GC_LOADER_FIELD_MISPLACED,
            message: `Field '${field}' has no effect beside 'content': ${advice}.`,
            recommendation:
              input.type === "relationship"
                ? "Remove the field."
                : "Only the fields inside 'content' are read (inside each item when it is a list). Remove the field if the content may be published.",
          })
        );
        continue;
      }

      if (path === "") {
        diagnostics.push(
          createLoaderDiagnostic({
            ...common,
            severity: "warning",
            code: GC_LOADER_FIELD_UNKNOWN,
            message: `Field '${field}' beside 'content' is ignored.`,
            recommendation: "Move it inside 'content', or remove it.",
          })
        );
      }
      if (isRecord(value)) check(value, `${field}.`);
    }
  };

  check(input.outerFields ?? {}, "");
  return diagnostics;
}
