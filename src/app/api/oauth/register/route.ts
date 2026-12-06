import {
  CORS_HEADERS,
  isAllowedRedirectUri,
  jsonResponse,
  nowSeconds,
  oauthError,
  sign,
  type ClientPayload,
} from "@/lib/mcp/oauth";

// RFC 7591 dynamic client registration. Stateless: the client id is a signed
// copy of the registered redirect URIs.
export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return oauthError("invalid_client_metadata", "Body must be JSON");
  }

  const redirectUris = body.redirect_uris;
  if (
    !Array.isArray(redirectUris) ||
    redirectUris.length === 0 ||
    !redirectUris.every((u) => typeof u === "string" && isAllowedRedirectUri(u))
  ) {
    return oauthError(
      "invalid_redirect_uri",
      "redirect_uris must be a non-empty list of https or loopback URLs"
    );
  }

  const clientName =
    typeof body.client_name === "string" ? body.client_name.slice(0, 100) : undefined;
  const payload: ClientPayload = { redirect_uris: redirectUris as string[], client_name: clientName };

  return jsonResponse(
    {
      client_id: sign("client", payload),
      client_id_issued_at: nowSeconds(),
      client_name: clientName,
      redirect_uris: redirectUris,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
    201
  );
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
