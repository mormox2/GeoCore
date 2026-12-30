/** Default maximum length of the `q` parameter, as documented in docs/api/README.md. */
export const MAX_QUERY_LENGTH = 500;

/** 400 response with the same body as geocore-server. */
export function badRequest(error: string): Response {
  return Response.json({ status: "error", error }, { status: 400 });
}
