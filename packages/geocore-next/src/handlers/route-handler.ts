import type { KnowledgeDataset } from "@mormo_mossaab/geocore";
import {
  generateLlmsTxt,
  generateLlmsFullTxt,
  generateSitemap,
  searchKnowledge,
  getAiContext,
  createNotFoundResponse,
} from "@mormo_mossaab/geocore";
import { badRequest, MAX_QUERY_LENGTH } from "./bad-request.js";

export type NextRouteHandlerOptions = {
  siteUrl?: string;
  siteName?: string;
  cacheControl?: string;
};

/**
 * Returns a Response object containing the llms.txt summary file for AI crawlers.
 */
export function handleLlmsTxt(
  dataset: KnowledgeDataset,
  options: NextRouteHandlerOptions = {}
): Response {
  const { siteUrl, siteName = dataset.name, cacheControl = "public, max-age=3600, s-maxage=86400" } = options;

  const result = generateLlmsTxt({
    id: `llms_${dataset.id}`,
    siteName,
    siteUrl,
    objects: dataset.objects,
  });

  return new Response(result.content, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": cacheControl,
    },
  });
}

/**
 * Returns a Response object containing the full llms-full.txt file for deep AI ingestion.
 */
export function handleLlmsFullTxt(
  dataset: KnowledgeDataset,
  options: NextRouteHandlerOptions = {}
): Response {
  const { siteUrl, siteName = dataset.name, cacheControl = "public, max-age=3600, s-maxage=86400" } = options;

  const result = generateLlmsFullTxt({
    id: `llms_full_${dataset.id}`,
    siteName,
    siteUrl,
    objects: dataset.objects,
  });

  return new Response(result.content, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": cacheControl,
    },
  });
}

/**
 * Returns a Response object containing the sitemap.xml.
 */
export function handleSitemapXml(
  dataset: KnowledgeDataset,
  options: NextRouteHandlerOptions = {}
): Response {
  const { siteUrl, cacheControl = "public, max-age=3600, s-maxage=86400" } = options;

  const result = generateSitemap({
    id: `sitemap_${dataset.id}`,
    siteUrl,
    objects: dataset.objects,
    media: dataset.media,
    visibility: "public",
  });

  return new Response(result.xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": cacheControl,
    },
  });
}

/**
 * JSON API Route Handler for full-text search. Answers 400 when `query` is missing, blank or
 * longer than 500 characters, or when `limit` is not a non-negative integer.
 */
export function handleSearchApi(
  dataset: KnowledgeDataset,
  query: string | null | undefined,
  options: { limit?: number; language?: string } = {}
): Response {
  const question = query?.trim();
  if (!question || question.length > MAX_QUERY_LENGTH) {
    return badRequest(`Query parameter 'q' is required (max ${MAX_QUERY_LENGTH} characters).`);
  }
  if (options.limit !== undefined && (!Number.isSafeInteger(options.limit) || options.limit < 0)) {
    return badRequest("Query parameter 'limit' must be a non-negative integer.");
  }

  const result = searchKnowledge(dataset, {
    query: question,
    limit: options.limit,
    language: options.language,
    visibility: "public",
  });

  return Response.json(result, {
    status: result.status === "ok" ? 200 : 400,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

/**
 * JSON API Route Handler for AI context bundle retrieval.
 */
export function handleContextApi(
  dataset: KnowledgeDataset,
  objectId: string
): Response {
  const result = getAiContext(dataset, {
    objectId,
    visibility: "public",
  });

  // Objects that exist but are not public answer 404, like missing ones, so the ids of
  // drafts and internal objects cannot be probed.
  if (result.status === "not-found" || result.status === "forbidden") {
    return Response.json(createNotFoundResponse(objectId, "public"), {
      status: 404,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
      },
    });
  }

  const statusCode = result.status === "ok" ? 200 : 500;

  return Response.json(result, {
    status: statusCode,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}
