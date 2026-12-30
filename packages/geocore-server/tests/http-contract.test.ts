import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import * as http from "node:http";
import { apiDatasetFixture, isNeverExposedObject, isPublicKnowledgeObject, type KnowledgeDataset } from "@mormo_mossaab/geocore";
import { createGeoCoreServer, type GeoCoreServerInstance } from "../src/server/http-server.js";
import { routeRequest } from "../src/routes/api-router.js";
import { generateOpenApiSpec } from "../src/openapi/openapi-generator.js";

const published = apiDatasetFixture.objects.find((o) => o.id === "ko_detartrage_abime_dents")!;
const dataset: KnowledgeDataset = {
  ...apiDatasetFixture,
  objects: [
    ...apiDatasetFixture.objects,
    { ...published, id: "ko_accentué/1", slug: "accentue" },
    { ...published, id: "ko_private", slug: "prive", visibility: "private" },
  ],
};
const publicCount = dataset.objects.filter(isPublicKnowledgeObject).length;

let instance: GeoCoreServerInstance;
let baseUrl: string;
let port: number;

beforeAll(async () => {
  instance = createGeoCoreServer({ dataset, auth: { apiKeys: ["user-key"], adminKeys: ["admin-key"] } });
  ({ url: baseUrl, port } = await instance.listen(0, "127.0.0.1"));
});
afterAll(() => instance.close());

type RawResponse = { status: number; headers: http.IncomingHttpHeaders; body: string };

/** Sends the request target as is, without the normalization done by fetch. */
function raw(path: string, method = "GET", headers: http.OutgoingHttpHeaders = {}): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    http
      .request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      })
      .on("error", reject)
      .end();
  });
}

describe("malformed requests", () => {
  it.each(["//", "http://localhost:99999/api/health", "/api/objects/%zz", "/api/context/%E0%A4%A"])("answers 400 to %s", async (target) => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const res = await raw(target);
      expect(res.status).toBe(400);
      expect(JSON.parse(res.body).status).toBe("error");
      expect(errors).not.toHaveBeenCalled();
    } finally {
      errors.mockRestore();
    }
  });
});

describe("ids in paths", () => {
  it.each(["/api/objects", "/api/context", "/api/prompt-context"])("decodes the id of %s/:id", async (route) => {
    expect((await raw(`${route}/ko%5Fdetartrage_abime_dents`)).status).toBe(200);
    expect((await raw(`${route}/${encodeURIComponent("ko_accentué/1")}`)).status).toBe(200);
  });

  it("decodes entity, citation, source and media ids", async () => {
    for (const collection of ["entities", "citations", "sources", "media"]) {
      const list = JSON.parse((await raw(`/api/${collection}`)).body) as { data: Array<{ id: string }> };
      const id = list.data[0].id;
      const encoded = `%${id.charCodeAt(0).toString(16)}${id.slice(1)}`;
      const res = await raw(`/api/${collection}/${encoded}`);
      expect(res.status, collection).toBe(200);
      expect(JSON.parse(res.body).data.id).toBe(id);
    }
  });

  it("answers an encoded non-public id exactly like a missing one", async () => {
    const shape = async (id: string) => {
      const res = await raw(`/api/objects/${encodeURIComponent(id).replace(/_/g, "%5F")}`);
      const body = JSON.parse(res.body);
      return { status: res.status, body: JSON.stringify({ ...body, meta: null }).replaceAll(id, "<id>") };
    };
    const missing = await shape("ko_missing");
    expect(missing.status).toBe(404);
    expect(await shape("ko_draft_internal_note")).toEqual(missing);
    expect(await shape("ko_private")).toEqual(missing);
  });
});

describe("methods", () => {
  const getRoutes = [
    "/health", "/api/health", "/api/openapi.json", "/api/llms.txt", "/llms-full.txt", "/api/sitemap.xml",
    "/api/search?q=dents", "/api/search/hybrid?q=dents", "/api/answer?q=dents", "/api/objects",
    "/api/objects/ko_detartrage_abime_dents", "/api/entities", "/api/citations", "/api/sources", "/api/media", "/api/validate",
  ];

  it.each(getRoutes)("only reads %s", async (route) => {
    for (const method of ["DELETE", "PUT", "PATCH", "POST"]) {
      const res = await raw(route, method, { "x-api-key": "admin-key" });
      expect(res.status, method).toBe(405);
      expect(res.headers.allow).toBe("GET, HEAD, OPTIONS");
    }
    const get = await raw(route, "GET", { "x-api-key": "admin-key" });
    const head = await raw(route, "HEAD", { "x-api-key": "admin-key" });
    expect(get.status).toBe(200);
    expect(head.status).toBe(200);
    expect(head.headers["content-type"]).toBe(get.headers["content-type"]);
    expect(head.body).toBe("");
  });

  it("only accepts POST on /api/vectorize", async () => {
    const get = await raw("/api/vectorize", "GET", { "x-api-key": "admin-key" });
    expect(get.status).toBe(405);
    expect(get.headers.allow).toBe("POST, OPTIONS");
    expect((await raw("/api/vectorize", "POST", { "x-api-key": "admin-key" })).status).toBe(200);
  });

  it("does not reveal through the method whether an id exists", async () => {
    const hidden = await raw("/api/objects/ko_draft_internal_note", "DELETE");
    const missing = await raw("/api/objects/ko_missing", "DELETE");
    expect([hidden.status, hidden.body]).toEqual([missing.status, missing.body]);
  });

  it("answers 404 to unknown routes whatever the method", async () => {
    expect((await raw("/api/nope")).status).toBe(404);
    expect((await raw("/api/nope", "DELETE")).status).toBe(404);
  });

  it("keeps the preflight, and only advertises supported methods", async () => {
    const res = await raw("/api/vectorize", "OPTIONS", { origin: "https://a.example", "access-control-request-method": "POST" });
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("*");
    expect(res.headers["access-control-allow-methods"]).toBe("GET, HEAD, POST, OPTIONS");
  });
});

