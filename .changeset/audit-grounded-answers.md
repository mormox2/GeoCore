---
"@mormo_mossaab/geocore-ai": minor
"@mormo_mossaab/geocore-vector": minor
---

Safer extracted answers and grounding checks.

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
