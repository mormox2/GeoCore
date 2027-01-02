import { describe, it, expect } from "vitest";
import { generateNextMetadata } from "../src/metadata/next-metadata.js";
import { apiDatasetFixture, rtimidentalFixture } from "../../geocore/src/index.js";

describe("Next.js Metadata Generator", () => {
  it("generates complete Next.js App Router metadata for a published object", () => {
    const metadata = generateNextMetadata(rtimidentalFixture, apiDatasetFixture, {
      siteName: "RTimi Dental",
      fallbackSiteUrl: "https://rtimidental.tn",
    });

    expect(metadata.title).toBe("Le détartrage abîme-t-il les dents ?");
    expect(metadata.description).toContain("Réponse claire");
    expect(metadata.openGraph?.siteName).toBe("RTimi Dental");
    expect(metadata.openGraph?.type).toBe("article");
    expect(metadata.robots?.index).toBe(true);
    expect(metadata.robots?.follow).toBe(true);
    expect(metadata.authors?.[0].name).toBe("author_dr_mossaab_rtimi");
  });

  it("sets robots index=false for non-published objects", () => {
    const draftObject = {
      ...rtimidentalFixture,
      status: "draft" as const,
    };
    const metadata = generateNextMetadata(draftObject, apiDatasetFixture);
    expect(metadata.robots?.index).toBe(false);
    expect(metadata.robots?.follow).toBe(false);
  });

  it("populates OpenGraph images from attached media in dataset", () => {
    const metadata = generateNextMetadata(rtimidentalFixture, apiDatasetFixture);
    expect(metadata.openGraph?.images).toBeDefined();
    expect(metadata.openGraph?.images?.length).toBeGreaterThan(0);
    expect(metadata.openGraph?.images?.[0].url).toContain("scaling-before-after.jpg");
  });

  it.each([{ consentStatus: "denied" as const }, { privacyLevel: "confidential" as const }])(
    "leaves public media with %o out of the OpenGraph images",
    (clearance) => {
      const media = apiDatasetFixture.media.map((m) => ({ ...m, ...clearance }));
      const metadata = generateNextMetadata(rtimidentalFixture, { ...apiDatasetFixture, media });
      expect(metadata.openGraph?.images).toBeUndefined();
    }
  );

  describe("non-public objects", () => {
    const restricted = [
      { status: "draft" as const },
      { status: "archived" as const },
      { visibility: "internal" as const },
      { visibility: "private" as const },
      { visibility: "hidden" as const },
      { metadata: { ...rtimidentalFixture.metadata, visibility: "private" } },
    ];

    it("get noindex, nofollow and expose nothing about the object", () => {
      for (const overrides of restricted) {
        const object = { ...rtimidentalFixture, ...overrides };
        expect(generateNextMetadata(object, apiDatasetFixture, { fallbackSiteUrl: "https://rtimidental.tn" })).toEqual({
          robots: { index: false, follow: false },
        });
      }
    });

    it("can be described for an authenticated preview, still without indexing", () => {
      const draft = { ...rtimidentalFixture, status: "draft" as const };
      const metadata = generateNextMetadata(draft, apiDatasetFixture, { previewNonPublic: true });
      expect(metadata.title).toBe(rtimidentalFixture.title);
      expect(metadata.robots).toEqual({ index: false, follow: false });
    });

    it("never describes private or hidden objects, even in a preview", () => {
      for (const visibility of ["private", "hidden"] as const) {
        const metadata = generateNextMetadata({ ...rtimidentalFixture, visibility }, apiDatasetFixture, { previewNonPublic: true });
        expect(metadata).toEqual({ robots: { index: false, follow: false } });
      }
    });
  });

  describe("canonical URL", () => {
    const bare = { ...rtimidentalFixture, metadata: undefined };

    it("uses metadata.canonicalUrl, then seo.canonicalUrl, then the fallback site URL", () => {
      const canonical = (metadata: typeof rtimidentalFixture.metadata) =>
        generateNextMetadata({ ...bare, metadata }, apiDatasetFixture, { fallbackSiteUrl: "https://fallback.example" });

      const seo = canonical({ seo: { canonicalUrl: "https://example.com/seo" } });
      expect(seo.alternates?.canonical).toBe("https://example.com/seo");
      expect(seo.openGraph?.url).toBe("https://example.com/seo");
      expect(
        canonical({ canonicalUrl: "https://example.com/top", seo: { canonicalUrl: "https://example.com/seo" } }).alternates?.canonical
      ).toBe("https://example.com/top");
      expect(canonical(undefined).alternates?.canonical).toBe(`https://fallback.example/${bare.slug}`);
    });

    it("joins the fallback site URL and the slug with a single slash", () => {
      for (const fallbackSiteUrl of ["https://example.com/", "https://example.com//", "https://example.com"]) {
        const metadata = generateNextMetadata({ ...bare, slug: "/page" }, apiDatasetFixture, { fallbackSiteUrl });
        expect(metadata.alternates?.canonical).toBe("https://example.com/page");
      }
    });
  });

  it("builds real OpenGraph locales", () => {
    const localeOf = (language: string, defaultLocale?: string) =>
      generateNextMetadata({ ...rtimidentalFixture, language }, apiDatasetFixture, { defaultLocale }).openGraph?.locale;

    expect(localeOf("en")).toBe("en_US");
    expect(localeOf("fr")).toBe("fr_FR");
    expect(localeOf("FR")).toBe("fr_FR");
    expect(localeOf("de")).toBe("de_DE");
    expect(localeOf("fr-TN")).toBe("fr_TN");
    expect(localeOf("en_GB")).toBe("en_GB");
    expect(localeOf("zh-Hant-TW")).toBe("zh_TW");
    expect(localeOf("ar")).toBe("ar");
    expect(localeOf("eo")).toBe("eo");
    expect(localeOf("not a language")).toBeUndefined();
    expect(localeOf("")).toBe("fr_FR");
    expect(localeOf("", "en")).toBe("en_US");
  });

  describe("seo.robots", () => {
    const robotsOf = (robots: string, overrides: Partial<typeof rtimidentalFixture> = {}) =>
      generateNextMetadata({ ...rtimidentalFixture, metadata: { seo: { robots } }, ...overrides }, apiDatasetFixture, {
        previewNonPublic: true,
      }).robots;

    it("restricts indexing and link following", () => {
      expect(robotsOf("index, follow")).toEqual({ index: true, follow: true });
      expect(robotsOf("noindex")).toEqual({ index: false, follow: true });
      expect(robotsOf("NoIndex,NOFOLLOW")).toEqual({ index: false, follow: false });
      expect(robotsOf("nofollow")).toEqual({ index: true, follow: false });
      expect(robotsOf("none")).toEqual({ index: false, follow: false });
      expect(robotsOf("noindex nofollow")).toEqual({ index: false, follow: false });
    });

    it("keeps the other directives", () => {
      expect(robotsOf("noarchive, nosnippet, max-snippet: 50, max-image-preview: none, max-video-preview:-1")).toEqual({
        index: true,
        follow: true,
        noarchive: true,
        nosnippet: true,
        "max-snippet": 50,
        "max-image-preview": "none",
        "max-video-preview": -1,
      });
      expect(robotsOf("unavailable_after: 2027-01-31T10:00:00Z, noarchive")).toEqual({
        index: true,
        follow: true,
        noarchive: true,
        unavailable_after: "2027-01-31T10:00:00Z",
      });
    });

    it("cannot make a non-public object indexable", () => {
      expect(robotsOf("index, follow", { status: "draft" })).toEqual({ index: false, follow: false });
    });

    it("applies project defaults unless the object declares its own", () => {
      const customDefaults = { seo: { robots: "noindex" } };
      const object = { ...rtimidentalFixture, metadata: undefined };
      expect(generateNextMetadata(object, apiDatasetFixture, { customDefaults }).robots?.index).toBe(false);
      const explicit = { ...object, metadata: { seo: { robots: "index" } } };
      expect(generateNextMetadata(explicit, apiDatasetFixture, { customDefaults }).robots?.index).toBe(true);
    });
  });

  describe("language alternates", () => {
    const base = { ...rtimidentalFixture, metadata: undefined, translations: undefined };
    const dataset = {
      ...apiDatasetFixture,
      objects: [
        base,
        { ...base, id: "ko_en", slug: "scaling", language: "en" },
        { ...base, id: "ko_de", language: "de", metadata: { seo: { canonicalUrl: "https://de.example/zahnstein" } } },
        { ...base, id: "ko_es", slug: "borrador", language: "es", status: "draft" as const },
        {
          ...base,
          id: "ko_it",
          language: "it",
          visibility: "private" as const,
          metadata: { canonicalUrl: "https://it.example/privato" },
        },
      ],
    };
    const languagesOf = (translations: Record<string, string>, fallbackSiteUrl?: string) =>
      generateNextMetadata({ ...base, translations }, dataset, { fallbackSiteUrl }).alternates?.languages;

    it("resolves object ids to the canonical URL of public translations", () => {
      expect(languagesOf({ en: "ko_en", de: "ko_de" }, "https://example.com/")).toEqual({
        en: "https://example.com/scaling",
        de: "https://de.example/zahnstein",
      });
    });

    it("never links to missing or non-public translations", () => {
      expect(languagesOf({ es: "ko_es", it: "ko_it", pt: "ko_missing" }, "https://example.com")).toBeUndefined();
      expect(
        languagesOf({ es: "https://example.com/borrador", it: "https://it.example/privato", en: "ko_en" }, "https://example.com")
      ).toEqual({ en: "https://example.com/scaling" });
    });

    it("keeps absolute URLs of translations hosted elsewhere, and only http(s) ones", () => {
      expect(
        languagesOf({ ar: "https://ar.example/page", ja: "javascript:alert(1)", ko: "/ko/page", sv: "not a url" })
      ).toEqual({ ar: "https://ar.example/page" });
    });

    it("omits a public translation whose URL is unknown", () => {
      expect(languagesOf({ en: "ko_en" })).toBeUndefined();
    });
  });
});
