import { GenerateJsonLdInput } from "./json-ld-generator.js";
import { JsonLdObject } from "../types/json-ld.js";
import { KnowledgeEntity } from "../types/entity.js";
import { createExposurePolicy } from "../metadata/exposure-policy.js";
import { omitUndefined } from "./schema-utils.js";

/** True for identifiers such as "author_dr_x" or "dr-x", which must not be published as a name. */
function looksLikeId(value: string): boolean {
  return !/\s/.test(value) && (/[_:]/.test(value) || /^[a-z0-9]+(-[a-z0-9]+)+$/.test(value));
}

/**
 * Resolves the author reference to a readable name: the canonical name of its public entity, or
 * the given string when it already is a name. Returns undefined rather than exposing a raw id.
 */
function createAuthor(author: string | undefined, entities: KnowledgeEntity[] = []): Record<string, unknown> | undefined {
  if (!author) return undefined;
  const entity = entities.find((e) => e.id === author);
  if (entity) {
    if (!createExposurePolicy({ entities }).isEntityVisible(entity)) return undefined;
    return {
      "@type": entity.type === "organization" ? "Organization" : "Person",
      name: entity.canonicalName,
    };
  }
  return looksLikeId(author) ? undefined : { "@type": "Person", name: author };
}

/**
 * The works cited by the object: one entry per source page, from the active citations that
 * target the object and whose source is known, active and public.
 */
function createCitedWorks({ object, citations = [], sources = [] }: GenerateJsonLdInput): Record<string, unknown>[] {
  const { isSourceVisible } = createExposurePolicy({ sources });
  const works = new Map<string, Record<string, unknown>>();
  for (const citation of citations) {
    if (citation.targetId !== object.id || citation.status !== "active") continue;
    const source = sources.find((s) => s.id === citation.sourceId);
    if (!source || !isSourceVisible(source)) continue;
    const url = citation.url || source.url || undefined;
    const key = `${source.id} ${url ?? ""}`;
    if (!works.has(key)) {
      works.set(key, omitUndefined({ "@type": "CreativeWork", name: source.title, url }));
    }
  }
  return [...works.values()];
}

/**
 * Creates a Schema.org Article JSON-LD object.
 */
export function createArticleSchema(input: GenerateJsonLdInput): JsonLdObject {
  const { object, metadata } = input;

  const headline = metadata?.title || object.title;
  const description = metadata?.summary || object.summary || undefined;

  // Author
  const author = createAuthor(metadata?.author || object.author, input.entities);

  // Dates
  const dateCreated = metadata?.createdAt || object.createdAt || undefined;
  const dateModified = metadata?.updatedAt || object.updatedAt || undefined;
  const datePublished = metadata?.publishedAt || undefined;

  // URL
  const url = metadata?.canonicalUrl || metadata?.seo?.canonicalUrl || undefined;

  const citations = createCitedWorks(input);

  const base: JsonLdObject = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline,
    description,
    author,
    dateCreated,
    dateModified,
    datePublished,
    url,
    citation: citations.length > 0 ? citations : undefined,
  };

  return omitUndefined(base) as JsonLdObject;
}
