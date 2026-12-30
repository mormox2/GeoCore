import type { AiContextPackage } from "@mormo_mossaab/geocore";
import { plainLines, readTextUnits, renderTextUnits } from "./markdown-text.js";
import { normalizeText, significantTerms, significantWords } from "./text-tokens.js";

export type ExtractiveAnswerOptions = {
  /** Maximum answer length in characters (default 600). Whole sentences are never cut. */
  maxLength?: number;
};

export type ExtractiveAnswer = {
  /**
   * Sentences copied verbatim from the certified knowledge object, in document order, preceded by
   * their heading and separated by " […] " where text was left out. Empty when the object does not
   * cover the question.
   */
  answer: string;
  /** Number of distinct query terms found in the knowledge object (0 means unrelated). */
  matchedQueryTerms: number;
  /** Query words the knowledge object never mentions; any of them makes `answer` empty. */
  unmatchedQueryTerms: string[];
};

/**
 * Converts Markdown to plain prose. Headings are kept in front of the text they introduce
 * ("Contre-indications : …"), list items stay separate, and emphasis and link targets are removed.
 */
export function markdownToPlainText(markdown: string): string {
  const units = readTextUnits(markdown);
  return renderTextUnits(units, [...units.keys()], "\n");
}

type Entity = AiContextPackage["entities"][number];

const entityNames = (entity: Entity) => [entity.canonicalName, ...(entity.aliases ?? [])];

function isNamedIn(entity: Entity, queryTerms: Set<string>): boolean {
  return entityNames(entity).some((name) => {
    const terms = significantTerms(name);
    return terms.length > 0 && terms.every((t) => queryTerms.has(t));
  });
}

/** "Combien…" and "how many…" can only be answered by a sentence that states a number. */
function asksForNumber(query: string): boolean {
  return /(?<!\p{L})(?:combien|how (?:much|many|long|often))(?!\p{L})/u.test(normalizeText(query));
}

/**
 * Builds an answer by selecting sentences of the certified knowledge object that best match
 * the query. Nothing is generated: every sentence comes from the object body (or its summary
 * when the body is empty), so the answer can always be verified with verifyAnswerGrounding.
 *
 * The question must be covered: when one of its content terms ("aspirine", "prix", "16") is absent
 * from the object, the object cannot answer it and `answer` is empty.
 */
export function buildExtractiveAnswer(
  query: string,
  context: AiContextPackage,
  options: ExtractiveAnswerOptions = {}
): ExtractiveAnswer {
  const maxLength = options.maxLength ?? 600;
  const queryWords = new Map(significantWords(query).map((w) => [w.term, w.word]));
  const queryTerms = new Set(queryWords.keys());
  const { object, entities } = context;
  // The definition of an entity counts only when the question names that entity.
  const namedEntities = entities.filter((entity) => isNamedIn(entity, queryTerms));
  const known = new Set(
    significantTerms(
      [
        object.title,
        object.summary,
        plainLines(object.body),
        ...entities.flatMap(entityNames),
        ...namedEntities.map((e) => e.definition),
      ].join("\n")
    )
  );
  const unmatchedQueryTerms = [...queryWords].filter(([term]) => !known.has(term)).map(([, word]) => word);
  const matchedQueryTerms = queryTerms.size - unmatchedQueryTerms.length;
  if (matchedQueryTerms === 0 || unmatchedQueryTerms.length > 0) {
    return { answer: "", matchedQueryTerms, unmatchedQueryTerms };
  }

  const bodyUnits = readTextUnits(object.body);
  const units = bodyUnits.length > 0 ? bodyUnits : readTextUnits(object.summary);
  // An entity asked about by an alias ("gingivitis") is found in the text by its main name.
  const wanted = new Set([...queryTerms, ...namedEntities.flatMap((e) => significantTerms(e.canonicalName))]);
  const needsNumber = asksForNumber(query);

  const matches = units.map(({ text, context: around }) =>
    needsNumber && !/\p{N}/u.test(text)
      ? []
      : [...new Set(significantTerms([...around, text].join("\n")))].filter((t) => wanted.has(t))
  );
  // A term found in few sentences says more about the question than one found everywhere.
  const frequency = new Map<string, number>();
  for (const term of matches.flat()) frequency.set(term, (frequency.get(term) ?? 0) + 1);
  const ranked = matches
    .map((terms, index) => ({ index, score: terms.reduce((sum, t) => sum + 1 / (frequency.get(t) ?? 1), 0) }))
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index);

  let selected: number[] = [];
  let answer = "";
  for (const { index } of ranked) {
    const candidate = [...selected, index].sort((a, b) => a - b);
    const text = renderTextUnits(units, candidate);
    if (selected.length > 0 && text.length > maxLength) continue;
    selected = candidate;
    answer = text;
  }

  return { answer, matchedQueryTerms, unmatchedQueryTerms };
}
