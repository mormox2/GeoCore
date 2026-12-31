---
"@mormo_mossaab/geocore": minor
---

Entities, collections, taxonomy terms, glossary entries, sources, citations and media are now checked for fields that look like they hide them, as knowledge objects are. Before, a collection with `private: true` or `visiblity: private` was published without any message.

- `private: true`, `draft: true`, `visible: false` and the like give `GC_LOADER_FIELD_INEFFECTIVE`; a misspelled `visibility` or `status` gives `GC_LOADER_FIELD_MISSPELLED`. The content is not loaded and publication is blocked. The message names a field that this type of content reads, such as `visibility: private`.
- An unclear value (an empty `draft:`, a date in `published`) is refused too. The publication date of a source goes in `publicationDate`.
- A relationship has no visibility of its own: `visibility: private`, `status: draft` or `private: true` in it are errors. It is hidden when one of its two ends is.
- In a knowledge object, a `metadata.status` such as `draft` is refused when the object itself is published, and so is a `metadata.visibility` such as `private` when the object's own `visibility` is `public`: both were ignored. `metadata.visibility` alone still works.
- `draft: false` or `public: true` give a warning and the content is loaded. Other unknown fields of these types are still not reported.
