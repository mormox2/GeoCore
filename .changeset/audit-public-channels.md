---
"@mormo_mossaab/geocore": minor
---

Public channels no longer expose data attached to non-public items. One shared rule, `createExposurePolicy` (new export), decides which entities, collections, sources, citations, media and relationships may be shown in static exports, the search index input, JSON-LD, llms.txt, sitemaps, routes and the entity, media, citation and AI context APIs.

- Each exported JSON file only contains the data related to its object, instead of the whole dataset.
- `getCitation` and `listCitations` hide citations whose source or target is not visible to the caller, and answer them like missing ones.
- The object, search, AI context, entity and media APIs remove the ids of non-visible items from the lists they return.
- JSON-LD articles cite only their own active, public citations, as `CreativeWork` entries, and use the author entity's name. A raw author id is no longer published as a name.
- JSON-LD uses the requested page or article type (such as `MedicalWebPage`) as its `@type`. A type that cannot be built falls back to `Article` with a `GC_SCHEMA_TYPE_UNSUPPORTED` warning.
- Sitemaps only list active, public images.
- A private source or media asset blocks publication only when a public object references it.
