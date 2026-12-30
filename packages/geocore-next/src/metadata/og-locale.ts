/** Languages whose usual OpenGraph territory has the same code (fr_FR, de_DE…). */
const SAME_CODE = new Set("bg de es fi fr hr hu id is it lt lv mt nl pl pt ro ru sk th tr".split(" "));

/** Usual OpenGraph territory of other common languages. */
const TERRITORIES: Record<string, string> = {
  cs: "CZ",
  da: "DK",
  el: "GR",
  en: "US",
  ja: "JP",
  ko: "KR",
  sv: "SE",
  uk: "UA",
};

/**
 * Converts a language tag ("fr", "fr-TN", "zh-Hant-TW") to an OpenGraph locale ("fr_FR",
 * "fr_TN", "zh_TW"). A territory is never guessed: languages without a known one stay plain
 * ("ar"), and values that are not language tags give undefined.
 */
export function toOpenGraphLocale(tag: string): string | undefined {
  const match = /^([a-z]{2,3})(?:[-_][a-z]{4})?(?:[-_]([a-z]{2}|\d{3}))?$/i.exec(tag.trim());
  if (!match) return undefined;
  const language = match[1].toLowerCase();
  const territory =
    match[2]?.toUpperCase() ?? (SAME_CODE.has(language) ? language.toUpperCase() : TERRITORIES[language]);
  return territory ? `${language}_${territory}` : language;
}
