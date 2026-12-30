import { describe, it, expect } from "vitest";
import { verifyAnswerGrounding, contentTokens } from "../src/index.js";
import { apiDatasetFixture, getAiContext } from "../../geocore/src/index.js";

const base = getAiContext(apiDatasetFixture, { objectId: "ko_detartrage_abime_dents", visibility: "public" }).data!;

function verify(answer: string, body: string) {
  return verifyAnswerGrounding(answer, {
    ...base,
    object: { ...base.object, title: "Détartrage", summary: "", body },
    entities: [],
    citations: [],
    sources: [],
  });
}

describe("verifyAnswerGrounding: every sentence is a claim", () => {
  const body = "Le détartrage est conseillé.";

  it.each(["500 mg/j.", "يجب تناول الأسبرين كل يوم.", "3 fois.", "VIH.", "Принимайте аспирин.", "毎日アスピリン。"])(
    "reports %s when the evidence does not contain it",
    (claim) => {
      const result = verify(`Le détartrage est conseillé. ${claim}`, body);
      expect(result.unsupportedClaims).toEqual([claim]);
      expect(result.isGrounded).toBe(false);
    }
  );

  it("accepts the same claims when the evidence contains them", () => {
    for (const claim of ["500 mg/j.", "يجب تناول الأسبرين كل يوم.", "VIH.", "Принимайте аспирин."]) {
      expect(verify(`Le détartrage est conseillé. ${claim}`, `${body} ${claim}`)).toMatchObject({ isGrounded: true, score: 1 });
    }
  });

  it("ignores punctuation, connectives, list numbers and reference marks", () => {
    for (const answer of [
      "Le détartrage est conseillé. […] — !",
      "Donc. Le détartrage est conseillé.",
      "De plus, le détartrage est conseillé [1].",
      "1. Le détartrage est conseillé.\n2. **Détartrage** conseillé.",
    ]) {
      expect(verify(answer, body)).toMatchObject({ isGrounded: true, unsupportedClaims: [] });
    }
  });

  it("does not ground an answer made only of connectives", () => {
    expect(verify("Donc. Mais.", body)).toMatchObject({ isGrounded: false, score: 0 });
  });
});

describe("verifyAnswerGrounding: numbers and units", () => {
  const body = "Prendre 500 mg par jour pendant 7 jours. Intervenir si la poche dépasse **5** mm, ou > 6 mm. Dose maximale : 1 000 mg. pH de 5,5.";

  it.each([
    "Prendre 500 mg/j pendant 7 jours.",
    "Prendre 500mg pendant 7 j.",
    "Intervenir si la poche dépasse 5 mm.",
    "Intervenir si la poche est supérieure à 6 mm.",
    "Dose maximale : 1000 mg.",
    "pH de 5.5.",
  ])("supports %s", (claim) => {
    expect(verify(claim, body).unsupportedClaims).toEqual([]);
  });

  it.each([
    "Prendre 50 mg par jour pendant 7 jours.",
    "Prendre 500 g par jour pendant 7 jours.",
    "Prendre 500 mg/kg pendant 7 jours.",
    "Prendre 500 mg pendant 7 semaines.",
    "Intervenir si la poche < 6 mm.",
    "Intervenir si poche 6 mm.",
    "pH de 55.",
  ])("rejects %s", (claim) => {
    expect(verify(claim, body).unsupportedClaims).toEqual([claim]);
  });
});

describe("contentTokens", () => {
  it("keeps words of every script and folds ligatures and accents", () => {
    expect(contentTokens("الأسبرين كل يوم")).toEqual(contentTokens("الاسبرين كل يوم"));
    expect(contentTokens("Plateaux d'œufs")).toEqual(contentTokens("plateau d'oeuf"));
    expect(contentTokens("Contre-indications")).toEqual(contentTokens("contre indication"));
    expect(contentTokens("contre-indication")).not.toContain("indication");
    expect(contentTokens("abîmer")).toEqual(contentTokens("abîme"));
  });
});
