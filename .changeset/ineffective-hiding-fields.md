---
"@mormo_mossaab/geocore": minor
---

Fields that look like they hide an object but have no effect are now errors, and the object is not loaded.

- `draft: true`, `private: true`, `hidden: true`, `unlisted: true`, `internal: true`, `archived: true`, `unpublished: true`, `visible: false`, `public: false` and `published: false` give `GC_LOADER_FIELD_INEFFECTIVE` instead of a warning, in Markdown and JSON knowledge objects. The message names the field to use: `status: draft`, `visibility: private`. Before, the object was published.
- A value that is neither yes nor no (an empty `draft:`, a date in `published`) is refused too. For a publication date use `publishedAt`.
- `draft: false`, `public: true` and the like still give the `GC_LOADER_FIELD_UNKNOWN` warning, and the object is loaded.
- Under `metadata`, which may hold custom fields, only an explicit request to hide the object is an error.
