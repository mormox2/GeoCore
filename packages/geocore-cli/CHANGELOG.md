# @mormo_mossaab/geocore-cli

## 1.4.0

### Minor Changes

- 3d5649f: A `visibility` or `status` written beside `content` in a JSON file (`{ "type": "...", "visibility": "private", "content": { ... } }`) now blocks publication. Before, it was dropped silently and the content could be exported publicly.
  
  - `visibility`, `status`, their misspellings and the fields that look like they hide the content (`private`, `draft`, `hidden`, `public`…) give the new error `GC_LOADER_FIELD_MISPLACED`, whatever their value, for every type and for lists of citations, media and relationships. Nothing in the file is loaded, and the message says what to write inside `content`. The same fields inside an outer block (`metadata.visibility`) are refused too.
  - `$schema`, `type`, `id` and `content` are accepted. Any other field beside `content` gives a `GC_LOADER_FIELD_UNKNOWN` warning, and the content is loaded.
  - `readKnowledgeFiles` passes these fields to the loader in the new optional `outerFields` of `RawKnowledgeInput`, which `loadKnowledgeDataset` checks.

### Patch Changes

- 3a7e083: The bundled Studio (`geocore studio`) refuses the same fields as the loader.
  
  - `private: true`, `draft: true`, `public: false` and the like, and a misspelled `visibility` or `status`, are errors in the "Statut & visibilité" check, which names the field to use. Before, the editor reported the file as valid, although the CLI refuses it.
  - So is a `metadata.status` or `metadata.visibility` that asks to hide an object whose top-level fields publish it.
  - The editor reads nested blocks (`seo:`, `metadata:`), quoted field names and comments after a value.
- Updated dependencies [3d5649f]
- Updated dependencies [9d5eba4]
- Updated dependencies [6de86d9]
  - @mormo_mossaab/geocore@2.1.0

## 1.3.0

### Minor Changes

- 347812e: CLI:
  
  - `geocore export` deletes the files that the previous export produced (according to its `manifest.json`) and the new one does not, so an object that became private or draft no longer stays online. Removed files are listed in the summary and in `--json` (`removedFiles`). Use one output directory per export if you export several languages separately.
  - `include` and `exclude` are real glob patterns relative to the knowledge directory (`**`, `*`, `?`, `{a,b}`, literal paths). `**/drafts/**` now works. An `exclude` without wildcards (`notes.md`, `drafts`) applies at any depth and covers the content of directories; start it with `./` to anchor it. An `include` without wildcards matches only from the knowledge directory: write `**/notes.md` to match at any depth.
  - Invalid or missing flag values (`--mode publc`, `--port abc`, `--config` without a path) and an invalid `validation.mode` in `geocore.config.json` are errors instead of being ignored.
  - `geocore vectorize` uses local embeddings unless `--provider openai` is given; `OPENAI_API_KEY` alone no longer sends content to OpenAI. `--dim` also applies to OpenAI. The output states the provider and that the index is not saved.
  - `geocore serve` reports the public and total object counts, the rejected entries and the loader errors and warnings.
  - `geocore serve` and `geocore studio` explain that a port is already in use and exit with code 1.
  - The export path check no longer accepts a sibling directory whose name starts with the output directory's name.
  
  Server:
  
  - `/api/search` and `/api/search/hybrid` answer `400` when `q` is missing, blank or longer than 500 characters.
  - `objectsCount` in `/api/health` counts the public objects only; `internalObjectsCount` is added for requests with a valid API key.
  - Unsupported methods answer `405` with an `Allow` header; malformed URLs and percent-escapes answer `400`; ids in paths are percent-decoded.
  - Every response carries `X-Content-Type-Options: nosniff`.
  - The OpenAPI document covers citations, sources, media, API keys and error statuses.

### Patch Changes

- Updated dependencies [347812e]
- Updated dependencies [347812e]
- Updated dependencies [347812e]
- Updated dependencies [347812e]
- Updated dependencies [347812e]
  - @mormo_mossaab/geocore-server@1.3.0
  - @mormo_mossaab/geocore@2.0.0
  - @mormo_mossaab/geocore-ai@1.2.0
  - @mormo_mossaab/geocore-vector@1.2.0

## 1.2.0

### Minor Changes

- de5644e: `geocore serve` now refuses an empty or blank `--api-key` (including `--api-key` with no value) and exits with an error instead of starting without authentication. This catches a shell variable that expanded to nothing, for example `"$KEY"` in PowerShell, where the environment variable is `$env:KEY`. Leaving `--api-key` out entirely still serves without a key, as before.

## 1.1.0

### Minor Changes

