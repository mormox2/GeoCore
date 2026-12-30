import type { KnowledgeObject } from "@mormo_mossaab/geocore";
import {
  filterMediaForObject,
  filterPublicMedia,
  generateJsonLd,
  getAiContext,
  isPublicKnowledgeObject,
} from "@mormo_mossaab/geocore";
import {
  generateNextMetadata,
  renderJsonLdTag,
  renderCitationBadgeHtml,
  renderMediaFigureHtml,
} from "@mormo_mossaab/geocore-next";
import { appDataset } from "../../../data/dataset.js";

export type PageProps = {
  params: {
    lang: string;
    slug: string;
  };
};

/** Finds the page's object. Drafts and restricted objects are not found, like unknown slugs. */
function findPublicObject({ lang, slug }: PageProps["params"]): KnowledgeObject | undefined {
  return appDataset.objects.find(
    (o) => o.slug === slug && (o.language === lang || !lang) && isPublicKnowledgeObject(o)
  );
}

/**
 * Next.js 14+ App Router Server Component metadata generator.
 */
export async function generateMetadata({ params }: PageProps) {
  const object = findPublicObject(params);

  if (!object) return {};

  return generateNextMetadata(object, appDataset, {
    siteName: "RTimi Dental",
    fallbackSiteUrl: "https://rtimidental.tn",
    defaultLocale: params.lang || "fr",
  });
}

/**
 * Next.js 14+ Page component rendering Knowledge Object with SEO Schema, Citations & Media.
 */
export default async function KnowledgePage({ params }: PageProps) {
  const object = findPublicObject(params);
  // The public context only holds active citations and the sources visitors may see.
  const context = object && getAiContext(appDataset, { objectId: object.id, visibility: "public" }).data;

  if (!object || !context) {
    return {
      status: 404,
      body: "Knowledge Object Not Found",
    };
  }

  const { citations, sources, metadata } = context;
  const mediaList = filterPublicMedia(filterMediaForObject(appDataset.media, object.id));

  // generateJsonLd describes the page as an Article; its properties are also valid on the
  // more precise MedicalWebPage type.
  const { jsonLd } = generateJsonLd({ object, metadata, citations, sources });
  const jsonLdHtml = renderJsonLdTag({ ...jsonLd, "@type": "MedicalWebPage" });

  const citationBadges = citations.map((c) => {
    const source = sources.find((s) => s.id === c.sourceId);
    return renderCitationBadgeHtml(c, source);
  });

  const mediaViews = mediaList.map((m) => renderMediaFigureHtml(m));

  return {
    status: 200,
    title: object.title,
    summary: object.summary,
    body: object.body,
    jsonLdHtml,
    citationBadges,
    mediaViews,
  };
}
