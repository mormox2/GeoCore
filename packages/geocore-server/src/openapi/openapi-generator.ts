export type OpenApiInfo = {
  title?: string;
  version?: string;
  description?: string;
};

const VISIBILITY_PARAM = {
  name: "visibility",
  in: "query",
  description: "'internal' needs an API key; without a valid one the request is served as public.",
  schema: { type: "string", enum: ["public", "internal"], default: "public" },
};
const LANGUAGE_PARAM = { name: "language", in: "query", schema: { type: "string" } };
const LIMIT_PARAM = {
  name: "limit",
  in: "query",
  description: "Maximum number of items. All of them are returned when it is left out.",
  schema: { type: "integer", minimum: 0 },
};
const OFFSET_PARAM = { name: "offset", in: "query", schema: { type: "integer", minimum: 0, default: 0 } };
const ID_PARAM = { name: "id", in: "path", required: true, schema: { type: "string" } };
const QUERY_PARAM = {
  name: "q",
  in: "query",
  required: true,
  description: "Search text. Must not be blank.",
  schema: { type: "string", minLength: 1, maxLength: 500 },
};

const METHOD_NOT_ALLOWED = { "405": { description: "Method not supported; the Allow header lists the supported ones" } };
const BAD_PAGINATION = { "400": { description: "limit or offset is not a non-negative integer" } };
const BAD_QUERY = { "400": { description: "Missing, blank or too long q, or invalid limit" } };
const ITEM_ERRORS = {
  "400": { description: "Malformed percent-encoding in the path" },
  "404": { description: "Not found, or not public (non-public resources are not disclosed)" },
  ...METHOD_NOT_ALLOWED,
};

const API_KEY_REQUIRED = [{ apiKeyHeader: [] }, { bearerAuth: [] }];
/** The empty requirement means that the key is optional. */
const API_KEY_OPTIONAL = [{}, ...API_KEY_REQUIRED];

/** List and detail paths of a collection whose list takes no pagination parameters. */
function citationGraphPaths(collection: string, plural: string, singular: string, listParameters: object[] = []): object {
  return {
    [`/api/${collection}`]: {
      get: {
        summary: `List ${plural}`,
        security: API_KEY_OPTIONAL,
        parameters: [VISIBILITY_PARAM, ...listParameters],
        responses: { "200": { description: `List of ${plural}` }, ...METHOD_NOT_ALLOWED },
      },
    },
    [`/api/${collection}/{id}`]: {
      get: {
        summary: `Get ${singular} by ID`,
        security: API_KEY_OPTIONAL,
        parameters: [ID_PARAM, VISIBILITY_PARAM],
        responses: { "200": { description: `${singular} details` }, ...ITEM_ERRORS },
      },
    },
  };
}

/**
 * Generates an OpenAPI 3.1.0 specification for the GeoCore REST API.
 */
