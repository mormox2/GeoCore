import type { AiContextPackage } from "@mormo_mossaab/geocore";
import { contentTokens, normalizeText, significantTerms } from "./text-tokens.js";
import { plainLines } from "./markdown-text.js";
import { createQuantityCheck, withoutQuantities } from "./quantities.js";

export type GroundingVerificationResult = {
  isGrounded: boolean;
  score: number; // 0.0 - 1.0
  matchedSources: string[];
  matchedEntities: string[];
  unsupportedClaims: string[];
  hallucinationRisk: "low" | "medium" | "high";
  checkedAt: string;
};

export type GroundingOptions = {
  /** Minimum share of a claim's content words that must appear in the evidence (default 0.5). */
  claimSupportThreshold?: number;
};

/**
 * Splits an answer into claims: every sentence or line that says something, whatever its script or
 * length. Only punctuation, connectives ("Donc.") and reference marks ("[1]") are left out.
 */
function splitClaims(text: string): string[] {
  // A line starting with "> 5 mm" is a comparison, not a quotation.
  return plainLines(text.replace(/^(\s*)>(?=\s*\d)/gm, "$1\\>"))
    .split(/(?<=[.!?؟۔])\s+|(?<=[。！？])|\n+/)
    .map((s) => s.trim())
    .filter((s) => significantTerms(withoutReferenceMarks(s)).length > 0);
}

function withoutReferenceMarks(text: string): string {
  return text.replace(/\[\d{1,2}(?:\s*[,–-]\s*\d{1,2})*\]/g, " ");
}

function includesPhrase(normalizedText: string, phrase: string | undefined): boolean {
  if (!phrase) return false;
  const p = normalizeText(phrase).trim();
  return p.length > 0 && normalizedText.includes(p);
}

/**
 * Evaluates whether an AI generated answer is grounded in the provided AiContextPackage.
 *
 * Every sentence of the answer is treated as a claim and must be supported by the evidence
 * (object, entities, citations, sources). A claim whose content words are mostly absent from
 * the evidence is reported in `unsupportedClaims`, and any unsupported claim prevents the
 * answer from being considered grounded. A number must appear in the evidence with the same unit
 * and comparison sign. The check is lexical: it cannot detect a negation.
 */
export function verifyAnswerGrounding(
  generatedText: string,
  context: AiContextPackage,
  options: GroundingOptions = {}
): GroundingVerificationResult {
  const checkedAt = new Date().toISOString();
  const threshold = options.claimSupportThreshold ?? 0.5;
  const normalizedText = normalizeText(generatedText);

  // 1. Match known sources
  const matchedSources = context.sources
    .filter(
      (src) =>
        includesPhrase(normalizedText, src.title) ||
        includesPhrase(normalizedText, src.publisher) ||
        (src.authors ?? []).some((a: string) => includesPhrase(normalizedText, a))
    )
    .map((src) => src.id);

  // 2. Match known entities
  const matchedEntities = context.entities
    .filter(
      (ent) =>
        includesPhrase(normalizedText, ent.canonicalName) ||
        (ent.aliases ?? []).some((a: string) => includesPhrase(normalizedText, a))
    )
    .map((ent) => ent.id);

  // 3. Build the evidence vocabulary from everything the context certifies
  const evidenceTexts: string[] = [
    context.object.title,
    context.object.summary,
    plainLines(context.object.body),
    ...context.entities.flatMap((e) => [e.canonicalName, e.definition, ...(e.aliases ?? [])]),
    ...context.citations.flatMap((c) => [c.quote ?? "", c.paraphrase ?? ""]),
    ...context.sources.flatMap((s) => [s.title, s.publisher ?? "", ...(s.authors ?? [])]),
  ];
  const evidence = new Set(evidenceTexts.flatMap((t) => (t ? [...contentTokens(t), ...significantTerms(t)] : [])));
  const hasKnownQuantities = createQuantityCheck(evidenceTexts);

  // 4. Check every claim of the answer against the evidence
  const claims = splitClaims(generatedText);
  const unsupportedClaims = claims.filter((claim) => {
    const statement = withoutReferenceMarks(claim);
    if (!hasKnownQuantities(statement)) return true;

    const text = withoutQuantities(statement);
    // Codes such as "B12" or "T3" name something precise: a partial match is not enough.
    if (significantTerms(text).some((t) => /\d/.test(t) && !evidence.has(t))) return true;

    const tokens = contentTokens(text);
    // Without a longer word to judge by, every short word must be known ("VIH.").
    if (tokens.length === 0) return significantTerms(text).some((t) => !evidence.has(t));
    return tokens.filter((t) => evidence.has(t)).length / tokens.length < threshold;
  });

  const supportRatio = claims.length > 0 ? (claims.length - unsupportedClaims.length) / claims.length : 0;
  const entityRatio =
    context.entities.length > 0 ? matchedEntities.length / context.entities.length : supportRatio;

  const score = Math.min(1.0, Math.max(0.0, 0.8 * supportRatio + 0.2 * entityRatio));

  let hallucinationRisk: "low" | "medium" | "high";
  if (supportRatio < 0.5 || score < 0.3) {
    hallucinationRisk = "high";
  } else if (unsupportedClaims.length > 0 || score < 0.6) {
    hallucinationRisk = "medium";
  } else {
    hallucinationRisk = "low";
  }

  return {
    isGrounded: hallucinationRisk !== "high" && unsupportedClaims.length === 0,
    score: Math.round(score * 100) / 100,
    matchedSources,
    matchedEntities,
    unsupportedClaims,
    hallucinationRisk,
    checkedAt,
  };
}
