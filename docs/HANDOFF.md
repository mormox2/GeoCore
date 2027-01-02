# Handoff — state of the project (30 December 2026)

Written at the end of the cloud session that ran the audit and the correction lots A, B and C,
for the next session (local Claude Code on the owner's PC). Updated on 15 October 2026 after
the first local session (PRs #12–#16), and on 30 December 2026 after a second audit.

## Where things stand

- `main` is green (CI on Node 22 and Node 20), 1,675 tests.
- Merged: PRs #3–#18.
- The corrections of the second audit are on `main` (PR #18), `npm audit`: 0
  vulnerabilities. They are released by the version PR: `geocore` 2.0.0 (major, because its
  exported schemas are now Zod 4 schemas) and a minor version of the six other packages.
- Published on npm before that release:

| Package | Version |
| --- | --- |
| `@mormo_mossaab/geocore` | 1.1.2 |
| `@mormo_mossaab/geocore-ai` | 1.1.1 |
| `@mormo_mossaab/geocore-vector` | 1.1.1 |
| `@mormo_mossaab/geocore-server` | 1.2.0 |
| `@mormo_mossaab/geocore-db` | 1.1.1 |
| `@mormo_mossaab/geocore-next` | 1.1.1 |
| `@mormo_mossaab/geocore-cli` | 1.2.0 |

## What was done

The details are in `docs/PROJECT_AUDIT_REPORT.md` §10 and in each package's `CHANGELOG.md`:

- **Grounding check**: claim-level checks; answers are extractive.
- **Widget**: `<geocore-widget>` now queries the real `/api/answer`.
- **Visibility**: a single visibility rule applies on every channel.
- **SQL storage**: the adapter keeps every field, and PostgreSQL is supported.
- **Typing**: no explicit `any` remains.
- **CLI**: `geocore init [dir]`; `geocore serve` refuses an empty `--api-key` (or one given without a value) instead of starting without a key (1.2.0; leaving the flag out still serves without a key).
- **Next.js**: `handleAnswerApi`.
- **API hardening**: 404 instead of 403 for non-public resources, `?apiKey=` deprecated, `serve` binds `127.0.0.1` by default.
- **Vercel site**: CSP added. Checked on the live domain on 15 October: `/` and `/studio` serve a CSP whose hash matches their inline script. The only violation was the landing page's Copy button (an inline `onclick`, blocked by the CSP, so it copied nothing); fixed in PR #12, and a test now rejects inline event handlers in both pages.
- **Node**: `engines >=20`.
- **API reference**: `docs/api/README.md`.

Second audit (December 2026), details in §10 of the audit report:

- **Answers** keep headings and comparison signs, compare numbers with their unit, and return
  nothing unless the object covers every meaningful word of the question.
- **`createExposurePolicy`** is the only rule for what may be shown around an object (entities,
  collections, sources, citations, media, relationships). Use it in any new channel.
- **Search** is real BM25; **zod 4** replaces zod 3; the SQL adapter stores collections, taxonomy
  and glossary; the CLI blocks misspelled `visibility`/`status` and removes stale export files.
- **Fields that hide nothing** (`draft: true`, `private: true`, `visible: false`…) are loader errors
  since the fix that followed (`GC_LOADER_FIELD_INEFFECTIVE`); `draft: false` and the like only
  give a warning. The list is `INEFFECTIVE_FIELDS` in `packages/geocore/src/loader/field-names.ts`.
  The Studio editor has a port of it in `apps/geocore-studio/engine.js`; its tests compare the two.
- **Fields beside `content`** in a JSON file are no longer dropped silently: the ones that decide on
  publication, or look like they do, are errors (`GC_LOADER_FIELD_MISPLACED`) for every type.
- **Every type of content** is checked for fields that hide nothing, not only knowledge objects:
  each loader calls `checkHidingFields`. A new loader must call it too.
- **Media consent and privacy** decide on publication too: `isRenderableMedia` is the only rule
  (`packages/geocore/src/media/media-clearance.ts` holds the allowed values). An asset without
  `consentStatus` is not blocked.

## Open work

1. **Owner actions (not code):**
   - Wherever `geocore serve` runs in a container, add `--host 0.0.0.0` (the default is now
     `127.0.0.1`). The repository contains no container or deployment files; this applies to
     wherever it is deployed.
2. **Future: semantic grounding.** `verifyAnswerGrounding` is lexical: it checks that each
   sentence's content words appear in the evidence. It detects a changed number
   or unit, but not a negation, and it knows no synonyms. Since answers are extractive (copied from the source),
   the risk is low today; it matters if generated (LLM) answers are ever added. Possible
   approach: an optional embedding/NLI check behind an interface, keeping the lexical check
   as the default and as the zero-dependency fallback.
3. **Optional cleanups noticed during the audits:**
   - The server has no rate limiting (`/api/search`, `/api/answer`).
   - The JSON-LD author is absent for `rtimidental`: the dataset only has the id
     `author_dr_mossaab_rtimi`. Adding a `person` entity with that id publishes the name.
   - `exports` maps are deliberately absent (they would break deep imports such as
     `dist/widget/geocore-widget.js`); adding them is a major-version decision.
   - The Studio and the landing page are static; the Studio runs browser ports of the
     algorithms (`apps/geocore-studio/engine.js`), kept in sync by `tests/studio.test.ts`.

## Working locally

```bash
git clone https://github.com/mormox2/GeoCore.git && cd GeoCore   # or: git pull on main
npm ci
npm run verify
```

- Windows: the repo forces LF line endings (`.gitattributes`). If the clone was made before
  that file existed with `core.autocrlf=true`, the working tree keeps CRLF even though the
  index is LF (`git ls-files --eol` shows `w/crlf`), and the CSP hash test in
  `apps/geocore-site/tests/site.test.ts` fails. `git add --renormalize .` does not fix it (it
  only touches the index) and neither does `git checkout-index --force --all`. Re-clone, or on a
  clean tree delete the files listed as `w/crlf` and restore them with `git checkout -- <files>`.
- `geocore` is not on the PATH in a fresh checkout: use `node packages/geocore-cli/dist/bin.js`
  (as the `npm run serve:*` scripts do) or `npx @mormo_mossaab/geocore-cli`. In PowerShell read an
  environment variable as `$env:NAME`; `"$NAME"` is an empty PowerShell variable.
- The real-SQLite tests in `packages/geocore-db` need Node 22.5+ (`node:sqlite`); on older
  Node they are skipped.
- GitHub operations from a local session: use the `gh` CLI (`gh auth login` once).
