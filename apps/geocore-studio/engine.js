// ─── GeoCore Studio Engine (pure, DOM-free) ──────────────────────────────────
//
// The Studio is a static page with no backend, so it runs browser ports of the
// GeoCore algorithms on its embedded datasets instead of displaying fixed numbers:
//   - contentTokens / significantTerms ⇔ @mormo_mossaab/geocore-ai (text-tokens)
//   - verifyGrounding                  ⇔ verifyAnswerGrounding (markdown-text, quantities,
//                                        citation-grounding)
//   - coversQuestion in hybridSearch   ⇔ the coverage rule of buildExtractiveAnswer
//   - embedText                        ⇔ DeterministicEmbeddingProvider (geocore-vector)
//   - hybridSearch                     ⇔ searchHybrid RRF fusion (geocore-vector)
// tests/studio.test.ts checks these ports against the packages to prevent drift.

// Function words carry no factual content and must not count as evidence overlap.
const STOPWORDS = new Set([
  // fr
  "alors", "aussi", "autre", "autres", "avec", "avoir", "ailleurs", "cela", "celle", "celles", "celui",
  "cette", "ceux", "chaque", "comme", "dans", "depuis", "donc", "elle", "elles", "encore", "entre",
  "etre", "etait", "leur", "leurs", "lorsqu", "lorsque", "mais", "meme", "moins", "nous", "notre",
  "parce", "pendant", "peut", "plus", "pour", "pourquoi", "quand", "quel", "quelle", "quels",
  "quelles", "selon", "sans", "sera", "sont", "sous", "tous", "tout", "toute", "toutes", "tres",
  "votre", "vous", "puisqu", "puisque", "comment", "combien", "faut",
  // en
  "about", "also", "been", "being", "does", "from", "have", "into", "more", "most", "only",
  "other", "over", "some", "such", "than", "that", "their", "them", "then", "there", "these",
  "they", "this", "those", "very", "were", "what", "when", "where", "which", "while", "with",
  "would", "your",
]);

// Words that only carry the grammar or the framing of a sentence ("est-ce que", "can you
// explain", "par ailleurs"). They are closed classes: a word missing from this list is treated as
// meaningful, which can only make the engine more cautious.
const FUNCTION_WORDS = new Set([
  ...STOPWORDS,
  // fr: determiners, pronouns, prepositions, conjunctions, adverbs of degree
  "le", "la", "les", "un", "une", "des", "du", "de", "au", "aux", "ce", "cet", "ces", "ca", "ceci", "cest",
  "mon", "ma", "mes", "ton", "ta", "tes", "son", "sa", "ses", "nos", "vos", "je", "tu", "il", "ils", "on",
  "me", "te", "se", "lui", "moi", "toi", "soi", "eux", "en", "et", "ou", "ni", "or", "car", "si", "que", "qui",
  "quoi", "qu", "dont", "ne", "pas", "par", "sur", "chez", "vers", "avant", "apres", "tres", "trop", "bien",
  "deja", "afin", "ainsi", "alors", "ailleurs", "effet", "enfin", "ensuite", "puis", "outre", "cependant",
  "toutefois", "neanmoins", "etc", "aujourd", "hui",
  // fr: auxiliaries, modals and question framing
  "est", "es", "suis", "sommes", "etes", "ete", "soit", "ai", "as", "avons", "avez", "ont", "avait", "fait",
  "faire", "fais", "faites", "font", "peux", "peuvent", "pouvez", "pouvoir", "pourrait", "dois", "doit",
  "doivent", "devrait", "faudrait", "veux", "veut", "voudrais", "aimerais", "savoir", "sait", "dire", "dis",
  "dites", "definir", "definition", "definissez", "explique", "expliquer", "expliquez", "signifie",
  "signification", "parle", "parler", "parlez", "question", "bonjour", "merci", "svp", "stp", "plait",
  // en
  "the", "an", "and", "or", "but", "if", "of", "to", "in", "on", "at", "by", "for", "as", "so", "is", "are",
  "was", "be", "am", "do", "did", "don", "doesn", "didn", "isn", "aren", "wasn", "has", "had", "can", "could",
  "should", "will", "may", "might", "must", "not", "you", "he", "she", "it", "its", "we", "my", "his", "her",
  "our", "me", "us", "any", "all", "who", "whom", "why", "how", "much", "many", "after", "before", "during",
  "between", "again", "however", "therefore", "thus", "hence", "moreover", "furthermore", "please", "tell",
  "explain", "define", "mean", "means", "meaning", "know", "hello", "thanks",
  // ar (normalised spelling)
  "في", "من", "ما", "ماذا", "لا", "او", "ان", "هل", "هو", "هي", "على", "الى", "عن", "مع", "هذا", "هذه", "ذلك",
  "التي", "الذي", "كيف", "ثم", "قد", "كان", "كما", "لكن", "بعد", "قبل",
]);

