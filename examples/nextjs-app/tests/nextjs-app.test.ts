import { afterEach, describe, it, expect } from "vitest";
import { generateMetadata, default as KnowledgePage } from "../src/app/[lang]/[slug]/page.js";
import { GET } from "../src/app/api/geocore/[...route]/route.js";
import { POST as ChatPost } from "../src/app/api/chat/route.js";
import { formatChatWidgetResponse } from "../src/components/chat-widget.js";
import { fetchWidgetAnswer } from "@mormo_mossaab/geocore";
import { appDataset } from "../src/data/dataset.js";
import { default as RootLayout, renderRootLayoutHtml, getVercelAnalyticsSnippet } from "../src/app/layout.js";

describe("Next.js 14+ App Router Reference Application", () => {
  describe("Dynamic Knowledge Page & Metadata", () => {
    it("generates rich Next.js Metadata for knowledge object", async () => {
      const metadata = await generateMetadata({
        params: { lang: "fr", slug: "detartrage-abime-t-il-les-dents" },
      });

      expect(metadata.title).toBe("Le détartrage abîme-t-il les dents ?");
      expect(metadata.description).toContain("Réponse claire sur les effets du détartrage");
      expect(metadata.openGraph?.title).toBe("Le détartrage abîme-t-il les dents ?");
      expect(metadata.openGraph?.url).toBe("https://rtimidental.tn/detartrage-abime-t-il-les-dents");
      expect(metadata.alternates?.canonical).toBe("https://rtimidental.tn/detartrage-abime-t-il-les-dents");
    });

    it("renders page with JSON-LD Schema, Citations and Media views", async () => {
      const pageResult = await KnowledgePage({
        params: { lang: "fr", slug: "detartrage-abime-t-il-les-dents" },
      });

      expect(pageResult.status).toBe(200);
      expect(pageResult.title).toBe("Le détartrage abîme-t-il les dents ?");
      expect(pageResult.jsonLdHtml).toContain('<script type="application/ld+json"');
      expect(pageResult.jsonLdHtml).toContain("MedicalWebPage");
      expect(pageResult.citationBadges.length).toBeGreaterThan(0);
      expect(pageResult.citationBadges[0]).toContain("WHO");
      expect(pageResult.mediaViews.length).toBeGreaterThan(0);
      expect(pageResult.mediaViews[0]).toContain("<figure");
    });

    it("returns 404 status when knowledge object slug is invalid", async () => {
      const pageResult = await KnowledgePage({
        params: { lang: "fr", slug: "unknown-slug-xyz" },
      });
      expect(pageResult.status).toBe(404);
    });
  });

  describe("Knowledge Page visibility", () => {
    const lang = "fr";
    const published = appDataset.objects[0];
    const original = { ...appDataset };
    afterEach(() => {
      Object.assign(appDataset, original);
    });

    it("answers non-public objects exactly like missing ones", async () => {
      const missing = { params: { lang, slug: "unknown-slug-xyz" } };
      const missingPage = await KnowledgePage(missing);
      const missingMetadata = await generateMetadata(missing);

      const restricted = [
        { status: "draft" as const },
        { status: "archived" as const },
        { visibility: "internal" as const },
        { visibility: "private" as const },
        { visibility: "hidden" as const },
      ];
      for (const overrides of restricted) {
        appDataset.objects = [{ ...published, id: "ko_restricted", slug: "restricted", ...overrides }];
        const params = { lang, slug: "restricted" };
        expect(await KnowledgePage({ params })).toEqual(missingPage);
        expect(await generateMetadata({ params })).toEqual(missingMetadata);
      }
    });

    it("serves the public object when a draft shares its slug", async () => {
      appDataset.objects = [{ ...published, id: "ko_draft", title: "Brouillon", status: "draft" }, published];
      const params = { lang, slug: published.slug };
      expect((await KnowledgePage({ params })).title).toBe(published.title);
      expect((await generateMetadata({ params })).title).toBe(published.title);
    });

    it("shows only active citations, public sources and public media", async () => {
      const [citation] = original.citations;
      const [source] = original.sources;
      const [media] = original.media;
      appDataset.sources = [
        source,
        { ...source, id: "src_private", title: "SECRET source privée", visibility: "private" },
        { ...source, id: "src_internal", title: "SECRET source interne", visibility: "internal" },
      ];
      appDataset.citations = [
        citation,
        { ...citation, id: "cit_draft", status: "draft" },
        { ...citation, id: "cit_removed", status: "removed" },
        { ...citation, id: "cit_private", sourceId: "src_private", url: "https://secret.example/1" },
        { ...citation, id: "cit_internal", sourceId: "src_internal", url: "https://secret.example/2" },
      ];
      appDataset.media = [
        media,
        { ...media, id: "med_draft", title: "SECRET média", altText: "SECRET média", status: "draft" },
        { ...media, id: "med_private", title: "SECRET média", altText: "SECRET média", visibility: "private" },
      ];

      const page = await KnowledgePage({ params: { lang, slug: published.slug } });
      expect(page.citationBadges).toHaveLength(1);
      expect(page.mediaViews).toHaveLength(1);
      expect(JSON.stringify(page)).not.toMatch(/SECRET|secret\.example/);
    });

    it("embeds a Schema.org document, not the raw knowledge object", async () => {
      const page = await KnowledgePage({ params: { lang, slug: published.slug } });
      const jsonLd = JSON.parse(page.jsonLdHtml!.replace(/^<script[^>]*>/, "").replace(/<\/script>$/, ""));
      expect(jsonLd).toMatchObject({
        "@context": "https://schema.org",
        "@type": "MedicalWebPage",
        headline: published.title,
        citation: [{
          "@type": "CreativeWork",
          name: "World Health Organization (WHO) — Oral Health Programme",
          url: "https://www.who.int/news-room/fact-sheets/detail/oral-health",
        }],
      });
      for (const key of ["object", "id", "status", "version", "body", "siteUrl"]) expect(jsonLd).not.toHaveProperty(key);
    });
  });

  describe("Universal Catch-All Route Handlers", () => {
    it("handles /api/geocore/llms.txt", async () => {
      const req = new Request("https://rtimidental.tn/api/geocore/llms.txt");
      const res = await GET(req, { params: { route: ["llms.txt"] } });
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toContain("# GeoCore Next.js Reference Knowledge Platform");
    });

    it("handles /api/geocore/sitemap.xml", async () => {
      const req = new Request("https://rtimidental.tn/api/geocore/sitemap.xml");
      const res = await GET(req, { params: { route: ["sitemap.xml"] } });
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("application/xml");
      const xml = await res.text();
      expect(xml).toContain("<urlset");
    });

    it("handles /api/geocore/search?q=détartrage", async () => {
      const req = new Request("https://rtimidental.tn/api/geocore/search?q=détartrage");
      const res = await GET(req, { params: { route: ["search"] } });
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.status).toBe("ok");
      expect(data.data.length).toBeGreaterThan(0);
    });

    it("serves grounded answers to the embeddable widget on /api/geocore/answer", async () => {
      // Route the widget's fetch calls straight into the catch-all handler.
      const fetchImpl = (async (input: string | URL | Request) => {
        const url = new URL(String(input), "https://rtimidental.tn");
        const route = url.pathname.replace("/api/geocore/", "").split("/");
        return GET(new Request(url), { params: { route } });
      }) as typeof fetch;

      const answer = await fetchWidgetAnswer("/api/geocore", "Le détartrage abîme-t-il les dents ?", { fetchImpl });
      expect(answer.kind).toBe("answer");
      if (answer.kind === "answer") {
        expect(answer.data.objectId).toBe("ko_detartrage_abime_dents");
        expect(answer.data.grounding.isGrounded).toBe(true);
      }

      const unrelated = await fetchWidgetAnswer("/api/geocore", "Quelle est la capitale de la France ?", { fetchImpl });
      expect(unrelated.kind).toBe("no-answer");
    });

    it("handles /api/geocore/context/:id", async () => {
      const req = new Request("https://rtimidental.tn/api/geocore/context/ko_detartrage_abime_dents");
      const res = await GET(req, { params: { route: ["context", "ko_detartrage_abime_dents"] } });
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.status).toBe("ok");
      expect(data.data.object.id).toBe("ko_detartrage_abime_dents");
    });
  });

  describe("RAG Chatbot API & Widget", () => {
    it("POST /api/chat generates grounded response with citations and risk score", async () => {
      const req = new Request("https://rtimidental.tn/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: "Est-ce que le détartrage abîme l'émail dentaire ?",
          objectId: "ko_detartrage_abime_dents",
        }),
      });

      const res = await ChatPost(req);
      expect(res.status).toBe(200);
      const data = await res.json();

      // The answer is taken from the certified knowledge object, never invented.
      expect(data.answer).toContain("le détartrage n'abîme pas les dents");
      expect(data.groundingScore).toBeGreaterThanOrEqual(0.7);
      expect(data.hallucinationRisk).toBe("low");
      expect(data.sourcesCited.length).toBeGreaterThan(0);
      expect(data.sourcesCited[0].title).toContain("World Health Organization");
    });

    it("POST /api/chat does not fall back to an unrelated canned answer", async () => {
      const req = new Request("https://rtimidental.tn/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "" }),
      });
      const res = await ChatPost(req);
      expect(res.status).toBe(404);
    });

    it("escapes answers and source links in the chat widget", () => {
      const html = formatChatWidgetResponse({
        answer: "<img src=x onerror=alert(1)>",
        matchedObjectId: "x",
        groundingScore: 0.5,
        hallucinationRisk: "medium",
        groundedEntities: [],
        sourcesCited: [{ title: "<b>t</b>", trustLevel: "unknown", url: "javascript:alert(1)" }],
        promptContextPreview: "...",
      });
      expect(html).not.toContain("<img");
      expect(html).not.toContain("javascript:");
      expect(html).not.toContain("<b>t</b>");
    });

    it("formats chat widget response bubble with HTML and trust badges", () => {
      const html = formatChatWidgetResponse({
        answer: "Le détartrage protège les gencives.",
        groundingScore: 0.95,
        hallucinationRisk: "low",
        groundedEntities: ["Détartrage", "Tartre"],
        sourcesCited: [{ title: "OMS Rapport", trustLevel: "authoritative", url: "https://who.int" }],
        promptContextPreview: "...",
      });

      expect(html).toContain("geocore-chat-bubble");
      expect(html).toContain("Score d'ancrage : <strong>95%</strong>");
      expect(html).toContain("Risque: LOW");
      expect(html).toContain("OMS Rapport");
    });
  });

  describe("Root Layout & Vercel Analytics Integration", () => {
    it("renders root layout with Vercel Analytics snippet enabled by default", async () => {
      const layout = await RootLayout({
        params: { lang: "fr" },
        children: "<div>Test Page Content</div>",
      });

      expect(layout.lang).toBe("fr");
      expect(layout.hasAnalytics).toBe(true);
      expect(layout.analyticsScript).toContain("window.va");
      expect(layout.analyticsScript).toContain("/_vercel/insights/script.js");
      expect(layout.children).toBe("<div>Test Page Content</div>");
    });

    it("generates complete HTML document with analytics tag", () => {
      const html = renderRootLayoutHtml({
        lang: "fr",
        title: "RTimi Dental — GeoCore",
        bodyContent: "<main>Hello World</main>",
        includeAnalytics: true,
      });

      expect(html).toContain('<html lang="fr">');
      expect(html).toContain("<title>RTimi Dental — GeoCore</title>");
      expect(html).toContain("/_vercel/insights/script.js");
      expect(html).toContain("<main>Hello World</main>");
    });

    it("allows disabling analytics for local or preview mode", () => {
      const html = renderRootLayoutHtml({
        includeAnalytics: false,
      });

      expect(html).not.toContain("/_vercel/insights/script.js");
    });

    it("provides the canonical Vercel Analytics snippet", () => {
      const snippet = getVercelAnalyticsSnippet();
      expect(snippet).toContain("window.va");
      expect(snippet).toContain("/_vercel/insights/script.js");
    });
  });
});
