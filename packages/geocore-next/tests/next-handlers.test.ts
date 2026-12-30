import { describe, it, expect } from "vitest";
import {
  handleLlmsTxt,
  handleLlmsFullTxt,
  handleSitemapXml,
  handleSearchApi,
  handleContextApi,
} from "../src/handlers/route-handler.js";
import { formatJsonLdScript, renderJsonLdTag } from "../src/components/json-ld.js";
import { generateJsonLd, rtimidentalFixture } from "@mormo_mossaab/geocore";
import { createCitationBadgeData, renderCitationBadgeHtml } from "../src/components/citation-badge.js";
import { renderMediaFigureHtml } from "../src/components/media-view.js";
import {
  apiDatasetFixture,
  scalingCitation,
  whoOralHealthSource,
  scalingBeforeAfterMedia,
} from "../../geocore/src/index.js";

describe("Next.js Route Handlers", () => {
  it("handleLlmsTxt returns a plain text response", async () => {
    const res = handleLlmsTxt(apiDatasetFixture, { siteUrl: "https://rtimidental.tn" });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/plain");
    const text = await res.text();
    expect(text).toContain("# API Test Dataset");
  });

  it("handleLlmsFullTxt returns full documentation", async () => {
    const res = handleLlmsFullTxt(apiDatasetFixture, { siteUrl: "https://rtimidental.tn" });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("# API Test Dataset");
  });

  it("handleSitemapXml returns valid XML", async () => {
    const res = handleSitemapXml(apiDatasetFixture, { siteUrl: "https://rtimidental.tn" });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("application/xml");
    const xml = await res.text();
    expect(xml).toContain("<urlset");
  });

  it("handleSearchApi returns JSON search results", async () => {
    const res = handleSearchApi(apiDatasetFixture, "détartrage");
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("ok");
    expect(json.data.length).toBeGreaterThan(0);
  });

  it("handleContextApi returns AI context bundle", async () => {
    const res = handleContextApi(apiDatasetFixture, "ko_detartrage_abime_dents");
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("ok");
    expect(json.data.object.id).toBe("ko_detartrage_abime_dents");
  });

  it("handleContextApi answers 404 for drafts as for missing objects", async () => {
    const hidden = handleContextApi(apiDatasetFixture, "ko_draft_internal_note");
    const missing = handleContextApi(apiDatasetFixture, "ko_does_not_exist");
    expect(hidden.status).toBe(404);
    expect(missing.status).toBe(404);
    const body = await hidden.json();
    expect(body.status).toBe("not-found");
    expect(JSON.stringify(body)).not.toContain("confidentielle");
  });

  it("handleContextApi answers private objects exactly like missing ones", async () => {
    const id = rtimidentalFixture.id;
    const withVisibility = (visibility: "internal" | "private" | "hidden") => ({
      ...apiDatasetFixture,
      objects: apiDatasetFixture.objects.map((o) => (o.id === id ? { ...o, visibility } : o)),
    });
    const without = { ...apiDatasetFixture, objects: apiDatasetFixture.objects.filter((o) => o.id !== id) };
    const read = async (dataset: typeof apiDatasetFixture) => {
      const res = handleContextApi(dataset, id);
      const body = await res.json();
      return { status: res.status, body: { ...body, meta: { ...body.meta, generatedAt: "" } } };
    };

    const missing = await read(without);
    expect(missing.status).toBe(404);
    for (const visibility of ["internal", "private", "hidden"] as const) {
      expect(await read(withVisibility(visibility))).toEqual(missing);
    }
  });

  it("handleSearchApi answers 400 for a missing, blank or too long query", async () => {
    for (const query of [null, undefined, "", "   ", "a".repeat(501)]) {
      const res = handleSearchApi(apiDatasetFixture, query);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.status).toBe("error");
      expect(body.data).toBeUndefined();
    }
    expect(handleSearchApi(apiDatasetFixture, "a".repeat(500)).status).toBe(200);
  });

  it("handleSearchApi answers 400 for an invalid limit", () => {
    for (const limit of [-1, 1.5, Number.NaN]) {
      expect(handleSearchApi(apiDatasetFixture, "détartrage", { limit }).status).toBe(400);
    }
    expect(handleSearchApi(apiDatasetFixture, "détartrage", { limit: 0 }).status).toBe(200);
  });
});

describe("Next.js Components Helpers", () => {
  it("formatJsonLdScript sanitizes against script injection", () => {
    const schema = { "@type": "Article", headline: "</script><script>alert(1)</script>" };
    const formatted = formatJsonLdScript(schema);
    expect(formatted).not.toContain("</script>");
    expect(formatted).toContain("\\u003c/script\\u003e");
  });

  it("renderJsonLdTag wraps in script tag", () => {
    const tag = renderJsonLdTag({ "@type": "Article" });
    expect(tag).toContain('<script type="application/ld+json">');
    expect(tag).toContain("</script>");
  });

  it("createCitationBadgeData generates UI badge data", () => {
    const data = createCitationBadgeData(scalingCitation, whoOralHealthSource);
    expect(data.isAuthoritative).toBe(true);
    expect(data.badgeLabel).toContain("Authoritative");
    expect(data.sourceText).toContain("WHO Oral Health");
  });

  it("renderCitationBadgeHtml produces accessible markup", () => {
    const html = renderCitationBadgeHtml(scalingCitation, whoOralHealthSource);
    expect(html).toContain('class="geocore-citation-badge"');
    expect(html).toContain('href="https://www.who.int');
  });

  it("renderMediaFigureHtml produces figure markup with caption", () => {
    const html = renderMediaFigureHtml(scalingBeforeAfterMedia);
    expect(html).toContain('<figure class="geocore-media-figure"');
    expect(html).toContain("<img");
    expect(html).toContain("<figcaption>");
  });

  it("renderCitationBadgeHtml escapes source text and drops javascript: links", () => {
    const html = renderCitationBadgeHtml(scalingCitation, {
      ...whoOralHealthSource,
      url: "javascript:alert(1)",
      title: "<img src=x onerror=alert(1)>",
    });
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  it("renderMediaFigureHtml escapes captions and attributes", () => {
    const html = renderMediaFigureHtml({
      ...scalingBeforeAfterMedia,
      canonicalUrl: undefined,
      source: '" onerror="alert(1)',
      caption: "<script>alert(1)</script>",
    });
    expect(html).not.toContain("<script>");
    expect(html).not.toContain('" onerror="');
  });

  it("renderJsonLdTag embeds only the JSON-LD document of a generateJsonLd output", () => {
    const output = generateJsonLd({ object: rtimidentalFixture, siteUrl: "https://rtimidental.tn" });
    const tag = renderJsonLdTag(output);
    const json = JSON.parse(tag.replace(/^<script[^>]*>/, "").replace(/<\/script>$/, ""));
    expect(json["@context"]).toBe("https://schema.org");
    expect(json["@type"]).toBe(output.schemaType);
    expect(json).not.toHaveProperty("diagnostics");
    expect(json).not.toHaveProperty("sourceId");
  });
});
