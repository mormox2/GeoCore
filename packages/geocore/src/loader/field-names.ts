import type { RawKnowledgeInput, RawKnowledgeInputType } from "../types/knowledge-loader.js";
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

type ExposureField = {
  name: string;
  /** Number of typing mistakes accepted before a field name is considered unrelated. */
  tolerance: number;
  /** Other simplified names under which its author may write it. */
  aliases?: string[];
};

/** Fields that decide whether any content is published. */
const EXPOSURE_FIELDS: ExposureField[] = [
  { name: "visibility", tolerance: 2 },
  { name: "status", tolerance: 1 },
];

/** Media assets have two more (see `findMediaClearanceIssues`). */
const MEDIA_EXPOSURE_FIELDS: ExposureField[] = [
  ...EXPOSURE_FIELDS,
  { name: "consentStatus", tolerance: 2, aliases: ["consent", "consentement"] },
  { name: "privacyLevel", tolerance: 2, aliases: ["privacy", "confidentiality", "confidentialite"] },
];

const simplify = (name: string): string =>
  name.normalize("NFD").replace(/[\u0300-\u036f\s_-]/g, "").toLowerCase();

/**
 * Fields that other tools use to hide a page and that the engine does not read, under their
 * simplified name: the value that asks to hide the object, and what to write instead.
 */
