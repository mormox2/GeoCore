import { describe, it, expect } from "vitest";
import { loadKnowledgeDataset } from "../src/loader/knowledge-loader.js";
import { extractMediaFromDataset, extractSitemapMedia } from "../src/media/media-extractor.js";
import { filterPublicMedia } from "../src/media/media-filter.js";
import { isPublicMedia, isRenderableMedia } from "../src/media/media-utils.js";
import { createExposurePolicy } from "../src/metadata/exposure-policy.js";
import { isPublicMediaAsset } from "../src/schema/schema-utils.js";
import { extractSitemapImages } from "../src/sitemap/sitemap-utils.js";
import type { MediaAsset } from "../src/types/media.js";

type Content = Record<string, unknown>;

const content: Content = {
  id: "m", type: "image", title: "M", altText: "A", status: "active", source: "m.png", visibility: "public", relatedObjectIds: ["ko"],
};

const load = (over: Content, outerFields?: Content) => {
  const dataset = loadKnowledgeDataset({
    id: "d", name: "d", inputs: [{ type: "media", sourcePath: "a.json", content: { ...content, ...over }, outerFields }],
  });
  return { dataset, media: dataset.media[0], summary: dataset.diagnostics.map((d) => [d.severity, d.code, d.field]), diagnostics: dataset.diagnostics };
};

/** The answer of every function that decides, on its own, whether a media asset is public. */
const verdicts = (media: MediaAsset) => {
  const dataset = { ...load({}).dataset, media: [media] };
  return {
    policy: createExposurePolicy(dataset).isMediaVisible(media),
    isPublicMedia: isPublicMedia(media),
    isRenderableMedia: isRenderableMedia(media),
    isPublicMediaAsset: isPublicMediaAsset(media),
    filterPublicMedia: filterPublicMedia([media]).length > 0,
    extractMediaFromDataset: extractMediaFromDataset(dataset, { publicOnly: true }).media.length > 0,
    extractSitemapMedia: extractSitemapMedia(dataset).images.length > 0,
    extractSitemapImages: extractSitemapImages("ko", [media]).length > 0,
  };
};
const allOf = (answer: boolean) => Object.fromEntries(Object.keys(verdicts(load({}).media)).map((name) => [name, answer]));

describe("which media may be published", () => {
  it.each<Content>([
    {},
    { consentStatus: "granted" },
    { consentStatus: "not-required" },
    { privacyLevel: "public" },
    { consentStatus: "granted", privacyLevel: "public" },
  ])("publishes a public asset with %o, without a message", (over) => {
    const { media, summary } = load(over);
    expect(verdicts(media)).toEqual(allOf(true));
    expect(summary).toEqual([]);
  });

  it.each<[string, unknown, string]>([
    ["consentStatus", "denied", "GC_MEDIA_CONSENT_REQUIRED"],
    ["consentStatus", "required", "GC_MEDIA_CONSENT_REQUIRED"],
    ["consentStatus", "unknown", "GC_MEDIA_CONSENT_REQUIRED"],
    ["privacyLevel", "confidential", "GC_MEDIA_PRIVACY_RESTRICTED"],
    ["privacyLevel", "sensitive", "GC_MEDIA_PRIVACY_RESTRICTED"],
    // Values the engine does not know cannot prove that the asset may be published.
    ["consentStatus", "refusé", "GC_MEDIA_CONSENT_REQUIRED"],
    ["consentStatus", null, "GC_MEDIA_CONSENT_REQUIRED"],
    ["privacyLevel", "Confidential", "GC_MEDIA_PRIVACY_RESTRICTED"],
    ["privacyLevel", "", "GC_MEDIA_PRIVACY_RESTRICTED"],
  ])("withholds a public asset with '%s: %s' and says so", (field, value, code) => {
    const { media, summary, diagnostics } = load({ [field]: value });
    expect(verdicts(media)).toEqual(allOf(false));
    expect(summary).toEqual([["warning", code, field]]);
    expect(diagnostics[0]).toMatchObject({ inputId: "m", sourcePath: "a.json" });
  });

  it("needs both the consent and the privacy level", () => {
    expect(verdicts(load({ consentStatus: "granted", privacyLevel: "confidential" }).media)).toEqual(allOf(false));
    expect(verdicts(load({ consentStatus: "denied", privacyLevel: "public" }).media)).toEqual(allOf(false));
  });

  it("stays available to internal callers", () => {
    const { dataset, media } = load({ consentStatus: "denied", privacyLevel: "confidential" });
    expect(createExposurePolicy(dataset, "internal").isMediaVisible(media)).toBe(true);
  });

  it.each([{ visibility: "internal" }, { visibility: "private" }, { status: "draft" }])(
    "gives no message for an asset that is not published anyway: %o",
    (over) => {
      expect(load({ ...over, consentStatus: "denied", privacyLevel: "confidential" }).summary).toEqual([]);
    }
  );
});

describe("consent and privacy fields that the engine would not read", () => {
  it.each([
    ["consent_status", "denied"],
    ["consentstatus", "denied"],
    ["concentStatus", "denied"],
    ["consent", "denied"],
    ["privacy_level", "confidential"],
    ["privacyLevl", "confidential"],
    ["privacy", "confidential"],
  ])("refuses the misspelling '%s'", (name, value) => {
    const { media, summary } = load({ [name]: value });
    expect(media).toBeUndefined();
    expect(summary).toEqual([["error", "GC_LOADER_FIELD_MISSPELLED", name]]);
  });

  it.each(["confidential", "sensitive"])("refuses '%s: true', with advice that works", (name) => {
    const { media, summary, diagnostics } = load({ [name]: true });
    expect(media).toBeUndefined();
    expect(summary).toEqual([["error", "GC_LOADER_FIELD_INEFFECTIVE", name]]);
    const [, field, value] = /use '(\w+): (\w+)'/.exec(diagnostics[0].message)!;
    expect(verdicts(load({ [field]: value }).media)).toEqual(allOf(false));
    expect(load({ [name]: false })).toMatchObject({ summary: [["warning", "GC_LOADER_FIELD_UNKNOWN", name]], media: { id: "m" } });
  });

  it("refuses them in 'metadata' and beside 'content'", () => {
    expect(load({ metadata: { consentStatus: "denied" } }).summary).toEqual([
      ["error", "GC_LOADER_FIELD_MISSPELLED", "metadata.consentStatus"],
    ]);
    const outer = load({}, { privacyLevel: "confidential" });
    expect(outer.media).toBeUndefined();
    expect(outer.summary).toEqual([["error", "GC_LOADER_FIELD_MISPLACED", "privacyLevel"]]);
  });

  it("does not apply these names to other types", () => {
    const { diagnostics, entities } = loadKnowledgeDataset({
      id: "d", name: "d", inputs: [{ type: "entity", content: { id: "e", type: "concept", canonicalName: "E", status: "published", consent: "x", privacy: "y", sensitive: true } }],
    });
    expect([entities.length, diagnostics]).toEqual([1, []]);
  });
});