/**
 * Lower-cases, strips Latin and Arabic diacritics, spells out ligatures and converts Arabic digits,
 * so that "détartrage" and "detartrage", "œuf" and "oeuf" or "٥" and "5" compare equal.
 */
export function normalizeText(text) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, "")
    .normalize("NFC")
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/ß/g, "ss")
    .replace(/μ/g, "µ")
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function stem(token) {
  const singular = token.replace(/(es|s|x)$/, "").replace(/e$/, "");
  // French infinitives: "abîmer" compares equal to "abîme".
  return /.{4}er$/.test(singular) ? singular.slice(0, -2) : singular;
}

function words(text) {
  return normalizeText(text)
    .replace(/(?<!\p{L})(?:[cdjlmnst]|qu|jusqu|lorsqu|puisqu|quoiqu)['’ʼ]/gu, " ")
    // "contre-indication" is one word: read as two, it would match "indication".
    .replace(/(?<!\p{L})(contre|anti|non|pre|post)[-\u2010\u2011](?=\p{L})|(?<!\p{L})(contre) (?=indi)/gu, "$1$2")
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((t) => t.length > 0);
}

const isLatinWord = (token) => /^[\p{Script=Latin}\p{N}]+$/u.test(token);

/**
 * Returns stemmed content words, in any script: stopwords are removed, and so are Latin words
 * shorter than 4 letters (other scripts write whole words with fewer characters).
 */
export function contentTokens(text) {
  return words(text)
    .filter((t) => (isLatinWord(t) ? t.length >= 4 && !STOPWORDS.has(t) : t.length >= 2 && !FUNCTION_WORDS.has(t)))
    .map(stem);
}

/**
 * Returns every word that carries meaning, short ones and numbers included ("mal", "os", "16"),
 * and leaves out grammar, connectives and question framing. Stems match those of contentTokens.
 */
export function significantTerms(text) {
  return significantWords(text).map((w) => w.term);
}

/** Same as significantTerms, with the word each term comes from. */
export function significantWords(text) {
  return words(text)
    .filter((t) => (t.length >= 2 || /\p{N}/u.test(t)) && !FUNCTION_WORDS.has(t))
    .map((t) => ({ word: t, term: t.length >= 4 ? stem(t) : t }));
}

const ENTITIES = { lt: "<", gt: ">", le: "≤", ge: "≥", amp: "&", nbsp: " ", quot: '"' };

/** Removes emphasis, code marks and link targets. "2 * 3", "snake_case" and "> 5 mm" are kept. */
function stripInlineMarkdown(text) {
  return (text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/(`+)(.+?)\1/g, "$2")
    .replace(/(?<!\\)\*\*(?=\S)(.+?)(?<=\S)\*\*/g, (match, inner, offset, whole) => /\d/.test(whole[offset - 1] ?? "") && /^\d/.test(inner) ? match : inner)
    // A single mark is emphasis only around whole words, never inside "2*3*4" or "snake_case_id".
    .replace(/(?<![\p{L}\p{N}\\*])\*(?=[^\s*])([^*]*?)(?<=[^\s\\])\*(?![\p{L}\p{N}*])/gu, "$1")
    .replace(/(?<![\p{L}\p{N}\\_])(__?)(?=[^\s_])(.+?)(?<=[^\s\\])\1(?![\p{L}\p{N}_])/gu, "$2")
    .replace(/\\([\\`*_{}[\]()#+\-.!<>|])/g, "$1")
    .replace(/&(lt|gt|le|ge|amp|nbsp|quot);/g, (_, name) => ENTITIES[name])
    .replace(/\s+/g, " ")
    .trim());
}

const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

/** Classifies each line and removes its leading markup (heading, list, quote and table marks). */
function readLines(markdown) {
  const lines = [];
  let inFence = false;
  let inList = false;
  let inQuote = false;
  let open = false; // a paragraph or list item can still be continued
  const push = (kind, text = "", depth = 0, continues = false) => {
    lines.push({ kind, text, depth, continues });
    open = kind === "item" || kind === "text";
  };
  for (const raw of markdown.replace(/\r\n?/g, "\n").replace(/<!--[\s\S]*?-->/g, "").split("\n")) {
    let line = raw;
    // A leading ">" is a quote mark, except when a wrapped sentence continues with "> 5 mm".
    const quoted = /^\s{0,3}>/.test(line) && !(open && !inQuote && /^\s*>\s*\d/.test(line));
    if (quoted)
      line = line.replace(/^\s{0,3}>\s?/, "");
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
    if (!open && !indented)
      inList = false;
    push("text", line.trim(), 0, open || inList);
  }
  return lines;
}

/** Removes the markup of each line and keeps the line breaks. */
function plainLines(markdown) {
  return readLines(markdown)
    .map((line) => stripInlineMarkdown(line.text))
    .join("\n");
}

/**
 * Numbers with their unit and comparison sign. A wrong dose, threshold or duration reuses all the
 * words of the right one, so quantities are compared on their own.
 */
const UNIT_ALIASES = {
  "%": ["%", "pourcent", "percent"],
  ug: ["µg", "ug", "mcg"],
  ui: ["ui", "iu"],
  l: ["l", "litre", "litres", "liter", "liters"],
  time: ["fois", "times"],
  tablet: ["comprime", "comprimes", "cp", "tablet", "tablets"],
  drop: ["goutte", "gouttes", "drop", "drops"],
  second: ["s", "sec", "seconde", "secondes", "second", "seconds"],
  minute: ["min", "minute", "minutes"],
  hour: ["h", "heure", "heures", "hour", "hours"],
  day: ["j", "jour", "jours", "d", "day", "days"],
  week: ["sem", "semaine", "semaines", "week", "weeks"],
  month: ["mois", "month", "months"],
  year: ["an", "ans", "annee", "annees", "year", "years"],
  "°c": ["°c"],
  "€": ["€", "eur", "euro", "euros"],
  dt: ["dt", "tnd", "dinar", "dinars"],
  "$": ["$", "usd", "dollar", "dollars"],
};
for (const unit of [
  "kg", "g", "mg", "ng", "ml", "cl", "dl", "km", "m", "cm", "mm", "µm", "nm", "mmol", "mol", "mmhg", "kpa",
  "bar", "ppm", "hz", "khz", "mhz", "w", "kw", "v", "ma", "n", "ncm", "°",
]) {
  UNIT_ALIASES[unit] = [unit];
}

const UNITS = new Map(Object.entries(UNIT_ALIASES).flatMap(([id, names]) => names.map((name) => [name, id])));
const UNIT = [...UNITS.keys()]
  .sort((a, b) => b.length - a.length)
  .map((name) => name.replace(/[$]/g, "\\$&"))
  .join("|");
const END = "(?![\\p{L}\\p{N}])";
const NUMBER = "\\d{1,3}(?:[ \\u00a0\\u202f]\\d{3})+(?!\\d)|\\d+(?:[.,]\\d+)*";
const QUANTITY = new RegExp(`([<>≤≥]=?)?\\s*(?<![\\p{L}\\p{N}])(${NUMBER})` +
  `(?:\\s*(${UNIT})${END}(?:\\s*(?:/|par\\s|per\\s)\\s*(${UNIT})${END})?)?`, "gu");
// Wording that states a comparison without a sign ("supérieure à 5 mm", "more than 5 mm").
const COMPARISON_WORDING = /(?:super|infer|depass|exced|exceed|plus|moins|more|less|great|high|low|above|below|over|under|than|least|most|minim|maxim|jusqu|up to)[^.!?]{0,20}$/;
function readQuantities(text) {
  const quantities = [];
  const normalized = normalizeText(text);
  const rest = normalized.replace(QUANTITY, (_, sign, number, unit, per, offset) => {
    quantities.push({
      sign: (sign ?? "").replace(">=", "≥").replace("<=", "≤"),
      number: number.replace(/[ \u00a0\u202f]/g, "").replace(/,/g, "."),
      unit: UNITS.get(unit ?? "") ?? "",
      per: UNITS.get(per ?? "") ?? "",
      worded: COMPARISON_WORDING.test(normalized.slice(0, offset)),
    });
    return " ";
  });
  return { quantities, rest };
}

const key = (sign, number, unit, per) => [sign, number, unit, per].join("|");
/** Returns the text without its quantities, so that its words can be checked separately. */
function withoutQuantities(text) {
  return readQuantities(text).rest;
}

/** Indexes the quantities of the evidence and returns a check for those of a claim. */
function createQuantityCheck(evidenceTexts) {
  const known = new Set();
  for (const { sign, number, unit, per } of evidenceTexts.flatMap((text) => readQuantities(text).quantities)) {
    // A claim may be less precise than the evidence, never more precise or different.
    for (const u of [unit, ""])
      for (const p of u ? [per, ""] : [""])
        known.add(key(sign, number, u, p));
    // Marks a compared value so that a claim may word the comparison instead of using the sign.
    if (sign)
      for (const u of [unit, ""])
        for (const p of u ? [per, ""] : [""])
          known.add(key("worded", number, u, p));
  }
  return (claim) => readQuantities(claim).quantities.every(({ sign, number, unit, per, worded }) => known.has(key(sign, number, unit, per)) || (!sign && worded && known.has(key("worded", number, unit, per))));
}

/**
 * Splits an answer into claims: every sentence or line that says something, whatever its script or
 * length. Only punctuation, connectives ("Donc.") and reference marks ("[1]") are left out.
 */
function splitClaims(text) {
  // A line starting with "> 5 mm" is a comparison, not a quotation.
  return plainLines(text.replace(/^(\s*)>(?=\s*\d)/gm, "$1\\>"))
    .split(/(?<=[.!?؟۔])\s+|(?<=[。！？])|\n+/)
    .map((s) => s.trim())
    .filter((s) => significantTerms(withoutReferenceMarks(s)).length > 0);
}

function withoutReferenceMarks(text) {
  return text.replace(/\[\d{1,2}(?:\s*[,–-]\s*\d{1,2})*\]/g, " ");
}

/**
 * Checks every sentence of `answer` against the evidence texts (plain text or Markdown).
 * @param {string} answer
 * @param {{ texts: string[], entities: Array<{ id: string, label: string }> }} evidence
 */
export function verifyGrounding(answer, evidence, threshold = 0.5) {
  const normalizedAnswer = normalizeText(answer);
  const matchedEntities = evidence.entities
    .filter((e) => normalizedAnswer.includes(normalizeText(e.label).trim()))
    .map((e) => e.id);

  const texts = evidence.texts.filter(Boolean).map(plainLines);
  const vocabulary = new Set(texts.flatMap((t) => [...contentTokens(t), ...significantTerms(t)]));
  const hasKnownQuantities = createQuantityCheck(texts);
  const claims = splitClaims(answer);
  const unsupportedClaims = claims.filter((claim) => {
    const statement = withoutReferenceMarks(claim);
    if (!hasKnownQuantities(statement)) return true;
    const text = withoutQuantities(statement);
    if (significantTerms(text).some((t) => /\d/.test(t) && !vocabulary.has(t))) return true;
    const tokens = contentTokens(text);
    if (tokens.length === 0) return significantTerms(text).some((t) => !vocabulary.has(t));
    return tokens.filter((t) => vocabulary.has(t)).length / tokens.length < threshold;
  });

  const supportRatio = claims.length > 0 ? (claims.length - unsupportedClaims.length) / claims.length : 0;
  const entityRatio = evidence.entities.length > 0 ? matchedEntities.length / evidence.entities.length : supportRatio;
  const score = Math.min(1, Math.max(0, 0.8 * supportRatio + 0.2 * entityRatio));

  let hallucinationRisk = "low";
  if (supportRatio < 0.5 || score < 0.3) hallucinationRisk = "high";
  else if (unsupportedClaims.length > 0 || score < 0.6) hallucinationRisk = "medium";

  return {
    isGrounded: hallucinationRisk !== "high" && unsupportedClaims.length === 0,
    score: Math.round(score * 100) / 100,
    matchedEntities,
    unsupportedClaims,
    hallucinationRisk,
  };
}

// ─── Deterministic embeddings & hybrid search ────────────────────────────────

export function embedText(text, dimension = 64) {
  const vector = new Array(dimension).fill(0);
  const normalized = text.toLowerCase().trim();
  if (!normalized) return vector;

  for (const word of normalized.split(/\s+/)) {
    let hash = 5381;
    for (let i = 0; i < word.length; i++) {
      hash = (hash * 33) ^ word.charCodeAt(i);
    }
    const idx = Math.abs(hash) % dimension;
    const sign = (hash & 1) === 0 ? 1 : -1;
    vector[idx] += sign * (1.0 + (word.length > 5 ? 0.5 : 0.0));

    for (let b = 0; b < word.length - 1; b++) {
      vector[(word.charCodeAt(b) * 31 + word.charCodeAt(b + 1)) % dimension] += 0.2;
    }
  }

  const magnitude = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0));
  return magnitude === 0 ? vector : vector.map((v) => v / magnitude);
}

export function cosineSimilarity(a, b) {
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  return magA === 0 || magB === 0 ? 0 : dot / Math.sqrt(magA * magB);
}

/**
 * Ranks objects for a query with lexical term overlap and deterministic vector similarity,
 * fused with Reciprocal Rank Fusion (k = 60), like searchHybrid. `coversQuestion` tells whether
 * the object mentions every content term of the question: without it, it must not be used to answer.
 */
export function hybridSearch(query, objects, { limit = 3, minVectorScore = 0.1, k = 60 } = {}) {
  const queryTerms = new Set(significantTerms(query));
  const queryVector = embedText(query);

  const scored = objects.map((obj) => {
    const text = `${obj.title}\n${obj.summary}`;
    const objectTerms = new Set(significantTerms(text));
    const matchedQueryTerms = [...queryTerms].filter((t) => objectTerms.has(t)).length;
    return {
      objectId: obj.id,
      title: obj.title,
      summary: obj.summary,
      matchedQueryTerms,
      coversQuestion: matchedQueryTerms > 0 && matchedQueryTerms === queryTerms.size,
      vectorSimilarity: cosineSimilarity(queryVector, embedText(text)),
    };
  });

  const lexical = scored.filter((s) => s.matchedQueryTerms > 0).sort((a, b) => b.matchedQueryTerms - a.matchedQueryTerms);
  const vector = scored.filter((s) => s.vectorSimilarity >= minVectorScore).sort((a, b) => b.vectorSimilarity - a.vectorSimilarity);

  for (const item of scored) {
    const lexRank = lexical.indexOf(item) + 1;
    const vecRank = vector.indexOf(item) + 1;
    item.lexicalRank = lexRank || null;
    item.vectorRank = vecRank || null;
    item.rrfScore = Math.round(((lexRank ? 1 / (k + lexRank) : 0) + (vecRank ? 1 / (k + vecRank) : 0)) * 10000) / 10000;
    item.matchType = lexRank && vecRank ? "both" : lexRank ? "lexical-only" : vecRank ? "semantic-only" : "none";
  }

  return scored
    .filter((s) => s.rrfScore > 0)
    .sort((a, b) => b.rrfScore - a.rrfScore)
    .slice(0, limit);
}

// ─── Local frontmatter validation (subset of `geocore validate`) ─────────────

const REQUIRED_FIELDS = ["id", "slug", "title", "summary", "language", "status", "version", "author", "createdAt", "updatedAt"];
const STATUSES = ["draft", "review", "published", "archived"];
const VISIBILITIES = ["public", "internal", "private", "hidden"];

/** Reads a scalar: removes the quotes, or the comment that follows a plain value. */
function readScalar(text) {
  const quoted = /^(["'])(.*?)\1\s*(?:#(?:\s.*)?)?$/.exec(text);
  return quoted ? quoted[2] : ` ${text}`.replace(/\s#(\s.*)?$/, "").trim();
}

/** Splits a "key: value" line; the key may be quoted. */
function splitKey(text) {
  const match =
    /^(["'])(.*?)\1\s*:(?:\s+(.*))?$/.exec(text) ??
    /^()([\p{L}\p{N}_-]+)\s*:(?!\/\/)(.*)$/u.exec(text) ??
    /^()(.*?):(?:\s+(.*))?$/.exec(text);
  return match ? { key: match[2].trim(), rest: readScalar((match[3] ?? "").trim()) } : null;
}

const isListItem = (text) => /^-(\s|$)/.test(text);

/**
 * Reads the block that starts at `state.position`: a list of texts, or a map. The fields of a
 * map inside a list are skipped. A line with a wrong indentation is read as a field of the
 * current map, so that the checks still see it.
 */
function readBlock(state, indent) {
  const { lines } = state;
  if (isListItem(lines[state.position].text)) {
    const items = [];
    while (state.position < lines.length && lines[state.position].indent === indent && isListItem(lines[state.position].text)) {
      items.push(readScalar(lines[state.position++].text.slice(1).trim()));
      while (state.position < lines.length && lines[state.position].indent > indent) state.position++;
    }
    return items;
  }

  const map = {};
  while (state.position < lines.length && lines[state.position].indent >= indent) {
    const line = lines[state.position++];
    const entry = isListItem(line.text) ? null : splitKey(line.text);
    if (!entry) continue;
    const next = lines[state.position];
    const hasBlock = entry.rest === "" && next && (next.indent > line.indent || (next.indent === line.indent && isListItem(next.text)));
    map[entry.key] = hasBlock ? readBlock(state, next.indent) : entry.rest;
  }
  return map;
}

/** Parses the YAML subset used by GeoCore frontmatter (scalars, "- item" lists and nested maps). */
export function parseFrontmatter(markdown) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  if (lines[0].trim() !== "---") return null;
  const end = lines.indexOf("---", 1);
  if (end === -1) return null;

  const content = lines
    .slice(1, end)
    .filter((line) => line.trim() && !line.trim().startsWith("#"))
    .map((line) => ({ indent: line.length - line.trimStart().length, text: line.trim() }));
  const data = content.length > 0 ? readBlock({ lines: content, position: 0 }, 0) : {};
  return { data, body: lines.slice(end + 1).join("\n").trim() };
}

// ─── Fields that only look like they hide an object ──────────────────────────
// Port of packages/geocore/src/loader/field-names.ts.

/** Fields that decide whether an object is published, with the typing mistakes accepted. */
const EXPOSURE_FIELDS = [
  { name: "visibility", tolerance: 2, values: VISIBILITIES },
  { name: "status", tolerance: 1, values: STATUSES },
];

/** Fields the engine does not read: the value that asks to hide the object, and what to write instead. */
const INEFFECTIVE_FIELDS = new Map([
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

const isMap = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

const simplifyName = (name) => name.normalize("NFD").replace(/[\u0300-\u036f\s_-]/g, "").toLowerCase();

/** Reads a yes/no value. Anything else is `undefined`. */
function asBoolean(value) {
  if (typeof value === "object") return undefined;
  const text = String(value).trim().toLowerCase();
  if (["true", "yes", "on", "1", "oui"].includes(text)) return true;
  if (["false", "no", "off", "0", "non"].includes(text)) return false;
  return undefined;
}

/** Edit distance where swapping two neighbouring letters counts as one mistake. */
function editDistance(a, b) {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i]);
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

/**
 * True for a `status` or `visibility` in `metadata` that asks to hide the object but loses to the
 * top level: the status is only read there, and a visibility there comes first.
 */
function isOverridden(name, value, data) {
  if (name === "status") return value !== "published" && value !== data.status;
  return value !== "public" && data.visibility === "public";
}

/**
 * Finds the fields that the engine ignores although their author may believe that they hide
 * the object: a misspelled `visibility` or `status`, `private: true`, `public: false`…
 * `draft: false` hides nothing and is accepted. Returns one French message per field.
 */
function findIneffectiveFields(data) {
  const problems = [];

  const check = (record, path, { readsExposure, allowsCustomFields = false }) => {
    for (const [name, value] of Object.entries(record)) {
      const isRead = readsExposure && EXPOSURE_FIELDS.some((field) => field.name === name);
      if (isRead && !(path === "metadata." && isOverridden(name, value, data))) continue;
      const field = `« ${path}${name} »`;

      const simplified = simplifyName(name);
      const exposure = EXPOSURE_FIELDS.find((target) => editDistance(simplified, target.name) <= target.tolerance);
      if (exposure) {
        const expected = exposure.values.includes(value) ? `${exposure.name}: ${value}` : exposure.name;
        problems.push(
          name === exposure.name
            ? `Le champ ${field} est sans effet à cet endroit : écrivez « ${expected} » au premier niveau`
            : `Champ inconnu ${field}, ignoré par le moteur : écrivez « ${expected} » au premier niveau`
        );
        continue;
      }

      const ineffective = INEFFECTIVE_FIELDS.get(simplified.replace(/^is/, ""));
      const requested = ineffective && asBoolean(value);
      if (ineffective && (requested === ineffective.hidesWhen || (requested === undefined && !allowsCustomFields))) {
        const dateHint = ineffective.replacement === "status: draft" && !ineffective.hidesWhen ? " (pour une date de publication : « publishedAt »)" : "";
        problems.push(`Le champ ${field} est sans effet et ne masque pas l'objet : écrivez « ${ineffective.replacement} »${dateHint}, ou supprimez-le`);
      }
    }
  };

  const metadata = isMap(data.metadata) ? data.metadata : {};
  check(data, "", { readsExposure: true });
  check(metadata, "metadata.", { readsExposure: true, allowsCustomFields: true });
  for (const block of ["seo", "ai", "technical"]) {
    const nested = data[block] ?? metadata[block];
    if (isMap(nested)) check(nested, `${block}.`, { readsExposure: false });
  }
  return problems;
}

/**
 * Runs the checks that can be done in the browser on one Markdown knowledge object.
 * @returns {Array<{ name: string, status: "passed" | "warning" | "error", msg: string }>}
 */
export function validateKnowledgeMarkdown(markdown, dataset) {
  const parsed = parseFrontmatter(markdown);
  if (!parsed) {
    return [{ name: "Frontmatter", status: "error", msg: "Bloc --- frontmatter absent ou non fermé" }];
  }
  const { data, body } = parsed;
  const stages = [{ name: "Frontmatter", status: "passed", msg: "Bloc frontmatter lu" }];

  const missing = REQUIRED_FIELDS.filter((f) => !data[f]);
  stages.push(
    missing.length === 0
      ? { name: "Champs obligatoires", status: "passed", msg: `${REQUIRED_FIELDS.length} champs présents` }
      : { name: "Champs obligatoires", status: "error", msg: `Manquant : ${missing.join(", ")}` }
  );

  const exposureProblems = findIneffectiveFields(data);
  if (exposureProblems.length === 0) {
    if (!STATUSES.includes(data.status)) exposureProblems.push(`Statut invalide « ${data.status ?? ""} »`);
    else if (data.visibility !== undefined && !VISIBILITIES.includes(data.visibility)) exposureProblems.push(`Visibilité invalide « ${data.visibility} »`);
  }
  stages.push(
    exposureProblems.length === 0
      ? { name: "Statut & visibilité", status: "passed", msg: `${data.status}${data.visibility ? ` / ${data.visibility}` : ""}` }
      : { name: "Statut & visibilité", status: "error", msg: exposureProblems.join(" ; ") }
  );

  const slugOk = typeof data.slug === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(data.slug);
  stages.push(
    slugOk
      ? { name: "Slug", status: "passed", msg: data.slug }
      : { name: "Slug", status: "error", msg: "Le slug doit être en minuscules, chiffres et tirets" }
  );

  const knownIds = new Set([...dataset.entities, ...dataset.citations].map((n) => n.id));
  const refs = [...(Array.isArray(data.entities) ? data.entities : []), ...(Array.isArray(data.citations) ? data.citations : [])];
  const unknown = refs.filter((id) => !knownIds.has(id));
  stages.push(
    unknown.length === 0
      ? { name: "Références", status: "passed", msg: `${refs.length} entité(s)/citation(s) résolue(s)` }
      : { name: "Références", status: "warning", msg: `Inconnue(s) dans « ${dataset.name} » : ${unknown.join(", ")}` }
  );

  stages.push(
    body
      ? { name: "Corps", status: "passed", msg: `${body.split(/\s+/).length} mots` }
      : { name: "Corps", status: "error", msg: "Le corps Markdown est vide" }
  );

  return stages;
}
