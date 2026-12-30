---
"@mormo_mossaab/geocore": minor
---

Search and Markdown loading fixes.

- `searchKnowledge` now ranks results with BM25 (title above summary above body), ignores accents and case, matches words that are not adjacent, ignores function words, and returns nothing for an empty query.
- Search documents and the search index list only the entities, collections, citations and media linked to each object, and never non-public ones in public visibility. Their `text` contains entity names instead of ids. `generateSearchIndex` and `createSearchDocumentFromKnowledgeObject` accept `sources`, needed to leave out citations of private sources, and `createSearchDocumentFromKnowledgeObject` no longer lists everything it is given.
- Frontmatter supports quoted values, block and one-line lists, nested maps and trailing comments. Other YAML constructs, duplicate fields and bad indentation give an error with the line number.
- A misspelled `visibility` or `status` field is now an error and the object is not loaded. Any other unknown field gives a warning.
