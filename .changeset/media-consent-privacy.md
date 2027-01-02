---
"@mormo_mossaab/geocore": minor
---

A media asset is no longer published when its consent or its privacy level forbids it. Before, an asset with `visibility: public` was exported, served and listed even with `consentStatus: denied` or `privacyLevel: confidential`.

- `consentStatus` must be `granted` or `not-required`, and `privacyLevel` must be `public`. Any other value, known or not, withholds the asset from every public channel: API, search, static export, JSON-LD, sitemap. Assets without these fields are not affected.
- An active public asset that is withheld gives a `GC_MEDIA_CONSENT_REQUIRED` or `GC_MEDIA_PRIVACY_RESTRICTED` warning. When a public object uses it, `GC_SCHEMA_MEDIA_PRIVATE_OUTPUT` blocks the export, as for a private asset.
- In media, misspellings of these fields (`consent_status`, `privacy`) and `confidential: true` or `sensitive: true` are errors, and the asset is not loaded.
- `isPublicMedia`, `isRenderableMedia`, `filterPublicMedia`, `isPublicMediaAsset` and `createExposurePolicy` follow the rule. `validateMediaAsset` returns `publishable: false` for a withheld asset. New exports: `isMediaCleared` and `findMediaClearanceIssues`.
- Internal callers still see these assets. Use `visibility: private` to hide them from everyone.
