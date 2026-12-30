/**
 * Dependency-free Markdown reading for clinical text: markup is removed, but nothing that carries
 * meaning is (headings, list boundaries, comparison signs, numbers, units).
 */

/** A sentence, list item or table row, with the headings and lead-ins that give it its meaning. */
export type TextUnit = {
  text: string;
  /** From the outermost to the innermost, e.g. ["Contre-indications", "Relatives"]. */
  context: string[];
};

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", le: "≤", ge: "≥", amp: "&", nbsp: " ", quot: '"' };

/** Removes emphasis, code marks and link targets. "2 * 3", "snake_case" and "> 5 mm" are kept. */
export function stripInlineMarkdown(text: string): string {
  return (
    text
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/(`+)(.+?)\1/g, "$2")
      .replace(/(?<!\\)\*\*(?=\S)(.+?)(?<=\S)\*\*/g, (match, inner: string, offset: number, whole: string) =>
        /\d/.test(whole[offset - 1] ?? "") && /^\d/.test(inner) ? match : inner
      )
      // A single mark is emphasis only around whole words, never inside "2*3*4" or "snake_case_id".
      .replace(/(?<![\p{L}\p{N}\\*])\*(?=[^\s*])([^*]*?)(?<=[^\s\\])\*(?![\p{L}\p{N}*])/gu, "$1")
      .replace(/(?<![\p{L}\p{N}\\_])(__?)(?=[^\s_])(.+?)(?<=[^\s\\])\1(?![\p{L}\p{N}_])/gu, "$2")
      .replace(/\\([\\`*_{}[\]()#+\-.!<>|])/g, "$1")
      .replace(/&(lt|gt|le|ge|amp|nbsp|quot);/g, (_, name: string) => ENTITIES[name])
      .replace(/\s+/g, " ")
      .trim()
  );
}

type Line = {
  kind: "blank" | "heading" | "item" | "row" | "text";
  text: string;
  /** Heading level, or indentation of a list item. */
  depth: number;
  /** The line continues the paragraph or list item above it. */
  continues: boolean;
};

const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

/** Classifies each line and removes its leading markup (heading, list, quote and table marks). */
function readLines(markdown: string): Line[] {
  const lines: Line[] = [];
  let inFence = false;
  let inList = false;
  let inQuote = false;
  let open = false; // a paragraph or list item can still be continued

  const push = (kind: Line["kind"], text = "", depth = 0, continues = false) => {
    lines.push({ kind, text, depth, continues });
    open = kind === "item" || kind === "text";
  };

  for (const raw of markdown.replace(/\r\n?/g, "\n").replace(/<!--[\s\S]*?-->/g, "").split("\n")) {
    let line = raw;
    // A leading ">" is a quote mark, except when a wrapped sentence continues with "> 5 mm".
    const quoted: boolean = /^\s{0,3}>/.test(line) && !(open && !inQuote && /^\s*>\s*\d/.test(line));
    if (quoted) line = line.replace(/^\s{0,3}>\s?/, "");
    inQuote = quoted;

    if (/^\s*(?:```|~~~)/.test(line)) {
      inFence = !inFence;
      push("blank");
      continue;
    }
    const last = lines[lines.length - 1];
    if (!line.trim()) {
      push("blank");
      continue;
    }
    if (inFence) {
      push("text", line, 0, open);
      continue;
    }

    const heading = line.match(/^\s*(#{1,6})(?:\s+(.*))?$/);
    if (heading) {
      push("heading", (heading[2] ?? "").replace(/(?:^|\s+)#+\s*$/, ""), heading[1].length);
      inList = false;
      continue;
    }
    if (open && !inList && last.kind === "text" && !last.continues && /^\s{0,3}(?:=+|-{2,})\s*$/.test(line)) {
      Object.assign(last, { kind: "heading", depth: line.includes("=") ? 1 : 2 });
      open = false;
      continue;
    }
    if (last?.kind === "text" && last.text.includes("|") && line.includes("|") && TABLE_RULE.test(line)) {
      Object.assign(last, { kind: "row", continues: false });
      open = false;
      continue;
    }
    if (last?.kind === "row" && line.includes("|")) {
      push("row", line, 0, true);
      continue;
    }
    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      push("blank");
      inList = false;
      continue;
    }

    const item = line.match(/^(\s*)(?:[-*+•]|(\d{1,9})[.)])\s+(\S.*)$/);
    // As in CommonMark, "500. " inside a paragraph is wrapped text, not the start of a list.
    if (item && !(item[2] && item[2] !== "1" && open && !inList)) {
      push("item", item[3], item[1].replace(/\t/g, "    ").length);
      inList = true;
      continue;
    }

    const indented = /^\s{2,}/.test(line);
    if (!open && !indented) inList = false;
    push("text", line.trim(), 0, open || inList);
  }
  return lines;
}

/** Removes the markup of each line and keeps the line breaks. */
export function plainLines(markdown: string): string {
  return readLines(markdown)
    .map((line) => stripInlineMarkdown(line.text))
    .join("\n");
}

const ENDS_SENTENCE = /[.!?…؟۔。！？]["»”)]*$/;

/**
 * Splits prose into sentences. A period followed by a lower-case word or a number ("2 g max. 5
 * jours"), or closing a title or reference mark ("Dr. Martin"), does not end one.
 */
function splitSentences(text: string): string[] {
  return text
    .split(
      /(?<=[.!?…؟۔]["»”)]*)(?<!(?<![\p{L}\p{N}])(?:[Dd]r|[Pp]r|[Pp]rof|Mr|Mrs|Ms|Mme|M|[Cc]f|[Ee]x|[Ff]ig|vs|[Ee]nv|[Nn]o)\.)\s+(?![\p{Ll}\p{N}<>≤≥])|(?<=[。！？])/u
    )
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** Joins two pieces of text that follow each other in the source, keeping them distinct. */
function joinPieces(left: string, right: string): string {
  if (!left) return right;
  return /[.!?…:;,؟۔،؛。！？]["»”)]*$/.test(left) ? `${left} ${right}` : `${left} ; ${right}`;
}

type Block = { kind: "heading" | "item" | "paragraph"; text: string; depth: number };

function tableCells(row: string): string[] {
  return row
    .trim()
    .replace(/^\||(?<!\\)\|$/g, "")
    .split(/(?<!\\)\|/)
    .map(stripInlineMarkdown);
}

function readBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  let header: string[] = [];
  let afterBlank = false;

  for (const line of readLines(markdown)) {
    const last = blocks[blocks.length - 1];
    if (line.kind === "row" && !line.continues) {
      header = tableCells(line.text);
    } else if (line.kind === "row") {
      const cells = tableCells(line.text)
        .map((cell, i) => (cell && header[i] ? `${header[i]} : ${cell}` : cell))
        .filter((cell) => cell.length > 0);
      if (cells.length > 0) blocks.push({ kind: "item", text: cells.join(" ; "), depth: 0 });
    } else if (line.kind === "heading" || line.kind === "item") {
      blocks.push({ kind: line.kind, text: line.text, depth: line.depth });
    } else if (line.kind === "text" && line.continues && last && last.kind !== "heading") {
      last.text = afterBlank ? joinPieces(last.text, line.text) : `${last.text} ${line.text}`;
    } else if (line.kind === "text") {
      blocks.push({ kind: "paragraph", text: line.text, depth: 0 });
    }
    afterBlank = line.kind === "blank";
  }

  // A line entirely in bold, without final punctuation, is used as a heading.
  return blocks.map((block): Block => {
    const isTitle = block.kind === "paragraph" && /^(\*\*|__)(?:(?!\1).)+\1\s*:?$/.test(block.text);
    const text = stripInlineMarkdown(block.text);
    return isTitle && !ENDS_SENTENCE.test(text) ? { kind: "heading", text, depth: 7 } : { ...block, text };
  });
}

/** Reads Markdown as an ordered list of units, each with the context needed to understand it. */
export function readTextUnits(markdown: string): TextUnit[] {
  const blocks = readBlocks(markdown);
  const units: TextUnit[] = [];
  const headings: Block[] = [];
  let leadIn: { text: string; forList: boolean } | undefined;
  let parents: Block[] = [];

  const headingContext = () =>
    headings.filter((h, i) => h.depth > 1 || i === headings.length - 1).map((h) => h.text);

  blocks.forEach((block, index) => {
    const next = blocks[index + 1];
    if (block.kind === "heading") {
      while (headings.length > 0 && headings[headings.length - 1].depth >= block.depth) headings.pop();
      const isLoneBoldLine = block.depth === 7 && (!next || next.kind === "heading");
      if (isLoneBoldLine) units.push({ text: block.text, context: headingContext() });
      else if (block.text) headings.push(block);
      leadIn = undefined;
      parents = [];
      return;
    }

    if (block.kind === "item") {
      while (parents.length > 0 && parents[parents.length - 1].depth >= block.depth) parents.pop();
      if (next?.kind === "item" && next.depth > block.depth + 1) {
        parents.push(block);
        return;
      }
      const outer = leadIn ? [leadIn.text] : [];
      units.push({ text: block.text, context: [...headingContext(), ...outer, ...parents.map((p) => p.text)] });
      return;
    }

    const context = [...headingContext(), ...(leadIn && !leadIn.forList ? [leadIn.text] : [])];
    leadIn = undefined;
    parents = [];
    const sentences = splitSentences(block.text);
    const final = sentences[sentences.length - 1] ?? "";
    const introduces =
      next !== undefined &&
      next.kind !== "heading" &&
      (final.endsWith(":") || (next.kind === "item" && !ENDS_SENTENCE.test(final)));
    if (introduces) {
      leadIn = { text: final, forList: next.kind === "item" };
      sentences.pop();
    }
    units.push(...sentences.map((text) => ({ text, context })));
  });
  return units;
}

/**
 * Writes units back as text. Each change of context is announced ("Contre-indications : …").
 * `indexes` are positions in `units`, in ascending order; a gap is marked with "[…]".
 */
export function renderTextUnits(units: TextUnit[], indexes: number[], contextSeparator = " […] "): string {
  let output = "";
  let previous: number | undefined;
  for (const index of indexes) {
    const { text, context } = units[index];
    const sameContext =
      previous !== undefined && units[previous].context.join("\n") === context.join("\n");
    const prefix = sameContext
      ? ""
      : context
          .map((c) => c.replace(/\s*:$/, ""))
          .map((c) => (ENDS_SENTENCE.test(c) ? `${c} ` : `${c} : `))
          .join("");

    if (previous === undefined) output = prefix + text;
    else if (index !== previous + 1) output += ` […] ${prefix}${text}`;
    else if (!sameContext) output += contextSeparator + prefix + text;
    else output = joinPieces(output, text);
    previous = index;
  }
  return output;
}
