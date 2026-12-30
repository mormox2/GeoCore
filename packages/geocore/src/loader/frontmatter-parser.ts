import type { LoaderDiagnostic } from "../types/loader-diagnostic.js";
import { createLoaderDiagnostic } from "./loader-utils.js";
import { parseYamlSubset } from "./yaml-subset.js";
import {
  GC_LOADER_FRONTMATTER_MISSING,
  GC_LOADER_FRONTMATTER_EMPTY,
  GC_LOADER_FRONTMATTER_MALFORMED,
  GC_LOADER_MARKDOWN_BODY_MISSING,
} from "../validation/validation-codes.js";

/**
 * Parses the frontmatter at the beginning of a markdown string: `field: value` lines,
 * quoted values, block and one-line lists, nested maps and comments. Values are strings,
 * or lists and maps of strings. Other YAML constructs give an error diagnostic.
 */
export function parseSimpleFrontmatter(markdown: string): {
  data: Record<string, unknown>;
  body: string;
  diagnostics: LoaderDiagnostic[];
} {
  const diagnostics: LoaderDiagnostic[] = [];
  if (!markdown || typeof markdown !== "string") {
    diagnostics.push(
      createLoaderDiagnostic({
        severity: "error",
        code: GC_LOADER_FRONTMATTER_MISSING,
        message: "Markdown content is empty or not a string.",
      })
    );
    return { data: {}, body: "", diagnostics };
  }

  const trimmed = markdown.trimStart();
  if (!trimmed.startsWith("---")) {
    diagnostics.push(
      createLoaderDiagnostic({
        severity: "error",
        code: GC_LOADER_FRONTMATTER_MISSING,
        message: "Frontmatter block is missing (must start with '---').",
      })
    );
    return { data: {}, body: markdown, diagnostics };
  }

  const lines = trimmed.split(/\r?\n/);
  let closingIndex = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === "---") {
      closingIndex = i;
      break;
    }
  }

  if (closingIndex === -1) {
    diagnostics.push(
      createLoaderDiagnostic({
        severity: "error",
        code: GC_LOADER_FRONTMATTER_MALFORMED,
        message: "Frontmatter block is not closed (missing closing '---').",
      })
    );
    return { data: {}, body: markdown, diagnostics };
  }

  const frontmatterLines = lines.slice(1, closingIndex);
  const bodyLines = lines.slice(closingIndex + 1);

  // Line numbers in diagnostics are those of the file, whose blank first lines were trimmed.
  const openingLine = markdown.slice(0, markdown.length - trimmed.length).split("\n").length;
  const { data, diagnostics: yamlDiagnostics, isEmpty } = parseYamlSubset(frontmatterLines, openingLine + 1);
  diagnostics.push(...yamlDiagnostics);

  if (isEmpty) {
    diagnostics.push(
      createLoaderDiagnostic({
        severity: "warning",
        code: GC_LOADER_FRONTMATTER_EMPTY,
        message: "Frontmatter is empty.",
      })
    );
  }

  let body = bodyLines.join("\n");
  if (body.startsWith("\n")) {
    body = body.slice(1);
  } else if (body.startsWith("\r\n")) {
    body = body.slice(2);
  }

  if (body.trim() === "") {
    diagnostics.push(
      createLoaderDiagnostic({
        severity: "warning",
        code: GC_LOADER_MARKDOWN_BODY_MISSING,
        message: "Markdown body content is missing or empty.",
      })
    );
  }

  return { data, body, diagnostics };
}
