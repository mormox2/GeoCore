# @mormo_mossaab/geocore

## 2.2.0

### Minor Changes

- abb3d0f: A media asset is no longer published when its consent or its privacy level forbids it. Before, an asset with `visibility: public` was exported, served and listed even with `consentStatus: denied` or `privacyLevel: confidential`.
  
  - `consentStatus` must be `granted` or `not-required`, and `privacyLevel` must be `public`. Any other value, known or not, withholds the asset from every public channel: API, search, static export, JSON-LD, sitemap. Assets without these fields are not affected.
  - An active public asset that is withheld gives a `GC_MEDIA_CONSENT_REQUIRED` or `GC_MEDIA_PRIVACY_RESTRICTED` warning. When a public object uses it, `GC_SCHEMA_MEDIA_PRIVATE_OUTPUT` blocks the export, as for a private asset.
  - In media, misspellings of these fields (`consent_status`, `privacy`) and `confidential: true` or `sensitive: true` are errors, and the asset is not loaded.
  - `isPublicMedia`, `isRenderableMedia`, `filterPublicMedia`, `isPublicMediaAsset` and `createExposurePolicy` follow the rule. `validateMediaAsset` returns `publishable: false` for a withheld asset. New exports: `isMediaCleared` and `findMediaClearanceIssues`.
  - Internal callers still see these assets. Use `visibility: private` to hide them from everyone.

## 2.1.0

### Minor Changes

- 3d5649f: A `visibility` or `status` written beside `content` in a JSON file (`{ "type": "...", "visibility": "private", "content": { ... } }`) now blocks publication. Before, it was dropped silently and the content could be exported publicly.
  
  - `visibility`, `status`, their misspellings and the fields that look like they hide the content (`private`, `draft`, `hidden`, `public`…) give the new error `GC_LOADER_FIELD_MISPLACED`, whatever their value, for every type and for lists of citations, media and relationships. Nothing in the file is loaded, and the message says what to write inside `content`. The same fields inside an outer block (`metadata.visibility`) are refused too.
  - `$schema`, `type`, `id` and `content` are accepted. Any other field beside `content` gives a `GC_LOADER_FIELD_UNKNOWN` warning, and the content is loaded.
  - `readKnowledgeFiles` passes these fields to the loader in the new optional `outerFields` of `RawKnowledgeInput`, which `loadKnowledgeDataset` checks.
- 9d5eba4: Entities, collections, taxonomy terms, glossary entries, sources, citations and media are now checked for fields that look like they hide them, as knowledge objects are. Before, a collection with `private: true` or `visiblity: private` was published without any message.
  
  - `private: true`, `draft: true`, `visible: false` and the like give `GC_LOADER_FIELD_INEFFECTIVE`; a misspelled `visibility` or `status` gives `GC_LOADER_FIELD_MISSPELLED`. The content is not loaded and publication is blocked. The message names a field that this type of content reads, such as `visibility: private`.
  - An unclear value (an empty `draft:`, a date in `published`) is refused too. The publication date of a source goes in `publicationDate`.
  - A relationship has no visibility of its own: `visibility: private`, `status: draft` or `private: true` in it are errors. It is hidden when one of its two ends is.
  - In a knowledge object, a `metadata.status` such as `draft` is refused when the object itself is published, and so is a `metadata.visibility` such as `private` when the object's own `visibility` is `public`: both were ignored. `metadata.visibility` alone still works.
  - `draft: false` or `public: true` give a warning and the content is loaded. Other unknown fields of these types are still not reported.
- 6de86d9: Fields that look like they hide an object but have no effect are now errors, and the object is not loaded.
  
  - `draft: true`, `private: true`, `hidden: true`, `unlisted: true`, `internal: true`, `archived: true`, `unpublished: true`, `visible: false`, `public: false` and `published: false` give `GC_LOADER_FIELD_INEFFECTIVE` instead of a warning, in Markdown and JSON knowledge objects. The message names the field to use: `status: draft`, `visibility: private`. Before, the object was published.
  - A value that is neither yes nor no (an empty `draft:`, a date in `published`) is refused too. For a publication date use `publishedAt`.
  - `draft: false`, `public: true` and the like still give the `GC_LOADER_FIELD_UNKNOWN` warning, and the object is loaded.
  - Under `metadata`, which may hold custom fields, only an explicit request to hide the object is an error.

