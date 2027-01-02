# Playbook: Domain Knowledge Authoring Guide

This guide is intended for **clinical practitioners, agricultural engineers, and domain editors** writing structured knowledge files for GeoCore repositories (e.g. *RTimi Dental*, *Dawajin Pro*).

---

## 1. Directory Structure

A GeoCore repository is organized in clear markdown and JSON directories:

```txt
my-knowledge-repo/
├── geocore.config.json           Repository configuration
└── knowledge/
    ├── fr/
    │   ├── detartrage-abime-dents.md
    │   └── gingivite-causes.md
    └── ar/
        └── detartrage-abime-dents.md
```

---

## 2. Anatomy of a Knowledge Object File (`.md`)

Each file consists of **YAML Frontmatter** followed by standard **Markdown Content**:

```markdown
---
id: "ko_detartrage_abime_dents"
title: "Le détartrage abîme-t-il les dents ? Vérité scientifique"
summary: "Non, le détartrage n'abîme pas l'émail dentaire lorsqu'il est réalisé avec des instruments à ultrasons professionnels."
slug: "detartrage-abime-les-dents"
language: "fr"
status: "published"
visibility: "public"
author: "Dr Mossaab Rtimi"
reviewer: "Conseil Scientifique RTimi Dental"
entities:
  - "entity_scaling"
  - "entity_enamel"
  - "entity_tartar"
citations:
  - "cit_who_oral_health_2023"
  - "cit_has_parodontologie_2018"
media:
  - "media_ultrasonic_scaler_diagram"
---

# Le détartrage abîme-t-il les dents ?

Le détartrage dentaire est une procédure prophylactique fondamentale...

## Pourquoi cette fausse idée persiste-t-elle ?
Lorsque le tartre est éliminé, les collets dentaires peuvent être temporairement exposés...

## Les recommandations de l'OMS
Un détartrage annuel ou semestriel prévient le déchaussement et la gingivite.
```

---

## 3. Mandatory Frontmatter Fields

| Field | Type | Description |
|---|---|---|
| `id` | `string` | Unique identifier (e.g., `ko_<domain>_<topic>`). |
| `title` | `string` | Clear, authoritative title. |
| `summary` | `string` | 1-2 sentence executive summary used in snippets & RAG context. |
| `slug` | `string` | URL-safe slug for web routing. |
| `language` | `string` | ISO 639-1 code (`fr`, `ar`, `en`). |
| `status` | `enum` | `"draft"`, `"review"`, `"published"`, `"archived"`. Only `"published"` objects can be public. |
| `visibility`| `enum` | `"public"` (visible on site/search), `"internal"`, `"private"`. |
| `author` | `string` | Verified domain author or clinician name. |

- The frontmatter accepts quoted values, lists, nested maps and comments. Other YAML constructs
  (multi-line text, anchors, inline maps) are errors that give the line number.
- A misspelled `visibility` or `status` is an error and the object is not loaded, so a typo cannot
  publish it.
- Only `status` and `visibility` hide an object. Fields that look like they do (`draft: true`,
  `private: true`, `hidden: true`, `archived: true`, `visible: false`, `public: false`,
  `published: false`…) are errors too: the object is not loaded, the export is refused, and the
  message gives the field to write instead (`status: draft`, `visibility: private`). A value that
  is neither yes nor no (`draft:` left empty, `published: 2027-01-01`) is also refused; for a
  publication date use `publishedAt`.
- The opposite values (`draft: false`, `public: true`) hide nothing: they give a warning and are
  ignored. They do not publish the object either. Any other unknown field also gives a warning.
- The same rules apply to JSON knowledge objects. Under `metadata`, custom fields are allowed, so
  only an explicit request to hide the object (`metadata.private: true`) is refused. So is a
  `metadata.status` or `metadata.visibility` that asks to hide an object whose top-level fields
  publish it.
- They also apply to entities, collections, taxonomy terms, glossary entries, sources, citations and
  media, except that their other unknown fields are not reported. A relationship has no visibility of
  its own: it is hidden when one of its two ends is, so `visibility: private`, `status: draft` or
  `private: true` in it are errors.
- A media asset is published only if its consent and its privacy level allow it, whatever its
  `visibility`. Both fields are optional; once written, they must allow publication:

  | Field | Published | Not published |
  | :--- | :--- | :--- |
  | `consentStatus` | `"granted"`, `"not-required"` | `"required"`, `"denied"`, `"unknown"`, any other value |
  | `privacyLevel` | `"public"` | `"sensitive"`, `"confidential"`, any other value |

  Such an asset is left out of every public channel, and `geocore validate` gives the reason. If it
  is active, public and attached to a public object, this is an error and the export is refused,
  as for a private asset. Callers with an API key still see it: use `visibility: "private"` to hide
  it from them too. A misspelling (`consent_status`, `privacy`) or `confidential: true` is an
  error. **A patient photo without `consentStatus` is not blocked**: always write this field.
- In a JSON file of the form `{ "type": "...", "content": { ... } }`, only the fields inside
  `content` are read. Write `visibility` and `status` there, in each item when `content` is a list
  (the other mandatory fields are left out here):

  ```json
  {
    "type": "knowledge-object",
    "content": { "id": "ko_protocole_interne", "status": "published", "visibility": "private" }
  }
  ```

  Beside `content`, `visibility`, `status` and the fields that look like they hide something
  (`private`, `draft`, `public`…) are errors whatever their value, for every type: nothing in the
  file is loaded and the export is refused. `$schema`, `type` and `id` are accepted there; any other
  field gives a warning and is ignored.
- Relationships are declared in their own JSON file of type `relationship`, not in the frontmatter.

---

## 4. Attaching Citations & Sources

To guarantee scientific authority and zero-hallucination compliance, cite official sources in `geocore.config.json` or manifest:

```json
{
  "sources": [
    {
      "id": "src_who_oral_health",
      "title": "WHO Global Oral Health Status Report",
      "url": "https://www.who.int/publications/i/item/9789240061484",
      "type": "institutional",
      "trustLevel": "authoritative"
    }
  ],
  "citations": [
    {
      "id": "cit_who_oral_health_2023",
      "sourceId": "src_who_oral_health",
      "targetId": "ko_detartrage_abime_dents",
      "purpose": "evidence",
      "quote": "Regular scaling prevents periodontal disease without damaging sound enamel."
    }
  ]
}
```

---

## 5. Local Validation & Preview

Before committing your changes, test them locally using the GeoCore CLI:

```bash
# 1. Run the 10-stage diagnostic validation
npx geocore validate --config ./geocore.config.json

# 2. Inspect graph connectivity & check for orphan topics
npx geocore inspect --config ./geocore.config.json

# 3. Preview your content in the interactive visual studio
npx geocore studio --port 4200
```
