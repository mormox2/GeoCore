/**
 * Shared, dependency-free tokenisation used by grounding checks and extractive answers.
 */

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
export function normalizeText(text: string): string {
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

function stem(token: string): string {
  const singular = token.replace(/(es|s|x)$/, "").replace(/e$/, "");
  // French infinitives: "abîmer" compares equal to "abîme".
  return /.{4}er$/.test(singular) ? singular.slice(0, -2) : singular;
}

function words(text: string): string[] {
  return normalizeText(text)
    .replace(/(?<!\p{L})(?:[cdjlmnst]|qu|jusqu|lorsqu|puisqu|quoiqu)['’ʼ]/gu, " ")
    // "contre-indication" is one word: read as two, it would match "indication".
    .replace(/(?<!\p{L})(contre|anti|non|pre|post)[-\u2010\u2011](?=\p{L})|(?<!\p{L})(contre) (?=indi)/gu, "$1$2")
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((t) => t.length > 0);
}

const isLatinWord = (token: string) => /^[\p{Script=Latin}\p{N}]+$/u.test(token);

/**
 * Returns stemmed content words, in any script: stopwords are removed, and so are Latin words
 * shorter than 4 letters (other scripts write whole words with fewer characters).
 */
export function contentTokens(text: string): string[] {
  return words(text)
    .filter((t) => (isLatinWord(t) ? t.length >= 4 && !STOPWORDS.has(t) : t.length >= 2 && !FUNCTION_WORDS.has(t)))
    .map(stem);
}

/**
 * Returns every word that carries meaning, short ones and numbers included ("mal", "os", "16"),
 * and leaves out grammar, connectives and question framing. Stems match those of contentTokens.
 */
export function significantTerms(text: string): string[] {
  return significantWords(text).map((w) => w.term);
}

/** Same as significantTerms, with the word each term comes from. */
export function significantWords(text: string): Array<{ word: string; term: string }> {
  return words(text)
    .filter((t) => (t.length >= 2 || /\p{N}/u.test(t)) && !FUNCTION_WORDS.has(t))
    .map((t) => ({ word: t, term: t.length >= 4 ? stem(t) : t }));
}
