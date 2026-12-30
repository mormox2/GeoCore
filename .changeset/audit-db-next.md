---
"@mormo_mossaab/geocore-db": minor
"@mormo_mossaab/geocore-next": minor
---

geocore-db:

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
