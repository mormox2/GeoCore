/**
 * Dependency-free, Unicode-aware tokenisation for lexical search. Queries and documents
 * go through the same steps, so any normalisation applied here stays symmetrical.
 */

const LIGATURES: Record<string, string> = { œ: "oe", æ: "ae", ß: "ss", ø: "o" };

/**
 * Lower-cases and removes what readers do not type consistently: Latin accents, Arabic
 * vowel marks, hamza carriers and tatweel. Marks that carry meaning in other scripts are
 * kept, hence the explicit ranges instead of \p{M}.
 */
export function foldSearchText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u064b-\u0655\u0670\u0640]/g, "")
    .normalize("NFC")
    .replace(/[œæßø]/g, (char) => LIGATURES[char])
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي");
}

const words = (list: string): string[] => foldSearchText(list).split(/\s+/).filter(Boolean);

// Function words only: a query made of these has nothing to search for, and one of them
// must never be the reason why a document matches.
const STOPWORDS = new Set([
  ...words(`
    a à ai ainsi alors as au aucun aucune aussi autre autres aux avec avez avoir avons ayant bien ça car
    ce ceci cela celle celles celui ces cet cette ceux chaque chez combien comme comment dans de depuis des
    dès dit dois doit doivent donc dont du elle elles en encore entre es est et étaient étais était été
    être êtes eu eux faire fais fait faut furent fut il ils je jusque la là le lequel laquelle
    lesquels lesquelles les leur leurs lors lorsque lui ma mais me même mêmes mes moi moins mon ne ni nos
    notre nous on ont or ou où par parce pas pendant peu peut peuvent peux plus plusieurs plutôt pour pourquoi
    pouvez pouvons puis puisque puisse qu quand que quel quelle quelles quels qui quoi quoique sa sans se
    sera serait seront ses si sinon soi soient soit sommes son sont sous suis sur ta tandis te tel telle tels
    telles tes toi ton tous tout toute toutes très tu un une va vais vers veut veux voici voilà vos votre
    vous vont y`),
  ...words(`
    a about all also am an and any are as at be because been being both but by can could did do does doing done
    during each either else for from get gets got had has have having he her here hers him his how i if in
    into is it its itself just let may me might mine more most much must my neither no nor not of off on
    once one only onto or other others our ours ought out over own per please shall she should since so some
    such than that the their theirs them then there these they this those through thus to too under until up
    upon us very was we were what whatever when where whether which while who whom whose why will with within
    without would yes you your yours`),
  ...words(`
    من في على إلى الى عن مع هل ما ماذا كيف لماذا متى أين هو هي هم هذا هذه ذلك تلك التي الذي الذين
    أو و ثم أن إن لا لم لن قد كان كانت يكون تكون كل بعض أي عند بين`),
]);

// "l’abcès", "qu’est-ce", "y a-t-il", "patient’s": the attached letters are grammar, while
// a free-standing one ("vitamine C") is content.
const ELISION = /(?<![\p{L}\p{N}])(?:l|d|j|s|n|c|m|t|qu|lorsqu|jusqu|puisqu|quoiqu|quelqu)['’ʼ](?=\p{L})/giu;
const EUPHONIC_T = /-t-(?=(?:il|elle|on)s?(?![\p{L}\p{N}]))/giu;
const POSSESSIVE = /(?<=\p{L})['’ʼ]s(?![\p{L}\p{N}])/giu;

const WORD = /[\p{L}\p{N}\p{M}_]+/gu;
// Scripts written without spaces are indexed as overlapping pairs of characters.
const UNSPACED_RUN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]+/gu;

/** Merges plurals ("implants") and Arabic forms with the article ("اللثة" / "لثة"). */
function stem(token: string): string {
  if (/[\p{N}_]/u.test(token)) return token;
  if (/^\p{Script=Arabic}+$/u.test(token)) {
    const bare = token.replace(/^[وبكف]?ال/, "");
    return bare.length >= 2 ? bare : token;
  }
  return token.length >= 4 && /[^s][sx]$/.test(token) ? token.slice(0, -1) : token;
}

function pairs(run: string): string[] {
  const chars = [...run];
  if (chars.length < 2) return chars;
  return chars.slice(1).map((char, i) => chars[i] + char);
}

/**
 * Splits text into searchable terms, without function words. An upper-case word inside
 * mixed-case text is an acronym, so "WHO" is kept while "who" is not.
 */
export function tokenizeSearchText(text: string): string[] {
  const cleaned = text.replace(ELISION, " ").replace(EUPHONIC_T, " ").replace(POSSESSIVE, "");
  const rawWords = cleaned.match(WORD) ?? [];
  const acronymsStandOut = rawWords.length === 1 || /\p{Ll}/u.test(cleaned);

  const tokens: string[] = [];
  for (const raw of rawWords) {
    const isAcronym = acronymsStandOut && /^\p{Lu}{2,}$/u.test(raw);
    const folded = foldSearchText(raw);
    if (STOPWORDS.has(folded) && !isAcronym) continue;

    const rest = folded.replace(UNSPACED_RUN, (run) => {
      tokens.push(...pairs(run));
      return " ";
    });
    for (const token of rest.split(" ")) {
      if (token) tokens.push(stem(token));
    }
  }
  return tokens;
}

/** Whitespace-separated chunks of a query, folded, to be compared with whole ids and slugs. */
export function identifierCandidates(query: string): string[] {
  return query
    .split(/\s+/)
    .map((chunk) => foldSearchText(chunk.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")))
    .filter(Boolean);
}
