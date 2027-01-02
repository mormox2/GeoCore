import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  buildExtractiveAnswer,
  verifyAnswerGrounding,
  contentTokens as aiContentTokens,
  significantTerms as aiSignificantTerms,
} from "@mormo_mossaab/geocore-ai";
import { DeterministicEmbeddingProvider } from "@mormo_mossaab/geocore-vector";
import { apiDatasetFixture, getAiContext, loadMarkdownKnowledge } from "@mormo_mossaab/geocore";
import {
  contentTokens,
  significantTerms,
  verifyGrounding,
  embedText,
  hybridSearch,
  validateKnowledgeMarkdown,
} from "../engine.js";

describe("GeoCore Visual Studio Web Application", () => {
  const studioDir = path.resolve(__dirname, "..");

  it("contains valid index.html with all required studio tabs including Live Vector Chat", () => {
    const html = fs.readFileSync(path.join(studioDir, "index.html"), "utf-8");
    expect(html).toContain("GeoCore Studio");
    expect(html).toContain('data-tab="graph"');
    expect(html).toContain('data-tab="editor"');
    expect(html).toContain('data-tab="chat"');
    expect(html).toContain('data-tab="rag"');
    expect(html).toContain('data-tab="health"');
    expect(html).toContain('id="graphCanvas"');
    expect(html).toContain('id="markdownEditor"');
    expect(html).toContain('id="chatInput"');
    expect(html).toContain('id="vectorInspectorContent"');
  });

  it("contains curated CSS design system with chat and vector inspector styles", () => {
    const css = fs.readFileSync(path.join(studioDir, "styles.css"), "utf-8");
    expect(css).toContain("--bg-dark");
    expect(css).toContain("--accent-cyan");
    expect(css).toContain("--bg-card");
    expect(css).toContain(".glass-panel");
    expect(css).toContain(".chat-layout");
    expect(css).toContain(".vector-inspector");
    expect(css).toContain(".chat-bubble");
  });

  it("contains the JavaScript app wired to the studio engine", () => {
    const js = fs.readFileSync(path.join(studioDir, "app.js"), "utf-8");
    expect(js).toContain("DATASETS");
    expect(js).toContain("rtimidental");
    expect(js).toContain("dawajinpro");
    expect(js).toContain("renderGraph");
    expect(js).toContain("runLiveValidation");
    expect(js).toContain("setupLiveChat");
    expect(js).toContain("calculateGrounding");
    expect(js).toContain('from "./engine.js"');
    // No fixed scores may be displayed: every score comes from the engine.
    expect(js).not.toMatch(/groundingScore:\s*\d/);
    expect(js).not.toContain("85%");
  });

  describe("engine parity with the GeoCore packages", () => {
    const samples = [
      "Le détartrage n'abîme pas les dents lorsqu'il est réalisé par un dentiste.",
      "Professional dental scaling does not damage healthy enamel.",
      "Comment gérer les créances clients et les plateaux d'œufs ?",
      "Contre-indications : anti-inflammatoires, vitamine B12, 16 ans, l'os fait-il mal ?",
      "يجب تناول الأسبرين كل يوم. ٥٠٠ مغ",
      "Принимайте аспирин. 毎日アスピリン。",
    ];

    it("tokenises exactly like geocore-ai", () => {
      for (const text of samples) {
        expect(contentTokens(text)).toEqual(aiContentTokens(text));
        expect(significantTerms(text)).toEqual(aiSignificantTerms(text));
      }
    });

    it("embeds exactly like DeterministicEmbeddingProvider", async () => {
      const provider = new DeterministicEmbeddingProvider(64);
      for (const text of samples) {
        const expected = await provider.embedText(text);
        embedText(text).forEach((v: number, i: number) => expect(v).toBeCloseTo(expected[i], 12));
      }
    });

    const fixture = getAiContext(apiDatasetFixture, { objectId: "ko_detartrage_abime_dents" }).data!;
    const clinical = {
      ...fixture,
      object: {
        ...fixture.object,
        body: "# Indications\n\nLe détartrage est conseillé, 2 * 3 séances.\n\n## Contre-indications\n\n- Patient sous **anticoagulant**\n- Poche > 5 mm\n\n| Dose | Durée |\n| --- | --- |\n| 500 mg/j | 7 jours |",
      },
    };

    it.each([
      ["the fixture", fixture],
      ["a clinical Markdown body", clinical],
    ])("scores grounding exactly like verifyAnswerGrounding on %s", (_, ctx) => {
      const evidence = {
        texts: [
          ctx.object.title,
          ctx.object.summary,
          ctx.object.body,
          ...ctx.entities.flatMap((e) => [e.canonicalName, e.definition, ...(e.aliases ?? [])]),
          ...ctx.citations.flatMap((c) => [c.quote ?? "", c.paraphrase ?? ""]),
          ...ctx.sources.flatMap((s) => [s.title, s.publisher ?? "", ...(s.authors ?? [])]),
        ],
        entities: ctx.entities.map((e) => ({ id: e.id, label: e.canonicalName })),
      };
      for (const answer of [
        ctx.object.body,
        ctx.object.body + " Le détartrage guérit définitivement le cancer.",
        "Les fusées de la NASA utilisent de l'hydrogène liquide.",
        "Le détartrage est conseillé. 500 mg/j.",
        "Le détartrage est conseillé. 500 mg/kg.",
        "Le détartrage est conseillé. يجب تناول الأسبرين كل يوم.",
        "Donc. Le détartrage est conseillé [1].\n\n1. Poche > 5 mm\n2. Poche < 5 mm\n> 5 mm",
        "Contre-indications : Patient sous anticoagulant ; Poche > 5 mm […] VIH.",
      ]) {
        const expected = verifyAnswerGrounding(answer, ctx);
        const actual = verifyGrounding(answer, evidence);
        expect(actual.score).toBe(expected.score);
        expect(actual.hallucinationRisk).toBe(expected.hallucinationRisk);
        expect(actual.unsupportedClaims).toEqual(expected.unsupportedClaims);
      }
    });
  });

  it("applies the coverage rule of buildExtractiveAnswer", () => {
    const ctx = getAiContext(apiDatasetFixture, { objectId: "ko_detartrage_abime_dents" }).data!;
    const { id, title, summary } = ctx.object;
    const bare = { ...ctx, object: { ...ctx.object, body: "" }, entities: [] };
    for (const [question, covered] of [
      ["Le détartrage abîme-t-il les dents ?", true],
      ["C'est quoi un détartrage ?", true],
      ["Quel est le prix d'un détartrage ?", false],
      ["Puis-je prendre de l'aspirine avant un détartrage ?", false],
      ["Le détartrage fait-il mal ?", false],
    ] as const) {
      const [top] = hybridSearch(question, [{ id, title, summary }]);
      expect(top.coversQuestion).toBe(covered);
      const { matchedQueryTerms, unmatchedQueryTerms } = buildExtractiveAnswer(question, bare);
      expect(top.matchedQueryTerms).toBe(matchedQueryTerms);
      expect(unmatchedQueryTerms.length === 0).toBe(covered);
    }
  });

  it("proposes preset questions that the demo dataset can answer", () => {
    const html = fs.readFileSync(path.join(studioDir, "index.html"), "utf-8");
    const app = fs.readFileSync(path.join(studioDir, "app.js"), "utf-8");
    const presets = [...html.matchAll(/data-query="([^"]+)"/g)].map((m) => m[1]);
    // The first dataset is the one shown when the Studio opens.
    const objects = [...app.slice(0, app.indexOf("entities:")).matchAll(/id: "(ko_\w+)", title: "([^"]+)".*?summary: "([^"]+)"/g)].map(
      ([, id, title, summary]) => ({ id, title, summary })
    );
    expect(presets.length).toBeGreaterThan(0);
    expect(objects.length).toBeGreaterThan(0);
    for (const question of presets) {
      const answering = hybridSearch(question, objects).filter((r) => r.coversQuestion);
      expect(answering.length, question).toBeGreaterThan(0);
    }
  });

  describe("engine behaviour", () => {
    const objects = [
      { id: "ko_a", title: "Le détartrage abîme-t-il les dents ?", summary: "Non, le détartrage n'abîme pas l'émail." },
      { id: "ko_b", title: "Gestion des créances clients", summary: "Suivi des impayés et relances." },
    ];

    it("ranks the relevant object first and reports real lexical matches", () => {
      const [top] = hybridSearch("Est-ce que le détartrage abîme l'émail ?", objects);
      expect(top.objectId).toBe("ko_a");
      expect(top.matchedQueryTerms).toBeGreaterThan(0);
      expect(hybridSearch("capitale de la France", objects).every((r) => r.matchedQueryTerms === 0)).toBe(true);
    });

    it("validates editor frontmatter instead of always passing", () => {
      const dataset = { name: "d", entities: [{ id: "entity_scaling" }], citations: [] };
      const valid = `---
id: "ko_a"
slug: "a"
title: "A"
summary: "S"
language: "fr"
status: "published"
version: "1"
author: "x"
createdAt: "2026-01-01"
updatedAt: "2026-01-01"
entities:
  - "entity_scaling"
---
Corps.`;
      expect(validateKnowledgeMarkdown(valid, dataset).every((s) => s.status === "passed")).toBe(true);

      const broken = valid.replace('status: "published"', 'status: "live"').replace('slug: "a"', 'slug: "A B"').replace('"entity_scaling"\n---', '"entity_unknown"\n---');
      const byName = Object.fromEntries(validateKnowledgeMarkdown(broken, dataset).map((s) => [s.name, s.status]));
      expect(byName["Statut & visibilité"]).toBe("error");
      expect(byName["Slug"]).toBe("error");
      expect(byName["Références"]).toBe("warning");
      expect(validateKnowledgeMarkdown("pas de frontmatter", dataset)[0].status).toBe("error");
    });
  });

  describe("status and visibility stage, compared with the real loader", () => {
    const FIELD_CODES = ["GC_LOADER_FIELD_INEFFECTIVE", "GC_LOADER_FIELD_MISSPELLED"];
    const base = {
      id: "ko_a",
      slug: "a",
      title: "T",
      summary: "S",
      language: "fr",
      status: "published",
      version: "1.0.0",
      author: "x",
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    };
    const document = (extra: string, fields: Partial<typeof base> = base) =>
      `---\n${Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join("\n")}\n${extra}\n---\nCorps.`;

    const studioStage = (content: string) => {
      const stages = validateKnowledgeMarkdown(content, { name: "d", entities: [], citations: [] });
      return stages.find((s) => s.name === "Statut & visibilité")!;
    };
    const loaderErrors = (content: string) =>
      loadMarkdownKnowledge({ type: "markdown", content }).diagnostics.filter((d) => FIELD_CODES.includes(d.code));

    /** The Studio must refuse exactly what the loader refuses, and name the same fields. */
    const expectSameVerdict = (content: string) => {
      const errors = loaderErrors(content);
      const stage = studioStage(content);
      expect(stage.status, `${content}\n${stage.msg}`).toBe(errors.length > 0 ? "error" : "passed");
      for (const { field, message } of errors) {
        expect(stage.msg).toContain(`« ${field} »`);
        const replacement = /use '([^']+)'/.exec(message)?.[1];
        if (replacement) expect(stage.msg).toContain(`« ${replacement} »`);
      }
      return errors.length;
    };

    // Read from the loader's source, so that a name added there without its Studio
    // counterpart fails here.
    const loaderSource = fs.readFileSync(path.join(studioDir, "../../packages/geocore/src/loader/field-names.ts"), "utf-8");
    const listOf = (constant: string) => new RegExp(`const ${constant} = new Map[^]*?\\n\\]\\);`).exec(loaderSource)![0];
    const namesIn = (list: string) => [...list.matchAll(/\["([a-z]+)", \{ hidesWhen:/g)].map((m) => m[1]);
    const ineffectiveNames = namesIn(listOf("INEFFECTIVE_FIELDS"));
    // Only read in media files, which the Studio does not edit.
    const mediaOnlyNames = namesIn(listOf("MEDIA_INEFFECTIVE_FIELDS"));
    const exposureNames = [...loaderSource.matchAll(/\{ name: "([a-z]+)", tolerance: \d \}/g)].map((m) => m[1]);

    it("finds the names in the loader's source", () => {
      expect(ineffectiveNames).toEqual(expect.arrayContaining(["draft", "private", "visible"]));
      expect(mediaOnlyNames).toContain("confidential");
      expect(ineffectiveNames.length + mediaOnlyNames.length).toBe(loaderSource.match(/hidesWhen: (true|false)/g)!.length);
      expect(exposureNames).toEqual(["visibility", "status"]);
    });

    it("refuses 'private: true' and 'visiblity: private' and names the right field", () => {
      expect(studioStage(document("private: true"))).toMatchObject({ status: "error", msg: expect.stringContaining("« visibility: private »") });
      expect(studioStage(document("draft: true"))).toMatchObject({ status: "error", msg: expect.stringContaining("« status: draft »") });
      expect(studioStage(document("visiblity: private"))).toMatchObject({ status: "error", msg: expect.stringContaining("« visibility: private »") });
      const { status: _status, ...withoutStatus } = base;
      expect(studioStage(document("statut: draft", withoutStatus))).toMatchObject({ status: "error", msg: expect.stringContaining("« status: draft »") });
    });

    it("accepts the names that only matter in a media file, like the loader", () => {
      for (const name of mediaOnlyNames) {
        expect(expectSameVerdict(document(`${name}: true`)), name).toBe(0);
        expect(expectSameVerdict(document(`metadata:\n  ${name}: true`)), name).toBe(0);
      }
    });

    it("accepts 'draft: false' and the like", () => {
      for (const line of ["draft: false", "private: non", "hidden: \"no\"", "public: true", "published: yes", "draft: false # à relire"]) {
        expect(studioStage(document(line)), line).toMatchObject({ status: "passed" });
      }
    });

    it.each(ineffectiveNames)("gives the loader's verdict on '%s', whatever its value and place", (name) => {
      const values = ["true", "false", "yes", "no", "on", "off", "1", "0", "oui", "Non", "TRUE", '"true"', "'false'", "", "2027-01-01", "true # note", "false # note", "# note", "[false]"];
      const names = [name, name.toUpperCase(), `is_${name}`, `is${name[0].toUpperCase()}${name.slice(1)}`, `"${name}"`];
      let refused = 0;
      for (const key of names) {
        for (const value of values) {
          refused += expectSameVerdict(document(`${key}: ${value}`));
          refused += expectSameVerdict(document(`metadata:\n  ${key}: ${value}`));
          refused += expectSameVerdict(document(`seo:\n  title: x\n  ${key}: ${value}`));
        }
      }
      expect(refused).toBeGreaterThan(0);
    });

    it.each(exposureNames)("gives the loader's verdict on every one-letter mistake in '%s'", (name) => {
      const variants = new Set<string>([name, name.toUpperCase(), `${name}s`, `is_${name}`, `my-${name}`, `x${name}yz`, name.slice(0, 4), name.slice(2)]);
      for (let i = 0; i < name.length; i++) {
        variants.add(name.slice(0, i) + name.slice(i + 1));
        variants.add(`${name.slice(0, i)}x${name.slice(i)}`);
        variants.add(`${name.slice(0, i)}x${name.slice(i + 1)}`);
        variants.add(name.slice(0, i) + (name[i + 1] ?? "") + name[i] + name.slice(i + 2));
        variants.add(`${name.slice(0, i)}xx${name.slice(i + 2)}`);
      }
      const { [name as "status"]: _removed, ...others } = base;
      const value = name === "status" ? "published" : "private";
      let refused = 0;
      for (const key of variants) {
        if (key !== name) refused += expectSameVerdict(document(`${key}: ${value}`));
        for (const block of ["metadata", "seo", "ai", "technical"]) {
          refused += expectSameVerdict(document(`${block}:\n  ${key}: ${value}`));
        }
      }
      expect(refused).toBeGreaterThan(variants.size);
      expect(studioStage(document(`${name}: ${value}`, others)).status).toBe("passed");
    });

    it.each([
      ["accents", "publié: false"],
      ["accents", "privé: oui"],
      ["accents", "visibilité: private"],
      ["no space after the colon", "private:true"],
      ["a map as the value", "private:\n  reason: x"],
      ["a list as the value", "draft:\n  - false"],
      ["an unindented list as the value", "draft:\n- false"],
      ["a block inside metadata", "metadata:\n  seo:\n    hidden: true"],
      ["the line after a block", "seo:\n  title: x\nprivate: true"],
      ["several fields", "private: true\nvisiblity: private\nseo:\n  draft: true"],
      ["custom metadata", "metadata:\n  internal:\n    ref: A1\n  published: 2024-01-01"],
      ["a custom block, which the loader does not look into", "metadata:\n  custom:\n    hidden: true"],
      ["a map inside a list", "faqItems:\n  - question: x\n    hidden: true"],
      ["a map inside a list", "faqItems:\n  - hidden: true\n    question: x"],
      ["a comment", "# private: true"],
      ["a text that holds the words", "tags: private, draft\ntopics:\n  - \"private: true\""],
      ["an unrelated unknown field", "sumary: x"],
      ["the known fields", "visibility: public\ntype: faq\nreviewer: r\nowner: o\npublishedAt: 2026-01-01\nreviewedAt: 2026-01-01\narchivedAt: 2026-01-01\ncanonicalUrl: https://x.tn/a#b\ntrustLevel: medical\nfreshness: stable\naliases: [a]\ntranslations:\n  en: ko_en\nseo:\n  title: a\n  keywords: a, b\nai:\n  keyTakeaways:\n    - a\ntechnical:\n  validationStatus: ok\n  indexingStatus: ok"],
      ["the metadata fields", "metadata:\n  status: published\n  visibility: private"],
    ])("gives the loader's verdict on %s (%j)", (_label, extra) => {
      expectSameVerdict(document(extra));
    });

    it("refuses a status or visibility in metadata that the top level overrides, as the loader does", () => {
      const { status: _status, ...withoutStatus } = base;
      let refused = 0;
      for (const status of ["published", "draft", "review"]) {
        for (const visibility of ["", "visibility: public\n", "visibility: private\n"]) {
          for (const line of ["status: draft", "status: published", "status:", "visibility: private", "visibility: public", "visibility:"]) {
            refused += expectSameVerdict(document(`status: ${status}\n${visibility}metadata:\n  ${line}`, withoutStatus));
          }
        }
      }
      expect(refused).toBeGreaterThan(0);

      expect(studioStage(document("metadata:\n  status: draft"))).toMatchObject({ status: "error", msg: expect.stringContaining("« status: draft »") });
      expect(studioStage(document("visibility: public\nmetadata:\n  visibility: private"))).toMatchObject({
        status: "error",
        msg: expect.stringContaining("« visibility: private »"),
      });
      expect(studioStage(document("metadata:\n  visibility: private")).status).toBe("passed");
    });

    it.each(["rtimidental", "dawajinpro"])("accepts the %s example, as the loader does", (name) => {
      const dir = path.join(studioDir, "../../examples", name, "knowledge/objects");
      const files = fs.readdirSync(dir).filter((file) => file.endsWith(".md"));
      expect(files.length).toBeGreaterThan(0);
      for (const file of files) expect(expectSameVerdict(fs.readFileSync(path.join(dir, file), "utf-8"))).toBe(0);
    });
  });
});
