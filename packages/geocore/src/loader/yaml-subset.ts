import type { LoaderDiagnostic } from "../types/loader-diagnostic.js";
import { asStringArray, createLoaderDiagnostic } from "./loader-utils.js";
import {
  GC_LOADER_FRONTMATTER_AMBIGUOUS,
  GC_LOADER_FRONTMATTER_MALFORMED,
  GC_LOADER_FRONTMATTER_UNSUPPORTED,
} from "../validation/validation-codes.js";

/**
 * Reader for the part of YAML that GeoCore frontmatter uses: quoted and plain scalars,
 * block lists, one-line lists, nested maps and comments. Every scalar stays a string, so
 * dates and versions are not reinterpreted. Anything else is reported, never guessed.
 */

/** List fields that also accept a comma-separated value on one line. */
const COMMA_SEPARATED_FIELDS = new Set([
  "entities",
  "collections",
  "citations",
  "topics",
  "domains",
  "audiences",
  "tags",
  "keywords",
]);

const QUOTE_HINT = "Put the whole value between double quotes.";
const ESCAPES: Record<string, string> = { '"': '"', "\\": "\\", "/": "/", n: "\n", t: "\t", r: "\r", "0": "\0" };

type Line = { number: number; indent: number; text: string };

class FrontmatterError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly recommendation?: string
  ) {
    super(message);
  }
}
const malformed = (message: string, recommendation?: string) =>
  new FrontmatterError(GC_LOADER_FRONTMATTER_MALFORMED, message, recommendation);
const unsupported = (message: string, recommendation?: string) =>
  new FrontmatterError(GC_LOADER_FRONTMATTER_UNSUPPORTED, message, recommendation);

const isListItem = (text: string): boolean => /^-(\s|$)/.test(text);
const isBlankOrComment = (text: string): boolean => /^\s*(#(\s.*)?)?$/.test(text);

/** Reads the quoted scalar that starts at `start` and returns the index after it. */
function readQuoted(text: string, start: number): { value: string; end: number } {
  const quote = text[start];
  let value = "";
  for (let i = start + 1; i < text.length; i++) {
    const char = text[i];
    if (char === quote) {
      if (quote === "'" && text[i + 1] === "'") {
        value += "'";
        i++;
        continue;
      }
      return { value, end: i + 1 };
    }
    if (char !== "\\" || quote === "'") {
      value += char;
      continue;
    }
    const escape = text[++i] ?? "";
    const unicode = /^(?:u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2}))/.exec(text.slice(i));
    if (unicode) {
      value += String.fromCharCode(parseInt(unicode[1] ?? unicode[2], 16));
      i += unicode[0].length - 1;
    } else if (escape in ESCAPES) {
      value += ESCAPES[escape];
    } else {
      throw malformed(`unknown escape sequence "\\${escape}".`, 'Write a backslash as "\\\\", or use single quotes.');
    }
  }
  throw malformed(`missing closing ${quote === '"' ? "double" : "single"} quote.`, "Close the quote on the same line.");
}

/** Splits "key: value"; `strict` requires the space after the colon, as in list items. */
function splitKey(text: string, strict: boolean): { key: string; rest: string } | undefined {
  if (text[0] === '"' || text[0] === "'") {
    const { value, end } = readQuoted(text, 0);
    const match = /^\s*:(?:\s+(.*))?$/.exec(text.slice(end));
    return match ? { key: value, rest: match[1] ?? "" } : undefined;
  }
  const compact = strict ? null : /^([\p{L}\p{N}_-]+)\s*:(?!\/\/)(.*)$/u.exec(text);
  const match = compact ?? /^(.*?):(?:\s+(.*))?$/.exec(text);
  return match ? { key: match[1].trim(), rest: (match[2] ?? "").trim() } : undefined;
}

