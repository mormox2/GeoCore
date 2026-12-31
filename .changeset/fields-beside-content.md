---
"@mormo_mossaab/geocore": minor
"@mormo_mossaab/geocore-cli": minor
---

A `visibility` or `status` written beside `content` in a JSON file (`{ "type": "...", "visibility": "private", "content": { ... } }`) now blocks publication. Before, it was dropped silently and the content could be exported publicly.

- `visibility`, `status`, their misspellings and the fields that look like they hide the content (`private`, `draft`, `hidden`, `public`…) give the new error `GC_LOADER_FIELD_MISPLACED`, whatever their value, for every type and for lists of citations, media and relationships. Nothing in the file is loaded, and the message says what to write inside `content`. The same fields inside an outer block (`metadata.visibility`) are refused too.
- `$schema`, `type`, `id` and `content` are accepted. Any other field beside `content` gives a `GC_LOADER_FIELD_UNKNOWN` warning, and the content is loaded.
- `readKnowledgeFiles` passes these fields to the loader in the new optional `outerFields` of `RawKnowledgeInput`, which `loadKnowledgeDataset` checks.
