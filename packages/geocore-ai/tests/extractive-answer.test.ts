import { describe, it, expect } from "vitest";
import {
  buildExtractiveAnswer,
  markdownToPlainText,
  stripInlineMarkdown,
  verifyAnswerGrounding,
} from "../src/index.js";
import { apiDatasetFixture, getAiContext } from "../../geocore/src/index.js";

const base = getAiContext(apiDatasetFixture, { objectId: "ko_detartrage_abime_dents", visibility: "public" }).data!;

function contextWith(body: string, title = "Fiche", summary = "Fiche clinique.") {
  return { ...base, object: { ...base.object, title, summary, body }, entities: [], citations: [], sources: [] };
}

/** Extracts an answer and checks the invariant that it always passes the grounding check. */
function ask(question: string, body: string, options = {}) {
  const context = contextWith(body);
  const result = buildExtractiveAnswer(question, context, options);
  if (result.answer) {
    expect(verifyAnswerGrounding(result.answer, context)).toMatchObject({ isGrounded: true, unsupportedClaims: [] });
  }
  return result.answer;
}

describe("extracted text keeps its clinical meaning", () => {
  const body =
    "# Indications\n\nLe détartrage est conseillé.\n\n## Contre-indications\n\n- Patient sous anticoagulant\n- Poche > 5 mm";

  it("keeps the heading, the comparison sign and the item boundaries", () => {
    expect(ask("poche anticoagulant", body)).toBe("Contre-indications : Patient sous anticoagulant ; Poche > 5 mm");
  });

  it("matches a question on the heading itself", () => {
    expect(ask("Quelles sont les contre-indications ?", body)).toBe(
      "Contre-indications : Patient sous anticoagulant ; Poche > 5 mm"
    );
  });

  it("marks omitted text between sections and between sentences", () => {
    expect(ask("détartrage anticoagulant", body)).toBe(
      "Indications : Le détartrage est conseillé. […] Contre-indications : Patient sous anticoagulant"
    );
    expect(ask("tartre", "Le tartre est dur. La salive coule. Le tartre est jaune. Le tartre est ancien.")).toBe(
      "Le tartre est dur. […] Le tartre est jaune. Le tartre est ancien."
    );
  });

  it("keeps the sentence introducing a list with its items", () => {
    const lead = "Le détartrage est sûr. Il ne doit pas être réalisé si :\n\n- patient sous anticoagulant ;\n- poche ≥ 5 mm.";
    expect(ask("anticoagulant", lead)).toBe("Il ne doit pas être réalisé si : patient sous anticoagulant ;");
    expect(ask("anticoagulant", "**Contre-indications**\n\n- Patient sous anticoagulant")).toBe(
      "Contre-indications : Patient sous anticoagulant"
    );
  });

  it("keeps parent items and parent headings", () => {
    expect(ask("ibuprofène", "À éviter :\n- AINS\n  - ibuprofène\n  - kétoprofène\n- Alcool")).toBe(
      "À éviter : AINS : ibuprofène"
    );
    expect(ask("grossesse", "# Soin\n\n## Contre-indications\n\n### Relatives\n\nGrossesse en cours.")).toBe(
      "Contre-indications : Relatives : Grossesse en cours."
    );
  });

  it("labels table cells with their column", () => {
    const table = "## Doses\n\n| Molécule | Dose |\n| --- | --- |\n| Amoxicilline | < 3 g/j |\n| Paracétamol | 1 g |";
    expect(ask("amoxicilline", table)).toBe("Doses : Molécule : Amoxicilline ; Dose : < 3 g/j");
  });

  it("keeps a comparison sign that starts the answer", () => {
    expect(ask("chirurgie", "- > 5 mm : chirurgie\n- ≤ 5 mm : surfaçage")).toBe("> 5 mm : chirurgie");
  });

  it("does not cut a sentence at an abbreviation or before a number", () => {
    expect(ask("dose", "La dose est de 2 g max. 5 jours selon le Dr. Martin. Rien d'autre.")).toBe(
      "La dose est de 2 g max. 5 jours selon le Dr. Martin."
    );
  });

  it("removes only real Markdown markup", () => {
    expect(stripInlineMarkdown("**Dose** : 2 * 3 = 6, snake_case_id, *a* et _b_, `x_y`, [lien](https://x.y)")).toBe(
      "Dose : 2 * 3 = 6, snake_case_id, a et b, x_y, lien"
    );
    expect(stripInlineMarkdown("2*3*4 et 2**3**4 et \\*note\\* et pH &lt; 5,5 &amp; T > 38 °C")).toBe(
      "2*3*4 et 2**3**4 et *note* et pH < 5,5 & T > 38 °C"
    );
    expect(markdownToPlainText("> Citation sur\n> deux lignes, poche >5 mm.")).toBe("Citation sur deux lignes, poche >5 mm.");
    expect(markdownToPlainText("Une poche\n> 5 mm est profonde. Dose de\n500. Puis arrêt.")).toBe(
      "Une poche > 5 mm est profonde. Dose de 500. Puis arrêt."
    );
    expect(markdownToPlainText("- > 5 mm : chirurgie\r\n- ≤ 5 mm : surfaçage")).toBe("> 5 mm : chirurgie ; ≤ 5 mm : surfaçage");
  });
});

describe("questions the object does not cover", () => {
  const body = "Un implant dentaire est une racine artificielle. Il dure 10 ans. L'hygiène reste nécessaire.";

  it("returns nothing when a content term of the question is missing, and names it", () => {
    const result = buildExtractiveAnswer("Quel est le prix d'un implant ?", contextWith(body));
    expect(result).toEqual({ answer: "", matchedQueryTerms: 1, unmatchedQueryTerms: ["prix"] });
  });

  it("does not ignore short but meaningful words", () => {
    expect(ask("Un implant fait-il mal ?", body)).toBe("");
    expect(ask("Un implant à 16 ans ?", body)).toBe("");
  });

  it("never falls back to the start of the document", () => {
    const context = contextWith(body, "Fiche sur la zircone");
    expect(buildExtractiveAnswer("zircone", context).answer).toBe("");
    expect(ask("Comment faire ?", body)).toBe("");
  });

  it("answers 'how much' questions only with a sentence that states a number", () => {
    expect(ask("C'est combien un implant dentaire ?", body)).toBe("");
    expect(ask("Combien de temps dure un implant ?", "Un implant est en titane. Un implant dure un temps de 10 ans.")).toBe(
      "Un implant dure un temps de 10 ans."
    );
  });

  it("ignores how the question is phrased", () => {
    for (const q of [
      "C'est quoi un implant dentaire ?",
      "Qu’est-ce qu’un implant dentaire ?",
      "Pouvez-vous m'expliquer ce que signifie implant dentaire, svp ?",
      "What is an implant dentaire?",
    ]) {
      expect(ask(q, body)).toBe("Un implant dentaire est une racine artificielle.");
    }
  });

  it("finds the sentences about an entity named by one of its aliases", () => {
    const context = {
      ...contextWith("La gingivite est une inflammation. L'hygiène compte."),
      entities: [{ ...base.entities[0], canonicalName: "Gingivite", aliases: ["gingivitis"] }],
    };
    expect(buildExtractiveAnswer("What is gingivitis?", context).answer).toBe("La gingivite est une inflammation.");
  });

  it("puts the sentence holding the distinctive term first when space is short", () => {
    const text = "Le tartre est dur. Le tartre est jaune. Le tartre est ancien. La fréquence du contrôle varie.";
    expect(ask("fréquence tartre", text, { maxLength: 40 })).toBe("La fréquence du contrôle varie.");
  });
});
