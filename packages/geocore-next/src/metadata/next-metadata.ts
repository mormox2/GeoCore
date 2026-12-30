import type {
  KnowledgeObject,
  KnowledgeDataset,
  ResolvedMetadata,
} from "@mormo_mossaab/geocore";
import { isNeverExposedObject, isPublicKnowledgeObject, resolveMetadata } from "@mormo_mossaab/geocore";
import { toOpenGraphLocale } from "./og-locale.js";
import { resolveRobots, type NextRobots } from "./robots.js";

/**
 * Next.js compatible Metadata interface (App Router).
 */
export type NextMetadata = {
  title?: string;
  description?: string;
  alternates?: {
    canonical?: string;
    languages?: Record<string, string>;
  };
  openGraph?: {
    title?: string;
    description?: string;
    url?: string;
    siteName?: string;
    locale?: string;
    type?: string;
    images?: Array<{
      url: string;
      width?: number;
      height?: number;
      alt?: string;
    }>;
  };
  robots?: NextRobots;
  keywords?: string[];
  authors?: Array<{ name: string; url?: string }>;
  other?: Record<string, string | number | boolean>;
};

export type GenerateNextMetadataOptions = {
  siteName?: string;
  /** Locale of objects that declare no language (default "fr_FR"). */
  defaultLocale?: string;
  /** Site origin used to build the canonical URL of objects that declare none. */
  fallbackSiteUrl?: string;
  customDefaults?: Partial<ResolvedMetadata>;
  /**
   * Also describes draft and internal objects, for previews behind authentication. They stay
   * `noindex, nofollow`, and `private`/`hidden` objects are never described.
   */
  previewNonPublic?: boolean;
};

function resolveObjectMetadata(
  object: KnowledgeObject,
  dataset: KnowledgeDataset,
  options: GenerateNextMetadataOptions
): ResolvedMetadata {
  return resolveMetadata({
    object,
    entities: dataset.entities,
    collections: dataset.collections,
    defaults: options.customDefaults ?? {},
  });
}

function resolveCanonical(
  object: KnowledgeObject,
  metadata: ResolvedMetadata,
  { fallbackSiteUrl }: GenerateNextMetadataOptions
): string | undefined {
  return (
    metadata.canonicalUrl ||
    metadata.seo?.canonicalUrl ||
    (fallbackSiteUrl ? `${fallbackSiteUrl.replace(/\/+$/, "")}/${object.slug.replace(/^\/+/, "")}` : undefined)
  );
}

function isHttpUrl(value: string): boolean {
  return URL.canParse(value) && /^https?:$/.test(new URL(value).protocol);
}

/**
 * Turns `object.translations` (language -> object id or absolute URL) into hreflang URLs.
 * Translations that are missing, not public or without a known URL are left out.
 */
function resolveLanguageAlternates(
  object: KnowledgeObject,
  dataset: KnowledgeDataset,
  options: GenerateNextMetadataOptions
): Record<string, string> {
  const urlOf = (target: KnowledgeObject) =>
    resolveCanonical(target, resolveObjectMetadata(target, dataset, options), options);

  const languages: Record<string, string> = {};
  for (const [language, reference] of Object.entries(object.translations ?? {})) {
    const target = dataset.objects.find((o) => o.id === reference);
    const url = target ? isPublicKnowledgeObject(target) && urlOf(target) : reference;
    if (!url || !isHttpUrl(url)) continue;
    // A URL given directly may still be the page of an object that is not public.
    if (!target && dataset.objects.some((o) => !isPublicKnowledgeObject(o) && urlOf(o) === url)) continue;
    languages[language] = url;
  }
  return languages;
}

/**
 * Generates a full Next.js App Router `Metadata` object from a KnowledgeObject
 * and its KnowledgeDataset.
 *
 * An object that is not public (see `isPublicKnowledgeObject`) only gets
 * `robots: { index: false, follow: false }`: its title and summary would otherwise reach
 * anyone who can load the page. Use `previewNonPublic` for authenticated previews.
 *
 * `seo.robots` can restrict the indexing of a public object, never extend it.
 */
export function generateNextMetadata(
  object: KnowledgeObject,
  dataset: KnowledgeDataset,
  options: GenerateNextMetadataOptions = {}
): NextMetadata {
  const { siteName, defaultLocale = "fr_FR" } = options;

  const isPublic = isPublicKnowledgeObject(object);
  if (!isPublic && (!options.previewNonPublic || isNeverExposedObject(object))) {
    return { robots: { index: false, follow: false } };
  }

  // Resolve metadata for the object
  const metadata = resolveObjectMetadata(object, dataset, options);

  const title = metadata.seo?.title || object.title;
  const description = metadata.seo?.description || metadata.summary || object.summary;
  const canonicalUrl = resolveCanonical(object, metadata, options);

  // Alternate links
  const alternates: NextMetadata["alternates"] = {};
  if (canonicalUrl) {
    alternates.canonical = canonicalUrl;
  }
  const languages = resolveLanguageAlternates(object, dataset, options);
  if (Object.keys(languages).length > 0) {
    alternates.languages = languages;
  }

  // OpenGraph images from attached media
  const ogImages: NonNullable<NonNullable<NextMetadata["openGraph"]>["images"]> = [];
  if (dataset.media) {
    const linkedMedia = dataset.media.filter(
      (m) =>
        m.relatedObjectIds?.includes(object.id) &&
        m.status === "active" &&
        m.visibility === "public" &&
        (m.type === "image" || m.type === "diagram" || m.type === "screenshot")
    );

    for (const media of linkedMedia) {
      const url = media.canonicalUrl || media.source;
      if (url) {
        ogImages.push({
          url,
          width: media.width,
          height: media.height,
          alt: media.altText || media.title,
        });
      }
    }
  }

  const openGraph: NextMetadata["openGraph"] = {
    title,
    description,
    url: canonicalUrl,
    siteName,
    locale: toOpenGraphLocale(object.language || defaultLocale),
    type: "article",
    images: ogImages.length > 0 ? ogImages : undefined,
  };

  // Authors
  const authors: NextMetadata["authors"] = [];
  if (object.author) {
    authors.push({ name: object.author });
  }

  // Keywords
  const keywords = metadata.seo?.keywords || object.tags || [];

  return {
    title,
    description,
    alternates: Object.keys(alternates).length > 0 ? alternates : undefined,
    openGraph,
    robots: resolveRobots(metadata.seo?.robots, isPublic),
    keywords: keywords.length > 0 ? keywords : undefined,
    authors: authors.length > 0 ? authors : undefined,
  };
}