type IneffectiveField = { hidesWhen: boolean; replacement: string };
const INEFFECTIVE_FIELDS = new Map<string, IneffectiveField>([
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

/** The same for the privacy level, which only media assets have. */
const MEDIA_INEFFECTIVE_FIELDS = new Map<string, IneffectiveField>([
  ...INEFFECTIVE_FIELDS,
  ["confidential", { hidesWhen: true, replacement: "privacyLevel: confidential" }],
  ["confidentiel", { hidesWhen: true, replacement: "privacyLevel: confidential" }],
  ["sensitive", { hidesWhen: true, replacement: "privacyLevel: sensitive" }],
  ["sensible", { hidesWhen: true, replacement: "privacyLevel: sensitive" }],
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

/** The exposure field of this type of content that the name is, or is a misspelling of. */
function findExposureField(name: string, type: RawKnowledgeInputType): ExposureField | undefined {
  const simplified = simplify(name);
  return (type === "media" ? MEDIA_EXPOSURE_FIELDS : EXPOSURE_FIELDS).find(
    (field) => editDistance(simplified, simplify(field.name)) <= field.tolerance || field.aliases?.includes(simplified)
  );
}

const findIneffectiveField = (name: string, type: RawKnowledgeInputType): IneffectiveField | undefined =>
  (type === "media" ? MEDIA_INEFFECTIVE_FIELDS : INEFFECTIVE_FIELDS).get(simplify(name).replace(/^is/, ""));

const RELATIONSHIP_ADVICE =
  "remove it. A relationship has no visibility of its own: it is hidden when one of its two ends is";

/** Types whose `status` has no 'archived' value. */
const TYPES_WITHOUT_ARCHIVED = new Set<RawKnowledgeInputType>(["entity", "taxonomy-term", "citation"]);

/** The field that holds a publication date, for the types that have one. */
const PUBLICATION_DATE_FIELDS: Partial<Record<RawKnowledgeInputType, string>> = {
  "knowledge-object": "publishedAt",
  markdown: "publishedAt",
  collection: "publishedAt",
  "glossary-entry": "publishedAt",
  source: "publicationDate",
};

const replacementFor = (field: { replacement: string }, type: RawKnowledgeInputType): string =>
  field.replacement === "status: archived" && TYPES_WITHOUT_ARCHIVED.has(type) ? "status: deprecated" : field.replacement;

function closestField(name: string, known: string[]): string | undefined {
  const simplified = simplify(name);
  return known.find((field) => editDistance(simplified, simplify(field)) <= (field.length > 6 ? 2 : 1));
}

type FieldContext = {
  /** Where the field is, such as `metadata.`; empty at the top level. */
  path: string;
  /** Custom fields are allowed there: only an explicit request to hide the content is an error. */
  allowsCustomFields?: boolean;
  inputId: string | undefined;
};

/**
 * The error for a field that its author may believe hides the content although the engine does
 * not read it: a misspelled `visibility` or `status`, `draft: true`, `public: false`…
 */
function findHidingFieldError(
  name: string,
  value: unknown,
  input: RawKnowledgeInput,
  { path, allowsCustomFields = false, inputId }: FieldContext
): LoaderDiagnostic | undefined {
  const field = path + name;
  const common = { severity: "error" as const, sourcePath: input.sourcePath, inputId, field };

  const exposure = findExposureField(name, input.type);
  if (exposure) {
    return createLoaderDiagnostic({
      ...common,
      code: GC_LOADER_FIELD_MISSPELLED,
      message:
        name === exposure.name
          ? `Field '${field}' has no effect there: '${exposure.name}' is a top-level field.`
          : `Unknown field '${field}' looks like a misspelling of '${exposure.name}'.`,
      recommendation: `Use '${exposure.name}' at the top level, or rename the field.`,
    });
  }

  const ineffective = findIneffectiveField(name, input.type);
  if (!ineffective) return undefined;
  const requested = asBoolean(value);
  if (requested !== ineffective.hidesWhen && (requested !== undefined || allowsCustomFields)) return undefined;

  const replacement = replacementFor(ineffective, input.type);
  const dateField = PUBLICATION_DATE_FIELDS[input.type];
  const mayBeDate = dateField && ineffective.replacement === "status: draft" && !ineffective.hidesWhen;
  return createLoaderDiagnostic({
    ...common,
    code: GC_LOADER_FIELD_INEFFECTIVE,
    message: `Field '${field}' has no effect and does not hide the ${contentLabel(input.type)}: use '${replacement}'.`,
    recommendation:
      `Replace it with '${replacement}' at the top level, or remove it if the ${contentLabel(input.type)} may be published.` +
      (mayBeDate ? ` For a publication date, use '${dateField}'.` : ""),
  });
}

const contentLabel = (type: RawKnowledgeInputType): string =>
  type === "markdown" || type === "knowledge-object" ? "object" : type.replace("-", " ");

/**
 * True for a `status` or `visibility` in `metadata` that asks to hide the object but loses to the
 * top level: the status is only read there, and a visibility there comes first.
 */
function isOverridden(name: string, value: unknown, content: Record<string, unknown>): boolean {
  if (value === undefined || value === null) return false;
  if (name === "status") return value !== "published" && value !== content.status;
  return name === "visibility" && value !== "public" && content.visibility === "public";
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
      if (known.includes(name) && !(path === "metadata." && isOverridden(name, record[name], content))) continue;
      const field = path + name;
      const hidingError = findHidingFieldError(name, record[name], input, { path, allowsCustomFields, inputId });
      if (hidingError) {
        diagnostics.push(hidingError);
        continue;
      }
      if (allowsCustomFields) continue;

      const suggestion =
        path === "" && METADATA_FIELDS.includes(name) ? `metadata.${name}` : closestField(name, known);
      diagnostics.push(
        createLoaderDiagnostic({
          sourcePath: input.sourcePath,
          inputId,
          field,
          severity: "warning",
          code: GC_LOADER_FIELD_UNKNOWN,
          message: `Unknown field '${field}' is ignored.`,
          recommendation:
            field === "relationships"
              ? "Declare relationships in their own JSON input of type 'relationship'."
              : findIneffectiveField(name, input.type)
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
 * The same protection for the other types of content (entities, collections, sources…): reports
 * the fields that look like they hide the content but do not. Other unknown fields are not
 * reported. In media, that includes the misspellings of `consentStatus` and `privacyLevel`. A relationship reads neither `visibility` nor `status`, so these are refused there
 * unless their value plainly allows publication.
 */
export function checkHidingFields(
  content: Record<string, unknown>,
  input: RawKnowledgeInput,
  inputId: string | undefined
): LoaderDiagnostic[] {
  const diagnostics: LoaderDiagnostic[] = [];
  const isRelationship = input.type === "relationship";

  const check = (record: Record<string, unknown>, path: string, allowsCustomFields: boolean): void => {
    for (const [name, value] of Object.entries(record)) {
      const exposure = findExposureField(name, input.type);
      if (exposure && name === exposure.name && path === "" && !isRelationship) continue;

      const field = path + name;
      const publishes = isRelationship && exposure && ["public", "published", "active"].includes(String(value));
      const error = publishes ? undefined : findHidingFieldError(name, value, input, { path, allowsCustomFields, inputId });
      if (error) {
        diagnostics.push(
          isRelationship
            ? createLoaderDiagnostic({
                severity: "error",
                code: GC_LOADER_FIELD_INEFFECTIVE,
                message: `Field '${field}' has no effect: ${RELATIONSHIP_ADVICE}.`,
                sourcePath: input.sourcePath,
                inputId,
                field,
                recommendation: "Remove the field.",
              })
            : error
        );
      } else if (publishes || (findIneffectiveField(name, input.type) && !allowsCustomFields)) {
        diagnostics.push(
          createLoaderDiagnostic({
            severity: "warning",
            code: GC_LOADER_FIELD_UNKNOWN,
            message: `Unknown field '${field}' is ignored.`,
            sourcePath: input.sourcePath,
            inputId,
            field,
            recommendation: isRelationship
              ? "Remove it: a relationship is published when its two ends are."
              : input.type === "media"
                ? "Remove it: only 'status', 'visibility', 'consentStatus' and 'privacyLevel' decide whether the media is published."
                : "Remove it: only 'status' and 'visibility' decide whether the content is published.",
          })
        );
      }
    }
  };

  check(content, "", false);
  if (isRecord(content.metadata)) check(content.metadata, "metadata.", true);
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
      const exposure = findExposureField(name, input.type);
      const ineffective = findIneffectiveField(name, input.type);

      if (exposure || ineffective) {
        let advice: string;
        if (input.type === "relationship") {
          advice = RELATIONSHIP_ADVICE;
        } else if (exposure) {
          advice = `move it inside 'content'${field === exposure.name ? "" : ` as '${exposure.name}'`}`;
        } else {
          advice = `write '${ineffective && replacementFor(ineffective, input.type)}' inside 'content' instead`;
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
