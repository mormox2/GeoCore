import { describe, it, expect } from "vitest";
import { searchKnowledge } from "../src/api/search-api.js";
import type { KnowledgeObject } from "../src/types/knowledge-object.js";
import type { KnowledgeDataset } from "../src/types/knowledge-dataset.js";

function ko(id: string, title: string, summary: string, body: string, extra: Partial<KnowledgeObject> = {}): KnowledgeObject {
  return {
    id,
    slug: id.replace(/^ko_/, "").replace(/_/g, "-"),
    title,
    summary,
    body,
    language: "fr",
    status: "published",
    version: "1.0.0",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    author: "author_x",
    ...extra,
  };
}

function datasetOf(objects: KnowledgeObject[]): KnowledgeDataset {
  return {
    id: "d",
    name: "d",
    objects,
    entities: [],
    relationships: [],
    collections: [],
    taxonomyTerms: [],
    glossaryEntries: [],
    sources: [],
    citations: [],
    media: [],
    loadedAt: "2026-01-01T00:00:00Z",
    diagnostics: [],
  };
}

const dataset = datasetOf([
  ko("ko_implant", "Pose d’un implant dentaire", "Étapes de la pose.", "Le patient doit signaler toute gingivite avant la pose. La gingivite est traitée d’abord."),
  ko("ko_gingivite", "Qu’est-ce que la gingivite ?", "Définition simple.", "Une inflammation des gencives qui saignent chez le patient."),
  ko("ko_detartrage", "Le détartrage abîme-t-il les dents ?", "Réponse pour le patient.", "Il retire le tartre. Prudence si un traitement anticoagulant est en cours."),
  ko("ko_irm", "Imagerie et métaux", "Compatibilité avec une IRM.", "Une empreinte 3D numérique ne pose pas de problème. Code D3300, vernis 5% NaF, norme ISO 22000."),
  ko("ko_oeufs", "Conservation des œufs", "Stockage au froid.", "Le patient n’est pas concerné."),
  ko("ko_ar", "ما هو التهاب اللثة؟", "تعريف مبسط", "الالتهاب يصيب اللثة ويسبب النزيف.", { language: "ar" }),
  ko("ko_oms", "Oral health report", "Published by the WHO in Geneva.", "A dentist who reads it learns a lot.", { language: "en" }),
  ko("ko_whoever", "Choosing a dentist", "Someone who listens.", "Ask people who know; what matters is trust and scaling experience.", { language: "en" }),
]);

const ids = (query: string, extra: { limit?: number; language?: string } = {}) =>
  searchKnowledge(dataset, { query, ...extra }).data!.map((d) => d.sourceId);