export function generateOpenApiSpec(info: OpenApiInfo = {}): object {
  const title = info.title ?? "GeoCore Knowledge REST API";
  const version = info.version ?? "1.0.0";
  const description =
    info.description ??
    "Authoritative AI-native Knowledge Operating System REST endpoints for objects, graph entities, semantic search, AI context packages, and SEO sitemaps.";

  return {
    openapi: "3.1.0",
    info: {
      title,
      version,
      description,
      contact: {
        name: "Dr Mossaab Rtimi",
      },
    },
    components: {
      securitySchemes: {
        apiKeyHeader: { type: "apiKey", in: "header", name: "X-Api-Key" },
        bearerAuth: { type: "http", scheme: "bearer" },
      },
    },
    paths: {
      "/api/objects": {
        get: {
          summary: "List Knowledge Objects",
          security: API_KEY_OPTIONAL,
          description: "Returns a paginated list of knowledge objects filtered by visibility and language.",
          parameters: [
            VISIBILITY_PARAM,
            LANGUAGE_PARAM,
            { name: "status", in: "query", schema: { type: "string" } },
            LIMIT_PARAM,
            OFFSET_PARAM,
          ],
          responses: {
            "200": { description: "List of Knowledge Objects" },
            ...BAD_PAGINATION,
            ...METHOD_NOT_ALLOWED,
          },
        },
      },
      "/api/objects/{id}": {
        get: {
          summary: "Get Knowledge Object by ID",
          security: API_KEY_OPTIONAL,
          parameters: [
            ID_PARAM,
            VISIBILITY_PARAM,
          ],
          responses: {
            "200": { description: "Knowledge Object details" },
            ...ITEM_ERRORS,
          },
        },
      },
      "/api/entities": {
        get: {
          summary: "List Knowledge Graph Entities",
          security: API_KEY_OPTIONAL,
          parameters: [
            VISIBILITY_PARAM,
            LANGUAGE_PARAM,
            LIMIT_PARAM,
            OFFSET_PARAM,
          ],
          responses: {
            "200": { description: "List of Knowledge Entities" },
            ...BAD_PAGINATION,
            ...METHOD_NOT_ALLOWED,
          },
        },
      },
      "/api/entities/{id}": {
        get: {
          summary: "Get Entity by ID",
          security: API_KEY_OPTIONAL,
          parameters: [
            ID_PARAM,
            VISIBILITY_PARAM,
          ],
          responses: {
            "200": { description: "Entity details" },
            ...ITEM_ERRORS,
          },
        },
      },
      "/api/search": {
        get: {
          summary: "Full-Text Knowledge Search",
          security: API_KEY_OPTIONAL,
          parameters: [
            QUERY_PARAM,
            LANGUAGE_PARAM,
            LIMIT_PARAM,
            VISIBILITY_PARAM,
          ],
          responses: {
            "200": { description: "Search results list" },
            ...BAD_QUERY,
            ...METHOD_NOT_ALLOWED,
          },
        },
      },
      "/api/search/hybrid": {
        get: {
          summary: "Hybrid Vector + BM25 Search (RRF)",
          description: "Performs dense vector semantic search combined with full-text search blended via Reciprocal Rank Fusion.",
          parameters: [
            QUERY_PARAM,
            LANGUAGE_PARAM,
            { name: "limit", in: "query", schema: { type: "integer", minimum: 0, default: 10 } },
          ],
          responses: {
            "200": { description: "Hybrid search results with RRF scores" },
            ...BAD_QUERY,
            ...METHOD_NOT_ALLOWED,
          },
        },
      },
      "/api/answer": {
        get: {
          summary: "Grounded Answer (Widget Endpoint)",
          description:
            "Finds the most relevant published knowledge object with hybrid search and answers with sentences extracted verbatim from it. An answer is only returned when it passes the grounding check; otherwise status is 'no-answer'.",
          parameters: [
            QUERY_PARAM,
            LANGUAGE_PARAM,
          ],
          responses: {
            "200": { description: "Grounded answer with sources and grounding score, or status 'no-answer'" },
            ...BAD_QUERY,
            ...METHOD_NOT_ALLOWED,
          },
        },
      },
      "/api/vectorize": {
        post: {
          summary: "Index Dataset into Vector Store",
          security: API_KEY_REQUIRED,
          description: "Generates semantic chunk embeddings for all published knowledge objects in the dataset. Requires an admin API key (X-Api-Key or Authorization: Bearer).",
          responses: {
            "200": { description: "Vectorization report" },
            "401": { description: "No valid API key provided" },
            "403": { description: "API key is not an admin key" },
            ...METHOD_NOT_ALLOWED,
          },
        },
      },
      "/api/context/{id}": {
        get: {
          summary: "Get AI Context Package (RAG Endpoint)",
          security: API_KEY_OPTIONAL,
          description: "Returns an authoritative, verified AI context bundle containing object, metadata, entities, citations, and trust-scored sources for LLM grounding.",
          parameters: [
            ID_PARAM,
            VISIBILITY_PARAM,
          ],
          responses: {
            "200": { description: "Complete AI Context Package" },
            ...ITEM_ERRORS,
          },
        },
      },
      "/api/prompt-context/{id}": {
        get: {
          summary: "Get Formatted LLM Prompt Context",
          security: API_KEY_OPTIONAL,
          description: "Returns a ready-to-use Markdown system context string formatted with verified evidence and citation guardrails.",
          parameters: [
            ID_PARAM,
            VISIBILITY_PARAM,
          ],
          responses: {
            "200": {
              description: "Formatted Markdown prompt context string",
              content: { "text/plain": { schema: { type: "string" } } },
            },
            ...ITEM_ERRORS,
          },
        },
      },
      ...citationGraphPaths("citations", "Citations", "Citation", [
        { name: "targetId", in: "query", schema: { type: "string" } },
        { name: "sourceId", in: "query", schema: { type: "string" } },
      ]),
      ...citationGraphPaths("sources", "Sources", "Source"),
      ...citationGraphPaths("media", "Media Assets", "Media Asset"),
      "/api/sitemap.xml": {
        get: {
          summary: "XML Sitemap",
          responses: {
            "200": {
              description: "Standard XML sitemap with media extensions",
              content: { "application/xml": { schema: { type: "string" } } },
            },
            ...METHOD_NOT_ALLOWED,
          },
        },
      },
      "/api/llms.txt": {
        get: {
          summary: "llms.txt Summary for AI Crawlers",
          responses: {
            "200": {
              description: "llms.txt markdown",
              content: { "text/plain": { schema: { type: "string" } } },
            },
            ...METHOD_NOT_ALLOWED,
          },
        },
      },
      "/api/llms-full.txt": {
        get: {
          summary: "llms-full.txt Full Ingestion for AI Agents",
          responses: {
            "200": {
              description: "Full llms-full.txt corpus",
              content: { "text/plain": { schema: { type: "string" } } },
            },
            ...METHOD_NOT_ALLOWED,
          },
        },
      },
      "/api/validate": {
        get: {
          summary: "Validation Pipeline Report",
          security: API_KEY_REQUIRED,
          description: "Runs the 10-stage validation pipeline. Requires an API key because the report covers draft objects.",
          parameters: [
            { name: "mode", in: "query", schema: { type: "string", enum: ["public", "internal"], default: "public" } },
          ],
          responses: {
            "200": { description: "Validation pipeline report" },
            "401": { description: "No valid API key provided" },
            ...METHOD_NOT_ALLOWED,
          },
        },
      },
      "/api/openapi.json": {
        get: {
          summary: "OpenAPI Specification",
          responses: {
            "200": { description: "OpenAPI 3.1.0 JSON Schema" },
            ...METHOD_NOT_ALLOWED,
          },
        },
      },
      "/api/health": {
        get: {
          summary: "Server Health Check",
          security: API_KEY_OPTIONAL,
          responses: {
            "200": {
              description:
                "Health status. objectsCount counts the public objects; internalObjectsCount is only present with a valid API key.",
            },
            ...METHOD_NOT_ALLOWED,
          },
        },
      },
    },
  };
}