- a12a2f7: Harden the REST API:
  
  - `/api/objects/:id`, `/api/entities/:id`, `/api/context/:id` and `/api/prompt-context/:id` (and `handleContextApi` in geocore-next) answer `404` instead of `403` for drafts and internal objects, so their ids cannot be probed. `/api/citations/:id`, `/api/sources/:id` and `/api/media/:id` already answered `404` and now also return a plain not-found body.
  - The `?apiKey=` query parameter is deprecated: a one-time warning is logged when it is used, and `auth.allowQueryApiKey: false` accepts header keys only (`X-Api-Key` or `Authorization: Bearer`).
  - `geocore serve` listens on `127.0.0.1` by default. Pass `--host 0.0.0.0` to expose it on the network.

### Patch Changes

- a12a2f7: Declare the supported Node.js versions (`engines.node: ">=20"`), now tested in CI on Node 20 and Node 22.
- Updated dependencies [a12a2f7]
- Updated dependencies [a12a2f7]
  - @mormo_mossaab/geocore@1.1.2
  - @mormo_mossaab/geocore-ai@1.1.1
  - @mormo_mossaab/geocore-vector@1.1.1
  - @mormo_mossaab/geocore-server@1.2.0

## 1.0.3

### Patch Changes

- 18ed258: `geocore init [dir]` now initializes the given directory (creating it if needed) instead of ignoring the argument and initializing the current directory. Unknown arguments, such as a mistyped flag, now fail with an error instead of being silently ignored.
- 70c25ce: Removed every explicit `any` type (91) in favour of precise types or `unknown` with type guards; CI now fails if one is reintroduced (`npm run check:any`). Visible effects:
  
  - A Markdown frontmatter `metadata:` with a scalar value is now reported as `GC_METADATA_INVALID` instead of being spread character by character into `{ 0: …, 1: … }`.
  - `SqlKnowledgeRepository` rows written before `data_json` existed now return `""` instead of `null` for a missing `summary`/`author`, matching the `KnowledgeObject` type.
  - A JSON knowledge file whose root is not an object now fails with a clear error.
- Updated dependencies [0680703]
- Updated dependencies [70c25ce]
  - @mormo_mossaab/geocore-vector@1.1.0
  - @mormo_mossaab/geocore-server@1.1.1
  - @mormo_mossaab/geocore@1.1.1

## 1.0.2

### Patch Changes

- 08c84e6: Grounded widget, unified visibility and persistence fixes:

  - New `GET /api/answer?q=` endpoint: hybrid search, answer extracted verbatim from the best published object (`buildExtractiveAnswer` in geocore-ai), returned only when it passes `verifyAnswerGrounding`; otherwise `status: "no-answer"`.
  - `<geocore-widget>` now queries `{data-api-url}/answer` and shows the server's real grounding score and sources (new `fetchWidgetAnswer`, `buildAnswerUrl`, `formatGroundingLabel` exports, `data-language` attribute). It no longer displays a simulated answer.
  - `KnowledgeObject.visibility` is a typed field; `isPublicKnowledgeObject` is applied consistently by the API, search, AI context, vectorization, hybrid search, routes, static export, llms.txt and sitemaps. Private/hidden objects are hidden from internal callers too.
  - `SqlKnowledgeRepository` stores full records (`data_json`, migrated automatically by `init()`), so no object or relationship field is lost.
  - `geocore studio` works from an npm install (the Studio is bundled in the CLI package).

- 46595f4: Security and correctness fixes from the October 2026 audit:

  - `getAiContext` no longer exposes private sources, draft entities or unpublished object ids to public callers.
  - `verifyAnswerGrounding` checks every claim of the answer against the evidence and reports `unsupportedClaims`; answers with unsupported claims are no longer considered grounded.
  - Server: vector stores are isolated per instance, `POST /api/vectorize` requires an admin key, `/api/validate` requires an API key, CORS origin lists and `origin: false` are honoured, invalid `limit`/`offset` return 400 and 500 responses no longer include internal error messages.
  - CLI: the studio server rejects path traversal and no longer crashes on directory requests; `geocore serve` and `geocore studio` keep running after startup.
  - HTML helpers (`formatImageHtml`, `formatVideoHtml`, `renderCitationBadgeHtml`, `renderMediaFigureHtml`) escape their output and drop `javascript:` URLs; new `escapeHtml` and `sanitizeUrl` exports.

- 278c68d: - The loader reports `GC_LOADER_TIMESTAMP_DEFAULTED` when a Knowledge Object has no `createdAt`/`updatedAt`, instead of silently using the load time (which changed sitemap `lastmod` on every export).
  - Removed the unused `zod` dependency from every package except `@mormo_mossaab/geocore`.
- Updated dependencies [08c84e6]
- Updated dependencies [46595f4]
- Updated dependencies [278c68d]
  - @mormo_mossaab/geocore@1.1.0
  - @mormo_mossaab/geocore-ai@1.1.0
  - @mormo_mossaab/geocore-server@1.1.0
  - @mormo_mossaab/geocore-vector@1.0.2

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

- Updated dependencies [19786db]
  - @mormo_mossaab/geocore@1.0.1
  - @mormo_mossaab/geocore-server@1.0.1
  - @mormo_mossaab/geocore-vector@1.0.1
  - @mormo_mossaab/geocore-ai@1.0.1
