# Playbook: Next.js 14+ App Router Integration

This playbook explains how to integrate **GeoCore** into any Next.js 14+ or Next.js 15+ App Router application to achieve:
1. **Dynamic Page Routing & 100% SEO Metadata** (`generateMetadata`, OpenGraph, Twitter, Canonical).
2. **Schema.org JSON-LD Structured Data** (`Article`, `DefinedTerm`, `MedicalWebPage`).
3. **Universal Route Handlers** (`/api/geocore/[...route]`).
4. **Conversational RAG Chatbot API** (`/api/chat`) with hybrid semantic search.
5. **Anti-XSS Component Helpers** (`CitationBadge`, `MediaView`).

---

## 1. Installation

```bash
npm install @mormo_mossaab/geocore @mormo_mossaab/geocore-next @mormo_mossaab/geocore-ai @mormo_mossaab/geocore-vector
```

---

## 2. Dynamic Knowledge Page (`src/app/[lang]/[slug]/page.tsx`)

```tsx
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  generateNextMetadata,
  renderJsonLdTag,
  renderCitationBadgeHtml,
  renderMediaFigureHtml,
} from "@mormo_mossaab/geocore-next";
import { generateJsonLd, getAiContext, isPublicKnowledgeObject } from "@mormo_mossaab/geocore";
import { dataset } from "@/data/dataset";

type Props = {
  params: { lang: string; slug: string };
};

// Drafts and restricted objects are not found, exactly like unknown slugs.
function findPublicObject({ lang, slug }: Props["params"]) {
  return dataset.objects.find((o) => o.slug === slug && o.language === lang && isPublicKnowledgeObject(o));
}

// 1. Generate Authoritative SEO Metadata
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const object = findPublicObject(params);
  if (!object) return {};

  return generateNextMetadata(object, dataset, {
    siteName: "RTimi Dental",
    fallbackSiteUrl: "https://rtimidental.tn",
  });
}

// 2. Render Page with Schema.org & Verified Citations
export default function KnowledgePage({ params }: Props) {
  const object = findPublicObject(params);
  if (!object) notFound();

  // The public context only holds active citations and the sources visitors may see.
  const context = getAiContext(dataset, { objectId: object.id, visibility: "public" }).data;
  if (!context) notFound();

  const { citations, sources, metadata } = context;
  const jsonLdScript = renderJsonLdTag(generateJsonLd({ object, metadata, citations, sources }));

  return (
    <article className="knowledge-article">
      {/* Schema.org JSON-LD tag */}
      <div dangerouslySetInnerHTML={{ __html: jsonLdScript }} />

      <h1>{object.title}</h1>
      <p className="summary">{object.summary}</p>

      <div className="content" dangerouslySetInnerHTML={{ __html: object.body }} />

      {/* Citations Section */}
      {citations.length > 0 && (
        <section className="citations">
          <h3>Références & Preuves Scientifiques</h3>
          {citations.map((c) => {
            const source = sources.find((s) => s.id === c.sourceId);
            return (
              <div key={c.id} dangerouslySetInnerHTML={{ __html: renderCitationBadgeHtml(c, source) }} />
            );
          })}
        </section>
      )}
    </article>
  );
}
```

---

## 3. Universal Catch-All Route Handler (`src/app/api/geocore/[...route]/route.ts`)

```ts
import {
  handleLlmsTxt,
  handleLlmsFullTxt,
  handleSitemapXml,
  handleSearchApi,
  handleContextApi,
} from "@mormo_mossaab/geocore-next";
import { dataset } from "@/data/dataset";

export async function GET(req: Request, { params }: { params: { route: string[] } }) {
  const path = params.route.join("/");

  if (path === "llms.txt") {
    return handleLlmsTxt(dataset, { siteUrl: "https://rtimidental.tn" });
  }
  if (path === "llms-full.txt") {
    return handleLlmsFullTxt(dataset, { siteUrl: "https://rtimidental.tn" });
  }
  if (path === "sitemap.xml") {
    return handleSitemapXml(dataset, { siteUrl: "https://rtimidental.tn" });
  }
  if (path === "search") {
    return handleSearchApi(dataset, new URL(req.url).searchParams.get("q"));
  }
  if (path.startsWith("context/")) {
    const objectId = path.replace("context/", "");
    return handleContextApi(dataset, objectId);
  }

  return new Response(JSON.stringify({ error: "Route not found" }), { status: 404 });
}
```

---

## 4. Grounded Chat Handler (`src/app/api/chat/route.ts`)

`findGroundedAnswer` runs the hybrid search, extracts sentences of the best public object and returns
them only when they pass the grounding check. It returns `null` instead of guessing.

```ts
import { findGroundedAnswer, MemoryVectorStore, DeterministicEmbeddingProvider } from "@mormo_mossaab/geocore-vector";
import { dataset } from "@/data/dataset";

const store = new MemoryVectorStore();
const provider = new DeterministicEmbeddingProvider(64);

export async function POST(req: Request) {
  const { message } = await req.json();
  if (typeof message !== "string" || !message.trim() || message.length > 500) {
    return Response.json({ status: "error", error: "message must contain 1 to 500 characters." }, { status: 400 });
  }

  const answer = await findGroundedAnswer(dataset, message, { store, provider });
  if (!answer) return Response.json({ status: "no-answer", data: null });
  return Response.json({ status: "ok", data: answer }); // answer, grounding, sources…
}
```

If you add an LLM, pass its text through `verifyAnswerGrounding(text, context)` and do not display it
unless `isGrounded` is `true`. The check is lexical and does not detect a negation: keep a human
review for clinical content.
