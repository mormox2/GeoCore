---
"@mormo_mossaab/geocore-cli": minor
"@mormo_mossaab/geocore-server": minor
---

CLI:

- `geocore export` deletes the files that the previous export produced (according to its `manifest.json`) and the new one does not, so an object that became private or draft no longer stays online. Removed files are listed in the summary and in `--json` (`removedFiles`). Use one output directory per export if you export several languages separately.
- `include` and `exclude` are real glob patterns relative to the knowledge directory (`**`, `*`, `?`, `{a,b}`, literal paths). `**/drafts/**` now works. An `exclude` without wildcards (`notes.md`, `drafts`) applies at any depth and covers the content of directories; start it with `./` to anchor it. An `include` without wildcards matches only from the knowledge directory: write `**/notes.md` to match at any depth.
- Invalid or missing flag values (`--mode publc`, `--port abc`, `--config` without a path) and an invalid `validation.mode` in `geocore.config.json` are errors instead of being ignored.
- `geocore vectorize` uses local embeddings unless `--provider openai` is given; `OPENAI_API_KEY` alone no longer sends content to OpenAI. `--dim` also applies to OpenAI. The output states the provider and that the index is not saved.
- `geocore serve` reports the public and total object counts, the rejected entries and the loader errors and warnings.
- `geocore serve` and `geocore studio` explain that a port is already in use and exit with code 1.
- The export path check no longer accepts a sibling directory whose name starts with the output directory's name.

Server:

- `/api/search` and `/api/search/hybrid` answer `400` when `q` is missing, blank or longer than 500 characters.
- `objectsCount` in `/api/health` counts the public objects only; `internalObjectsCount` is added for requests with a valid API key.
- Unsupported methods answer `405` with an `Allow` header; malformed URLs and percent-escapes answer `400`; ids in paths are percent-decoded.
- Every response carries `X-Content-Type-Options: nosniff`.
- The OpenAPI document covers citations, sources, media, API keys and error statuses.
