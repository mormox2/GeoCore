import type { SearchDocument } from "../types/search-document.js";
import { foldSearchText, identifierCandidates, tokenizeSearchText } from "./search-tokenizer.js";

const K1 = 1.2;
const B = 0.75;

/**
 * Field weights. `text` holds everything (title, summary, body, entity names, aliases,
 * keywords), so a body-only match counts 1 and the other fields add to it. BM25 caps the
 * gain of repetition at K1 + 1, which keeps one title match above a repeated body match.
 */
const FIELD_WEIGHTS = { title: 4, summary: 1.5, labels: 1.5, text: 1 } as const;
type Field = keyof typeof FIELD_WEIGHTS;
const FIELDS = Object.keys(FIELD_WEIGHTS) as Field[];

/** Added when a query chunk is exactly an id or slug; larger than any text score. */
const OWN_ID_SCORE = 1000;
const LINKED_ID_SCORE = 100;

const PREFIX_WEIGHT = 0.5;
const INFIX_WEIGHT = 0.25;

/** Above this share of the corpus, a word does not tell documents apart. */
const COMMON_TERM_RATIO = 0.5;
const MIN_CORPUS_FOR_COMMON_TERMS = 5;

type FieldStats = { length: number; frequencies: Map<string, number> };
type DocumentStats = Record<Field, FieldStats>;

function analyzeField(text: string): FieldStats {
  const tokens = tokenizeSearchText(text);
  const frequencies = new Map<string, number>();
  for (const token of tokens) frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
  return { length: tokens.length, frequencies };
}

// Tokenising a corpus costs far more than scoring it. The text is stored with the result,
// so an object that is edited in place is analysed again.
const statsCache = new WeakMap<object, { source: Record<Field, string>; stats: DocumentStats }>();

function analyzeDocument(doc: SearchDocument, cacheKey: object): DocumentStats {
  const source: Record<Field, string> = {
    title: doc.title,
    summary: doc.summary ?? "",
    labels: [...doc.keywords, ...doc.aliases, ...doc.taxonomy].join("\n"),
    text: doc.text,
  };
  const cached = statsCache.get(cacheKey);
  if (cached && FIELDS.every((field) => cached.source[field] === source[field])) return cached.stats;

  const stats = Object.fromEntries(FIELDS.map((field) => [field, analyzeField(source[field])])) as DocumentStats;
  statsCache.set(cacheKey, { source, stats });
  return stats;
}

/**
 * Terms of the corpus that satisfy a query term, with a weight. Besides the exact term,
 * words that start with it count ("implant" finds "implantation"). Shorter prefixes and
 * matches inside a word are only used when nothing else matches, and never for terms with
 * digits: "D330" and "D3300" are different codes.
 */
function expandTerm(term: string, vocabulary: Set<string>): Map<string, number> {
  const matches = new Map<string, number>();
  if (vocabulary.has(term)) matches.set(term, 1);
  if (/\p{N}/u.test(term)) return matches;

  const add = (weight: number, test: (candidate: string) => boolean): void => {
    for (const candidate of vocabulary) {
      if (!matches.has(candidate) && test(candidate)) matches.set(candidate, weight);
    }
  };
  if (term.length >= 4 || (term.length === 3 && matches.size === 0)) {
    add(PREFIX_WEIGHT, (candidate) => candidate.startsWith(term));
  }
  if (term.length >= 5 && matches.size === 0) {
    add(INFIX_WEIGHT, (candidate) => candidate.includes(term));
  }
  return matches;
}

function identifierScore(doc: SearchDocument, candidates: Set<string>): number {
  if (candidates.size === 0) return 0;
  const has = (id: string | undefined): boolean => id !== undefined && candidates.has(foldSearchText(id));
  if (has(doc.sourceId) || has(doc.id) || has(doc.slug)) return OWN_ID_SCORE;
  const linked = [...doc.entities, ...doc.collections, ...doc.citations, ...doc.media];
  return linked.some(has) ? LINKED_ID_SCORE : 0;
}

/**
 * Returns the documents that match the query, best first, using BM25 over weighted fields.
 * Equal scores keep the order of the input.
 */
export function rankSearchDocuments(
  entries: { doc: SearchDocument; cacheKey: object }[],
  query: string
): SearchDocument[] {
  const terms = [...new Set(tokenizeSearchText(query))];
  const candidates = new Set(identifierCandidates(query));
  if (terms.length === 0 && candidates.size === 0) return [];

  const corpus = entries.map(({ doc, cacheKey }) => ({ doc, stats: analyzeDocument(doc, cacheKey) }));
  const vocabulary = new Set<string>();
  for (const { stats } of corpus) {
    for (const term of stats.text.frequencies.keys()) vocabulary.add(term);
    for (const term of stats.labels.frequencies.keys()) vocabulary.add(term);
  }
  const averageLength = Object.fromEntries(
    FIELDS.map((field) => [field, corpus.reduce((sum, { stats }) => sum + stats[field].length, 0) / (corpus.length || 1)])
  ) as Record<Field, number>;

  const scores = corpus.map(({ doc }) => identifierScore(doc, candidates));
  const distinctive = scores.map((score) => score > 0);
  let hasDistinctiveTerm = distinctive.some(Boolean);

  for (const term of terms) {
    const expansions = [...expandTerm(term, vocabulary)];
    const termScores = corpus.map(({ stats }) => {
      let score = 0;
      for (const field of FIELDS) {
        const { length, frequencies } = stats[field];
        let frequency = 0;
        for (const [candidate, weight] of expansions) frequency += weight * (frequencies.get(candidate) ?? 0);
        if (frequency === 0) continue;
        const norm = K1 * (1 - B + (B * length) / averageLength[field]);
        score += (FIELD_WEIGHTS[field] * frequency * (K1 + 1)) / (frequency + norm);
      }
      return score;
    });

    const documentFrequency = termScores.filter((score) => score > 0).length;
    if (documentFrequency === 0) continue;
    const idf = Math.log(1 + (corpus.length - documentFrequency + 0.5) / (documentFrequency + 0.5));
    const isCommon =
      corpus.length >= MIN_CORPUS_FOR_COMMON_TERMS && documentFrequency > corpus.length * COMMON_TERM_RATIO;
    if (!isCommon) hasDistinctiveTerm = true;

    termScores.forEach((score, i) => {
      if (score === 0) return;
      scores[i] += idf * score;
      if (!isCommon) distinctive[i] = true;
    });
  }

  // When the query has a word that tells documents apart, sharing only a word that most
  // of the corpus contains is not a match.
  return corpus
    .map(({ doc }, i) => ({ doc, score: scores[i], relevant: distinctive[i] || !hasDistinctiveTerm }))
    .filter(({ score, relevant }) => score > 0 && relevant)
    .sort((a, b) => b.score - a.score)
    .map(({ doc }) => doc);
}