## 2.0.0

### Major Changes

- 347812e: **Breaking: the exported schemas are now Zod 4 schemas.** Upgrade the runtime dependency `zod` from 3.x to `^4.6.7`, which fixes a memory exhaustion while validating oversized constrained collections (GHSA-mrhx-c7xc-m3w5).
  
  **Who is affected.** The exported schemas (`knowledgeObjectSchema`, `routeEntrySchema`…) are now Zod 4 schemas:
  
  - If you only call the GeoCore functions, or `parse`/`safeParse` on an exported schema, no change is needed: every `GC_*` code, every inferred type and the accepted JSON stay the same, except as listed below.
  - If you combine an exported schema with your own Zod schemas (`z.object({ ko: knowledgeObjectSchema })`, `.extend()`, `z.infer`…) or test `error instanceof z.ZodError`, upgrade your project to Zod 4 (`npm install zod@^4.6.7`). Mixing Zod 3 with these schemas fails at compile time or at run time.
  
  **Visible differences.**
  
  - Messages that are not `GC_*` codes use the Zod 4 wording (for example `Invalid input: expected string, received undefined` instead of `Required`), including inside the messages of validation reports. Zod's own `issue.code` values change too (`invalid_enum_value` → `invalid_value`, `invalid_string` → `invalid_format`).
  - An empty array given where a non-empty string is expected is reported by two issues instead of one.
  - An unknown key in the `stages` of a pipeline config is reported on `stages` instead of `stages.<key>`.
  - Infinite numbers and integers beyond `Number.MAX_SAFE_INTEGER` are now rejected.

### Minor Changes

- 347812e: Public channels no longer expose data attached to non-public items. One shared rule, `createExposurePolicy` (new export), decides which entities, collections, sources, citations, media and relationships may be shown in static exports, the search index input, JSON-LD, llms.txt, sitemaps, routes and the entity, media, citation and AI context APIs.
  
  - Each exported JSON file only contains the data related to its object, instead of the whole dataset.
  - `getCitation` and `listCitations` hide citations whose source or target is not visible to the caller, and answer them like missing ones.
  - The object, search, AI context, entity and media APIs remove the ids of non-visible items from the lists they return.
  - JSON-LD articles cite only their own active, public citations, as `CreativeWork` entries, and use the author entity's name. A raw author id is no longer published as a name.
  - JSON-LD uses the requested page or article type (such as `MedicalWebPage`) as its `@type`. A type that cannot be built falls back to `Article` with a `GC_SCHEMA_TYPE_UNSUPPORTED` warning.
  - Sitemaps only list active, public images.
  - A private source or media asset blocks publication only when a public object references it.
- 347812e: Search and Markdown loading fixes.
  
  - `searchKnowledge` now ranks results with BM25 (title above summary above body), ignores accents and case, matches words that are not adjacent, ignores function words, and returns nothing for an empty query.
  - Search documents and the search index list only the entities, collections, citations and media linked to each object, and never non-public ones in public visibility. Their `text` contains entity names instead of ids. `generateSearchIndex` and `createSearchDocumentFromKnowledgeObject` accept `sources`, needed to leave out citations of private sources, and `createSearchDocumentFromKnowledgeObject` no longer lists everything it is given.
  - Frontmatter supports quoted values, block and one-line lists, nested maps and trailing comments. Other YAML constructs, duplicate fields and bad indentation give an error with the line number.
  - A misspelled `visibility` or `status` field is now an error and the object is not loaded. Any other unknown field gives a warning.

## 1.1.2

### Patch Changes

- a12a2f7: Declare the supported Node.js versions (`engines.node: ">=20"`), now tested in CI on Node 20 and Node 22.

## 1.1.1

### Patch Changes