describe("X-Content-Type-Options", () => {
  it.each([
    ["GET", "/api/health", 200],
    ["GET", "/api/llms.txt", 200],
    ["GET", "/api/sitemap.xml", 200],
    ["GET", "/api/nope", 404],
    ["GET", "//", 400],
    ["GET", "/api/validate", 401],
    ["DELETE", "/api/objects", 405],
    ["OPTIONS", "/api/objects", 204],
  ])("%s %s sends nosniff", async (method, target, status) => {
    const res = await raw(target, method);
    expect(res.status).toBe(status);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("is sent with a 500 and by routeRequest used on its own", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = createGeoCoreServer({
      dataset,
      vectorStore: { count: async () => Promise.reject(new Error("down")) } as never,
    });
    const { url } = await broken.listen(0, "127.0.0.1");
    try {
      const res = await fetch(`${url}/api/health`);
      expect(res.status).toBe(500);
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    } finally {
      await broken.close();
      errors.mockRestore();
    }

    const setHeader = vi.fn();
    await routeRequest({ url: "/api/objects", method: "GET", headers: {} } as never, { setHeader, end: () => undefined } as never, { dataset });
    expect(setHeader).toHaveBeenCalledWith("X-Content-Type-Options", "nosniff");
  });
});

describe("the q parameter", () => {
  it.each(["/api/search", "/api/search/hybrid", "/api/answer"])("%s refuses a missing, blank or too long q", async (route) => {
    for (const q of ["", "?q=", "?q=%20%20", `?q=${"a".repeat(501)}`]) {
      const res = await fetch(`${baseUrl}${route}${q}`);
      expect(res.status, q.slice(0, 10)).toBe(400);
      expect((await res.json()).error).toContain("'q'");
    }
    expect((await fetch(`${baseUrl}${route}?q=${"a".repeat(500)}`)).status).toBe(200);
  });
});

describe("GET /api/health", () => {
  it("does not let anonymous callers deduce how many objects are not public", async () => {
    expect(publicCount).toBeLessThan(dataset.objects.length);
    const callers: Array<Record<string, string>> = [{}, { "x-api-key": "wrong" }];
    for (const headers of callers) {
      const body = await (await fetch(`${baseUrl}/api/health`, { headers })).json();
      expect(body.objectsCount).toBe(publicCount);
      expect(body).not.toHaveProperty("internalObjectsCount");
    }
  });

  it("adds the count of the objects an API key can read", async () => {
    const body = await (await fetch(`${baseUrl}/api/health`, { headers: { "x-api-key": "user-key" } })).json();
    expect(body.objectsCount).toBe(publicCount);
    const readable = dataset.objects.filter((o) => !isNeverExposedObject(o) && !isPublicKnowledgeObject(o)).length;
    expect(body.internalObjectsCount).toBe(readable);
  });
});

describe("the OpenAPI document matches the router", () => {
  type Operation = { parameters?: Array<{ name: string; in: string }>; responses: Record<string, unknown>; security?: unknown };
  const spec = generateOpenApiSpec() as { paths: Record<string, Record<string, Operation>> };
  const operations = Object.entries(spec.paths).flatMap(([path, methods]) =>
    Object.entries(methods).map(([method, operation]) => ({ path, method, operation }))
  );
  const sample = (path: string) => path.replace("{id}", "missing").replace(/^(\/api\/(?:search(?:\/hybrid)?|answer))$/, "$1?q=dents");

  it("documents every route of the router", () => {
    expect(Object.keys(spec.paths).sort()).toEqual(
      [
        "/api/health", "/api/openapi.json", "/api/llms.txt", "/api/llms-full.txt", "/api/sitemap.xml",
        "/api/search", "/api/search/hybrid", "/api/answer", "/api/vectorize", "/api/validate",
        "/api/context/{id}", "/api/prompt-context/{id}",
        ...["objects", "entities", "citations", "sources", "media"].flatMap((c) => [`/api/${c}`, `/api/${c}/{id}`]),
      ].sort()
    );
  });

  it.each(operations)("$method $path answers with documented statuses", async ({ path, method, operation }) => {
    const verb = method.toUpperCase();
    const documented = Object.keys(operation.responses);
    const anonymous = await raw(sample(path), verb);
    const admin = await raw(sample(path), verb, { "x-api-key": "admin-key" });
    const wrongMethod = await raw(sample(path), verb === "POST" ? "GET" : "DELETE");
    expect(documented).toContain(String(anonymous.status));
    expect(documented).toContain(String(admin.status));
    expect(wrongMethod.status).toBe(405);
    expect(documented).toContain("405");
    if (path.includes("{id}")) {
      expect((await raw(path.replace("{id}", "%zz"), verb)).status).toBe(400);
      expect(documented).toEqual(expect.arrayContaining(["400", "404"]));
    }
    for (const { name } of operation.parameters ?? []) {
      if (name !== "limit" && name !== "offset") continue;
      const separator = sample(path).includes("?") ? "&" : "?";
      expect((await raw(`${sample(path)}${separator}${name}=abc`, verb)).status, name).toBe(400);
      expect(documented).toContain("400");
    }
  });

  it("declares how to send the API key", () => {
    expect(spec).toMatchObject({ components: { securitySchemes: { apiKeyHeader: { name: "X-Api-Key" }, bearerAuth: { scheme: "bearer" } } } });
    expect(spec.paths["/api/vectorize"].post.security).toBeDefined();
    expect(spec.paths["/api/validate"].get.security).toBeDefined();
  });
});