describe("searchKnowledge ranking", () => {
  it("ignores accents, case and ligatures in both directions", () => {
    expect(ids("detartrage")).toEqual(["ko_detartrage"]);
    expect(ids("DÉTARTRAGE")).toEqual(["ko_detartrage"]);
    expect(ids("de\u0301tartrage")).toEqual(["ko_detartrage"]);
    expect(ids("oeuf")).toEqual(["ko_oeufs"]);
    expect(ids("œufs")).toEqual(["ko_oeufs"]);
  });

  it("matches words that are not adjacent", () => {
    expect(ids("détartrage anticoagulant")[0]).toBe("ko_detartrage");
  });

  it("returns nothing for an empty or whitespace query", () => {
    for (const query of ["", "   ", "\n\t", "?!"]) {
      const res = searchKnowledge(dataset, { query });
      expect(res.status).toBe("ok");
      expect(res.data).toEqual([]);
      expect(res.meta.total).toBe(0);
    }
  });

  it("weights the title above the summary above the body", () => {
    const d = datasetOf([
      ko("ko_body", "Autre sujet", "Autre résumé", "Parodontite parodontite parodontite parodontite, encore parodontite."),
      ko("ko_summary", "Autre sujet", "Parodontite en bref", "Autre texte"),
      ko("ko_title", "Parodontite", "Autre résumé", "Autre texte"),
    ]);
    expect(searchKnowledge(d, { query: "parodontite" }).data!.map((x) => x.sourceId)).toEqual(["ko_title", "ko_summary", "ko_body"]);
  });

  it("ranks the right object first for natural-language questions", () => {
    expect(ids("Qu'est-ce que la gingivite ?")[0]).toBe("ko_gingivite");
    expect(ids("Qu’est-ce que la gingivite ?")).not.toContain("ko_detartrage");
    expect(ids("What is the experience with scaling?")).toEqual(["ko_whoever"]);
  });

  it("does not match everything on function words alone", () => {
    expect(ids("est-ce que les")).toEqual([]);
    expect(ids("the")).toEqual([]);
  });

  it("does not return objects that share only a word present in most of the corpus", () => {
    const objects = Array.from({ length: 8 }, (_, i) => ko(`ko_${i}`, `Sujet ${"abcdefgh"[i]}`, "Pour le patient", i === 3 ? "Extraction" : "Texte"));
    const d = datasetOf(objects);
    expect(searchKnowledge(d, { query: "extraction patient" }).data!.map((x) => x.sourceId)).toEqual(["ko_3"]);
    expect(searchKnowledge(d, { query: "patient" }).meta.total).toBe(8);
  });

  it("finds exact ids, slugs, acronyms, codes and short tokens", () => {
    expect(ids("ko_gingivite")).toEqual(["ko_gingivite"]);
    expect(ids("KO_GINGIVITE")).toEqual(["ko_gingivite"]);
    expect(ids("irm")).toEqual(["ko_irm"]);
    expect(ids("3D")).toEqual(["ko_irm"]);
    expect(ids("D3300")).toEqual(["ko_irm"]);
    expect(ids("5% NaF")).toEqual(["ko_irm"]);
    expect(ids("ISO 22000")).toEqual(["ko_irm"]);
    // An upper-case acronym that is also a function word.
    expect(ids("WHO")).toEqual(["ko_oms"]);
    expect(ids("What does the WHO say?")).toEqual(["ko_oms"]);
  });

  it("treats a free-standing letter as content but an elided one as grammar", () => {
    const d = datasetOf([ko("ko_c", "Vitamine C", "s", "b"), ko("ko_d", "Vitamine D", "s", "c’est l’essentiel"), ko("ko_k", "Hépatite", "s", "Y a-t-il un risque ?")]);
    expect(searchKnowledge(d, { query: "vitamine C" }).data!.map((x) => x.sourceId)).toEqual(["ko_c", "ko_d"]);
    expect(searchKnowledge(d, { query: "C" }).data!.map((x) => x.sourceId)).toEqual(["ko_c"]);
    expect(searchKnowledge(d, { query: "l'hépatite" }).data!.map((x) => x.sourceId)).toEqual(["ko_k"]);
  });

  it("does not confuse a numeric code with a longer one", () => {
    expect(ids("D330")).toEqual([]);
    expect(ids("220")).toEqual([]);
  });

  it("keeps prefix, plural and in-word hits", () => {
    expect(ids("détartr")).toEqual(["ko_detartrage"]);
    expect(ids("implants")).toEqual(["ko_implant"]);
    expect(ids("coagulant")).toEqual(["ko_detartrage"]);
  });

  it("does not match a short word inside unrelated words", () => {
    const d = datasetOf([ko("ko_a", "Accident précédent", "Un évident incident", "x"), ko("ko_b", "Dentaire", "s", "b")]);
    expect(searchKnowledge(d, { query: "dent" }).data!.map((x) => x.sourceId)).toEqual(["ko_b"]);
  });

  it("supports Arabic, with or without the article and vowel marks", () => {
    expect(ids("اللثة")).toEqual(["ko_ar"]);
    expect(ids("لثة")).toEqual(["ko_ar"]);
    expect(ids("اللِّثَة")).toEqual(["ko_ar"]);
    expect(ids("ما هو نزيف اللثة")).toEqual(["ko_ar"]);
  });

  it("supports scripts written without spaces", () => {
    const d = datasetOf([ko("ko_ja", "歯石除去について", "説明", "歯科で歯石を取る", { language: "ja" }), ko("ko_x", "東京", "s", "b", { language: "ja" })]);
    expect(searchKnowledge(d, { query: "歯石" }).data!.map((x) => x.sourceId)).toEqual(["ko_ja"]);
  });

  it("breaks ties in dataset order and keeps total before the limit", () => {
    const d = datasetOf(["c", "a", "b"].map((s) => ko(`ko_${s}`, "Bridge", "s", "b")));
    const res = searchKnowledge(d, { query: "bridge", limit: 2 });
    expect(res.data!.map((x) => x.sourceId)).toEqual(["ko_c", "ko_a"]);
    expect(res.meta.total).toBe(3);
    expect(res.meta.count).toBe(2);
  });

  it("sees content changes made to an object after a first search", () => {
    const object = ko("ko_mut", "Bridge", "s", "b");
    const d = datasetOf([object]);
    expect(searchKnowledge(d, { query: "couronne" }).data).toEqual([]);
    object.body = "Une couronne";
    expect(searchKnowledge(d, { query: "couronne" }).data).toHaveLength(1);
  });

  it("applies the language filter", () => {
    expect(ids("dentist scaling", { language: "fr" })).toEqual([]);
  });
});