- 70c25ce: Removed every explicit `any` type (91) in favour of precise types or `unknown` with type guards; CI now fails if one is reintroduced (`npm run check:any`). Visible effects:
  
  - A Markdown frontmatter `metadata:` with a scalar value is now reported as `GC_METADATA_INVALID` instead of being spread character by character into `{ 0: …, 1: … }`.
  - `SqlKnowledgeRepository` rows written before `data_json` existed now return `""` instead of `null` for a missing `summary`/`author`, matching the `KnowledgeObject` type.
  - A JSON knowledge file whose root is not an object now fails with a clear error.

## 1.1.0

### Minor Changes

- 08c84e6: Grounded widget, unified visibility and persistence fixes:

  - New `GET /api/answer?q=` endpoint: hybrid search, answer extracted verbatim from the best published object (`buildExtractiveAnswer` in geocore-ai), returned only when it passes `verifyAnswerGrounding`; otherwise `status: "no-answer"`.
  - `<geocore-widget>` now queries `{data-api-url}/answer` and shows the server's real grounding score and sources (new `fetchWidgetAnswer`, `buildAnswerUrl`, `formatGroundingLabel` exports, `data-language` attribute). It no longer displays a simulated answer.
  - `KnowledgeObject.visibility` is a typed field; `isPublicKnowledgeObject` is applied consistently by the API, search, AI context, vectorization, hybrid search, routes, static export, llms.txt and sitemaps. Private/hidden objects are hidden from internal callers too.
  - `SqlKnowledgeRepository` stores full records (`data_json`, migrated automatically by `init()`), so no object or relationship field is lost.
  - `geocore studio` works from an npm install (the Studio is bundled in the CLI package).

### Patch Changes

- 46595f4: Security and correctness fixes from the October 2026 audit:

  - `getAiContext` no longer exposes private sources, draft entities or unpublished object ids to public callers.
  - `verifyAnswerGrounding` checks every claim of the answer against the evidence and reports `unsupportedClaims`; answers with unsupported claims are no longer considered grounded.
  - Server: vector stores are isolated per instance, `POST /api/vectorize` requires an admin key, `/api/validate` requires an API key, CORS origin lists and `origin: false` are honoured, invalid `limit`/`offset` return 400 and 500 responses no longer include internal error messages.
  - CLI: the studio server rejects path traversal and no longer crashes on directory requests; `geocore serve` and `geocore studio` keep running after startup.
  - HTML helpers (`formatImageHtml`, `formatVideoHtml`, `renderCitationBadgeHtml`, `renderMediaFigureHtml`) escape their output and drop `javascript:` URLs; new `escapeHtml` and `sanitizeUrl` exports.

- 278c68d: - The loader reports `GC_LOADER_TIMESTAMP_DEFAULTED` when a Knowledge Object has no `createdAt`/`updatedAt`, instead of silently using the load time (which changed sitemap `lastmod` on every export).
  - Removed the unused `zod` dependency from every package except `@mormo_mossaab/geocore`.

## 1.0.1

### Patch Changes

- 19786db: # GeoCore 1.0.0 — Authoritative AI-Native Knowledge Operating System

  - **`@mormo_mossaab/geocore`**: 10-stage validation pipeline, knowledge graph, citations, media, static exporter, and in-process APIs.
  - **`@mormo_mossaab/geocore-cli`**: Extended CLI commands (`init`, `validate`, `export`, `inspect`, `serve`, `vectorize`, `studio`).
  - **`@mormo_mossaab/geocore-server`**: Standalone HTTP REST server with dynamic OpenAPI 3.1.0 generator and hybrid search.
  - **`@mormo_mossaab/geocore-db`**: Universal persistence layer with In-Memory and SQLite adapters.
  - **`@mormo_mossaab/geocore-vector`**: Semantic embeddings, vector store, and Reciprocal Rank Fusion (RRF) hybrid search.
  - **`@mormo_mossaab/geocore-next`**: Next.js 14+ App Router metadata, route handlers, and UI components.
  - **`@mormo_mossaab/geocore-ai`**: AI/RAG prompt context builder, semantic chunking, and citation grounding guardrails.
