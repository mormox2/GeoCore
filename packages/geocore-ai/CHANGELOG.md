# @mormo_mossaab/geocore-ai

## 1.2.0

### Minor Changes

- 347812e: Safer extracted answers and grounding checks.
  
  `geocore-ai`
  
  - Extracted answers keep their clinical meaning: headings and list lead-ins stay in front of the text they introduce ("Contre-indications : …"), list items are separated by " ; ", omitted text is marked with " […] ", and comparison signs, numbers and units are no longer removed. `markdownToPlainText` follows the same rules.
  - `buildExtractiveAnswer` returns an empty `answer` when a content term of the question is absent from the object, instead of falling back to its first sentences. The missing words are listed in the new `unmatchedQueryTerms`.
  - `verifyAnswerGrounding` checks every sentence, including short ones ("500 mg/j.") and non-Latin scripts. Numbers must appear in the evidence with the same unit and comparison sign.
  - `contentTokens` supports every script, matches French infinitives ("abîmer" and "abîme") and reads "contre-indication" as one word. New exports: `significantTerms`, `significantWords`, `stripInlineMarkdown`.
  
  `geocore-vector`
  
  - `findGroundedAnswer` returns `null` for off-topic questions that merely share a word with an object.
  - `ensureVectorized` never lets a request use a partial index, and recovers after an embedding or storage failure.
  - `vectorizeDataset` embeds everything before writing, removes the chunks that are no longer in the dataset (`vectorsRemoved` in the report) and runs one at a time per store. Removal needs the new optional `VectorStore.list()`; stores without it keep working as before.
  - `searchHybrid` counts each object once, with its best chunk, and applies the language filter before limiting the results.

### Patch Changes

- Updated dependencies [347812e]
- Updated dependencies [347812e]
- Updated dependencies [347812e]
  - @mormo_mossaab/geocore@2.0.0

## 1.1.1

### Patch Changes

- a12a2f7: Declare the supported Node.js versions (`engines.node: ">=20"`), now tested in CI on Node 20 and Node 22.
- Updated dependencies [a12a2f7]
  - @mormo_mossaab/geocore@1.1.2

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