export function parseYamlSubset(
  source: string[],
  firstLineNumber: number
): { data: Record<string, unknown>; diagnostics: LoaderDiagnostic[]; isEmpty: boolean } {
  const diagnostics: LoaderDiagnostic[] = [];
  const report = (line: number, field: string | undefined, error: FrontmatterError, severity: "error" | "warning" = "error"): void => {
    diagnostics.push(
      createLoaderDiagnostic({
        severity,
        code: error.code,
        message: `Line ${line}: ${error.message}`,
        field,
        recommendation: error.recommendation,
      })
    );
  };

  const lines: Line[] = [];
  source.forEach((raw, i) => {
    if (/^\s*(#|$)/.test(raw)) return;
    const indentation = /^\s*/.exec(raw)![0];
    const number = firstLineNumber + i;
    if (indentation.includes("\t")) {
      report(number, undefined, malformed("indented with a tab.", "Indent with spaces."));
      return;
    }
    lines.push({ number, indent: indentation.length, text: raw.trim() });
  });

  let position = 0;

  const skipDeeperThan = (indent: number): boolean => {
    const start = position;
    while (position < lines.length && lines[position].indent > indent) position++;
    return position > start;
  };

  /** Cleans an unquoted value: removes a comment, flags what a YAML reader would see differently. */
  function readPlain(text: string, line: number, field: string): string {
    const value = ` ${text}`.replace(/\s#(\s.*)?$/, "").trim();
    if (/^[{[]/.test(value)) {
      throw unsupported(`"${value}" is an inline map or a nested list, which is not supported.`, `Use an indented block, or, for a text, quotes.`);
    }
    if (/^[|>][+-]?\d?[+-]?$/.test(value)) {
      throw unsupported(`multi-line text ("${value}") is not supported.`, "Write the text on one line, or move it to the Markdown body.");
    }
    if (/^(&\S+(\s.*)?|\*\S+|!\S*(\s.*)?)$/.test(value)) {
      throw unsupported(`"${value}" is a YAML anchor, alias or tag, which is not supported.`, QUOTE_HINT);
    }
    if (isListItem(value)) {
      throw malformed("a list cannot start on the same line as its key.", "Put each item on its own line.");
    }
    if (/(^|\s)#\S/.test(value)) {
      report(line, field, new FrontmatterError(GC_LOADER_FRONTMATTER_AMBIGUOUS, `"#" was kept as part of the text "${value}".`, "Quote the value, or write a space after '#' if it starts a comment."), "warning");
    } else if (/^(null|~)$/i.test(value)) {
      report(line, field, new FrontmatterError(GC_LOADER_FRONTMATTER_AMBIGUOUS, `"${value}" was read as text, not as an empty value.`, "Remove the line if the field has no value."), "warning");
    }
    return value;
  }

  /** Reads items separated by commas, up to `]` when `inBrackets`, else to the end of the line. */
  function readItems(text: string, start: number, inBrackets: boolean, line: number, field: string): { items: string[]; end: number } {
    const items: string[] = [];
    let i = start;
    for (;;) {
      while (/\s/.test(text[i] ?? "")) i++;
      if (inBrackets && text[i] === "]") return { items, end: i + 1 };
      if (text[i] === '"' || text[i] === "'") {
        const quoted = readQuoted(text, i);
        items.push(quoted.value);
        i = quoted.end;
        while (/\s/.test(text[i] ?? "")) i++;
      } else {
        const plain = (inBrackets ? /[^,\]]*/y : /(?:(?!\s#(?:\s|$))[^,])*/y);
        plain.lastIndex = i;
        const raw = plain.exec(text)![0];
        const value = readPlain(raw, line, field);
        if (inBrackets && splitKey(value, true)) throw unsupported(`"${value}" is a map inside a list.`, "Quote the item if it is a text.");
        if (value !== "") items.push(value);
        else if (inBrackets && i < text.length) throw malformed("empty item in a list.");
        i += raw.length;
      }
      if (text[i] === ",") {
        i++;
        continue;
      }
      if (inBrackets && text[i] === "]") return { items, end: i + 1 };
      if (inBrackets && i >= text.length) throw malformed('missing closing "]".', "Write the whole list on one line, or use one '- item' line per item.");
      if (isBlankOrComment(text.slice(i))) return { items, end: text.length };
      throw malformed(`unexpected text after a quoted item: ${text.slice(i)}`, "Separate the items with commas.");
    }
  }

  function readValue(text: string, key: string, line: number, field: string): unknown {
    const isCommaList = COMMA_SEPARATED_FIELDS.has(key);
    if (text[0] === "[") {
      const { items, end } = readItems(text, 1, true, line, field);
      if (!isBlankOrComment(text.slice(end))) throw malformed(`unexpected text after "]": ${text.slice(end).trim()}`, QUOTE_HINT);
      return items;
    }
    if (text[0] === '"' || text[0] === "'") {
      const { value, end } = readQuoted(text, 0);
      if (isBlankOrComment(text.slice(end))) return isCommaList ? asStringArray(value) : value;
      if (!isCommaList) {
        throw malformed(`unexpected text after a quoted value: ${text.slice(end).trim()}`, "Quote the whole value, and write inner quotes as \\\".");
      }
    }
    return isCommaList ? readItems(text, 0, false, line, field).items : readPlain(text, line, field);
  }

  function readBlock(indent: number, key: string, path: string): unknown {
    return isListItem(lines[position].text) ? readList(indent, key, path) : readMap(indent, path);
  }

  function readList(indent: number, key: string, path: string): unknown[] {
    const items: unknown[] = [];
    while (position < lines.length && lines[position].indent === indent && isListItem(lines[position].text)) {
      const line = lines[position];
      const content = line.text.slice(1).trimStart();
      try {
        if (isBlankOrComment(content) || isListItem(content)) {
          throw unsupported("empty items and lists inside lists are not supported.");
        }
        const isMap = splitKey(content.replace(/\s#(\s.*)?$/, ""), true) !== undefined;
        if (!isMap) {
          position++;
          items.push(content[0] === "[" ? readPlain(content, line.number, path) : readValue(content, "", line.number, path));
          if (skipDeeperThan(indent)) throw malformed("the next line is indented under a list item.", "Write each item on one line.");
          continue;
        }
        if (COMMA_SEPARATED_FIELDS.has(key)) {
          throw unsupported(`"${content}" is read as a map, but '${key}' takes a list of texts.`, "Quote the item.");
        }
        const mapIndent = indent + (line.text.length - content.length);
        lines[position] = { ...line, indent: mapIndent, text: content };
        items.push(readMap(mapIndent, path));
      } catch (error) {
        if (!(error instanceof FrontmatterError)) throw error;
        report(line.number, path, error);
        if (lines[position] === line) position++;
        skipDeeperThan(indent);
      }
    }
    return items;
  }

  function readMap(indent: number, path: string): Record<string, unknown> {
    const map: Record<string, unknown> = {};
    while (position < lines.length && lines[position].indent === indent) {
      const line = lines[position++];
      let field: string | undefined = path || undefined;
      try {
        if (isListItem(line.text)) throw malformed("list item without a field name above it.");
        if (/^(\?\s|<<\s*:|[{[&*!|>])/.test(line.text)) throw unsupported(`"${line.text}" is not a simple "field: value" line.`);
        const entry = splitKey(line.text, false);
        if (!entry) throw malformed(`missing colon separator in "${line.text}".`);
        const { key, rest } = entry;
        if (!key || key === "__proto__") throw malformed(`invalid field name in "${line.text}".`);
        field = path ? `${path}.${key}` : key;

        const next = lines[position];
        const hasBlock = next !== undefined && (next.indent > indent || (next.indent === indent && isListItem(next.text)));
        let value: unknown;
        if (!isBlankOrComment(rest)) value = readValue(rest, key, line.number, field);
        else if (hasBlock) value = readBlock(next.indent, key, field);
        else value = COMMA_SEPARATED_FIELDS.has(key) ? [] : "";

        if (Object.hasOwn(map, key)) throw malformed(`'${field}' is defined twice.`, "Keep one of the two lines.");
        map[key] = value;
        if (skipDeeperThan(indent)) {
          throw malformed(`unexpected indentation below '${field}'.`, "Write the value on one line and align the field names.");
        }
      } catch (error) {
        if (!(error instanceof FrontmatterError)) throw error;
        report(line.number, field, error);
        skipDeeperThan(indent);
      }
    }
    return map;
  }

  const isEmpty = lines.length === 0 && diagnostics.length === 0;
  const data = lines.length === 0 ? {} : readMap(lines[0].indent, "");
  if (position < lines.length) {
    report(lines[position].number, undefined, malformed(`"${lines[position].text}" is not aligned with the lines above.`, "Align the field names, and the items of a list."));
  }
  return { data, diagnostics, isEmpty };
}
