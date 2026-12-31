---
"@mormo_mossaab/geocore-cli": patch
---

The bundled Studio (`geocore studio`) refuses the same fields as the loader.

- `private: true`, `draft: true`, `public: false` and the like, and a misspelled `visibility` or `status`, are errors in the "Statut & visibilité" check, which names the field to use. Before, the editor reported the file as valid, although the CLI refuses it.
- So is a `metadata.status` or `metadata.visibility` that asks to hide an object whose top-level fields publish it.
- The editor reads nested blocks (`seo:`, `metadata:`), quoted field names and comments after a value.
