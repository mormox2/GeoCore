import { normalizeText } from "./text-tokens.js";

/**
 * Numbers with their unit and comparison sign. A wrong dose, threshold or duration reuses all the
 * words of the right one, so quantities are compared on their own.
 */

const UNIT_ALIASES: Record<string, string[]> = {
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

const UNITS = new Map(Object.entries(UNIT_ALIASES).flatMap(([id, names]) => names.map((name) => [name, id] as const)));
const UNIT = [...UNITS.keys()]
  .sort((a, b) => b.length - a.length)
  .map((name) => name.replace(/[$]/g, "\\$&"))
  .join("|");
const END = "(?![\\p{L}\\p{N}])";
const NUMBER = "\\d{1,3}(?:[ \\u00a0\\u202f]\\d{3})+(?!\\d)|\\d+(?:[.,]\\d+)*";

const QUANTITY = new RegExp(
  `([<>≤≥]=?)?\\s*(?<![\\p{L}\\p{N}])(${NUMBER})` +
    `(?:\\s*(${UNIT})${END}(?:\\s*(?:/|par\\s|per\\s)\\s*(${UNIT})${END})?)?`,
  "gu"
);

// Wording that states a comparison without a sign ("supérieure à 5 mm", "more than 5 mm").
const COMPARISON_WORDING =
  /(?:super|infer|depass|exced|exceed|plus|moins|more|less|great|high|low|above|below|over|under|than|least|most|minim|maxim|jusqu|up to)[^.!?]{0,20}$/;

type Quantity = { sign: string; number: string; unit: string; per: string; worded: boolean };

function readQuantities(text: string): { quantities: Quantity[]; rest: string } {
  const quantities: Quantity[] = [];
  const normalized = normalizeText(text);
  const rest = normalized.replace(
    QUANTITY,
    (_, sign: string | undefined, number: string, unit: string | undefined, per: string | undefined, offset: number) => {
      quantities.push({
        sign: (sign ?? "").replace(">=", "≥").replace("<=", "≤"),
        number: number.replace(/[ \u00a0\u202f]/g, "").replace(/,/g, "."),
        unit: UNITS.get(unit ?? "") ?? "",
        per: UNITS.get(per ?? "") ?? "",
        worded: COMPARISON_WORDING.test(normalized.slice(0, offset)),
      });
      return " ";
    }
  );
  return { quantities, rest };
}

const key = (sign: string, number: string, unit: string, per: string) => [sign, number, unit, per].join("|");

/** Returns the text without its quantities, so that its words can be checked separately. */
export function withoutQuantities(text: string): string {
  return readQuantities(text).rest;
}

/** Indexes the quantities of the evidence and returns a check for those of a claim. */
export function createQuantityCheck(evidenceTexts: string[]): (claim: string) => boolean {
  const known = new Set<string>();
  for (const { sign, number, unit, per } of evidenceTexts.flatMap((text) => readQuantities(text).quantities)) {
    // A claim may be less precise than the evidence, never more precise or different.
    for (const u of [unit, ""]) for (const p of u ? [per, ""] : [""]) known.add(key(sign, number, u, p));
    // Marks a compared value so that a claim may word the comparison instead of using the sign.
    if (sign) for (const u of [unit, ""]) for (const p of u ? [per, ""] : [""]) known.add(key("worded", number, u, p));
  }
  return (claim) =>
    readQuantities(claim).quantities.every(
      ({ sign, number, unit, per, worded }) =>
        known.has(key(sign, number, unit, per)) || (!sign && worded && known.has(key("worded", number, unit, per)))
    );
}
