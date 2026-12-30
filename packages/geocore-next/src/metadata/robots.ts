/** Crawler directives, in the shape of the Next.js `Metadata["robots"]` object. */
export type NextRobots = {
  index?: boolean;
  follow?: boolean;
  noarchive?: boolean;
  nosnippet?: boolean;
  noimageindex?: boolean;
  nocache?: boolean;
  notranslate?: boolean;
  indexifembedded?: boolean;
  unavailable_after?: string;
  "max-snippet"?: number;
  "max-video-preview"?: number;
  "max-image-preview"?: "none" | "standard" | "large";
};

const FLAGS = ["noarchive", "nosnippet", "noimageindex", "nocache", "notranslate", "indexifembedded"] as const;

/**
 * Converts `seo.robots` ("noindex, max-snippet: 50") to a Next.js robots object. Directives
 * only restrict: an object that is not public is never indexable, whatever they say.
 */
export function resolveRobots(directives: string | undefined, isPublic: boolean): NextRobots {
  // "max-image-preview: none" must stay one token, or its "none" would read as noindex.
  const text = (directives ?? "").replace(/\s*:\s*/g, ":");
  const tokens = new Set(text.toLowerCase().split(/[\s,;]+/));

  const robots: NextRobots = {
    index: isPublic && !tokens.has("noindex") && !tokens.has("none"),
    follow: isPublic && !tokens.has("nofollow") && !tokens.has("none"),
  };
  for (const flag of FLAGS) {
    if (tokens.has(flag)) robots[flag] = true;
  }
  for (const key of ["max-snippet", "max-video-preview"] as const) {
    const value = new RegExp(`${key}:(-?\\d+)`, "i").exec(text)?.[1];
    if (value !== undefined) robots[key] = Number(value);
  }
  for (const size of ["none", "standard", "large"] as const) {
    if (tokens.has(`max-image-preview:${size}`)) robots["max-image-preview"] = size;
  }
  const expiry = /unavailable_after:([^,;]+)/i.exec(text)?.[1].trim();
  if (expiry && !Number.isNaN(Date.parse(expiry))) robots.unavailable_after = expiry;
  return robots;
}
