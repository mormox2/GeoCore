---
"@mormo_mossaab/geocore": major
---

**Breaking: the exported schemas are now Zod 4 schemas.** Upgrade the runtime dependency `zod` from 3.x to `^4.6.7`, which fixes a memory exhaustion while validating oversized constrained collections (GHSA-mrhx-c7xc-m3w5).

**Who is affected.** The exported schemas (`knowledgeObjectSchema`, `routeEntrySchema`…) are now Zod 4 schemas:

- If you only call the GeoCore functions, or `parse`/`safeParse` on an exported schema, no change is needed: every `GC_*` code, every inferred type and the accepted JSON stay the same, except as listed below.
- If you combine an exported schema with your own Zod schemas (`z.object({ ko: knowledgeObjectSchema })`, `.extend()`, `z.infer`…) or test `error instanceof z.ZodError`, upgrade your project to Zod 4 (`npm install zod@^4.6.7`). Mixing Zod 3 with these schemas fails at compile time or at run time.

**Visible differences.**

- Messages that are not `GC_*` codes use the Zod 4 wording (for example `Invalid input: expected string, received undefined` instead of `Required`), including inside the messages of validation reports. Zod's own `issue.code` values change too (`invalid_enum_value` → `invalid_value`, `invalid_string` → `invalid_format`).
- An empty array given where a non-empty string is expected is reported by two issues instead of one.
- An unknown key in the `stages` of a pipeline config is reported on `stages` instead of `stages.<key>`.
- Infinite numbers and integers beyond `Number.MAX_SAFE_INTEGER` are now rejected.
