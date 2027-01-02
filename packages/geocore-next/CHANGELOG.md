# @mormo_mossaab/geocore-next

## 1.2.1

### Patch Changes

- abb3d0f: `generateNextMetadata` leaves media whose `consentStatus` or `privacyLevel` forbids publication out of the OpenGraph images.
- Updated dependencies [abb3d0f]
  - @mormo_mossaab/geocore@2.2.0

## 1.2.0

### Minor Changes

- 347812e: geocore-db:
  
  - `syncDatasetToRepository` writes any content change, so an object made private or draft without a
    new `version` or `updatedAt` is no longer left public in the database. `pruneDeleted` now removes
    stale records of every type, and `SyncResult` reports the counts per type.
  - Imports, exports and syncs keep collections, taxonomy terms and glossary entries. `init()` creates
    the new tables in existing databases; run an import or a sync once to fill them.
  - Both adapters apply every declared filter with the same results. `visibility: "public"` follows
    `isPublicKnowledgeObject`, `limit: 0` returns nothing, and lists are ordered by id.
  - Drivers may provide an optional `transaction` method to make imports and syncs atomic.
  - `init()` no longer depends on the language of the PostgreSQL error messages.
  
  geocore-next:
  
  - `generateNextMetadata` returns only `noindex, nofollow` for objects that are not public. Set
    `previewNonPublic: true` to describe drafts and internal objects in authenticated previews.
  - It uses `seo.canonicalUrl`, builds real OpenGraph locales (`en_US`, not `en_EN`) and no longer
    doubles the slash after `fallbackSiteUrl`.
  - It honours `seo.robots` (`noindex`, `nofollow`, `max-snippet`…), which can only restrict indexing.
  - `alternates.languages` only links to public translations: object ids become their canonical URL,
    absolute `http(s)` URLs are kept, and relative paths or unknown references are left out.
  - `handleSearchApi` answers `400` for a missing, blank or too long query and for an invalid limit.
  - `handleAnswerApi` includes the documented `message` in `no-answer` responses.

### Patch Changes

- Updated dependencies [347812e]
- Updated dependencies [347812e]
- Updated dependencies [347812e]
- Updated dependencies [347812e]
  - @mormo_mossaab/geocore@2.0.0
  - @mormo_mossaab/geocore-vector@1.2.0

## 1.1.1

### Patch Changes

- a12a2f7: Declare the supported Node.js versions (`engines.node: ">=20"`), now tested in CI on Node 20 and Node 22.
- a12a2f7: Harden the REST API:
  
  - `/api/objects/:id`, `/api/entities/:id`, `/api/context/:id` and `/api/prompt-context/:id` (and `handleContextApi` in geocore-next) answer `404` instead of `403` for drafts and internal objects, so their ids cannot be probed. `/api/citations/:id`, `/api/sources/:id` and `/api/media/:id` already answered `404` and now also return a plain not-found body.
  - The `?apiKey=` query parameter is deprecated: a one-time warning is logged when it is used, and `auth.allowQueryApiKey: false` accepts header keys only (`X-Api-Key` or `Authorization: Bearer`).
  - `geocore serve` listens on `127.0.0.1` by default. Pass `--host 0.0.0.0` to expose it on the network.
- Updated dependencies [a12a2f7]
  - @mormo_mossaab/geocore@1.1.2
  - @mormo_mossaab/geocore-vector@1.1.1

## 1.1.0

### Minor Changes

- 0680703: Grounded answers are now available outside the standalone server:
  
  - `geocore-vector` exports `findGroundedAnswer` (hybrid search → extractive answer → grounding check, `null` when nothing grounded matches), `ensureVectorized` and the `GroundedAnswer` type.
  - `geocore-next` exports `handleAnswerApi(dataset, request)`, a route handler with the same contract as `GET /api/answer`, so `<geocore-widget>` works with a Next.js app (`data-api-url="/api/geocore"`).
  - `geocore-server` uses the shared implementation; behaviour is unchanged.

### Patch Changes

- 077c346: Fix `renderJsonLdTag` / `formatJsonLdScript` with the output of `generateJsonLd`: the function looked for a `jsonld` property while `SchemaOutput` names it `jsonLd`, so the whole wrapper (id, diagnostics, …) was embedded in the `<script type="application/ld+json">` tag instead of the Schema.org document, which search engines could not read.
- Updated dependencies [0680703]
- Updated dependencies [70c25ce]
  - @mormo_mossaab/geocore-vector@1.1.0
  - @mormo_mossaab/geocore@1.1.1

## 1.0.2

### Patch Changes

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
