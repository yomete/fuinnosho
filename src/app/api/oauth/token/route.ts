import {
  CORS_HEADERS,
  issueTokens,
  jsonResponse,
  oauthError,
  pkceS256,
  safeEqual,
  verify,
  type CodePayload,
  type GrantPayload,
} from "@/lib/mcp/oauth";

// OAuth token endpoint: exchanges an authorization code (with its PKCE
// verifier) or a refresh token for a new access token.

async function readParams(req: Request): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const type = req.headers.get("content-type") || "";
  if (type.includes("application/json")) {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    for (const [k, v] of Object.entries(body)) if (typeof v === "string") out[k] = v;
  } else {
    const body = new URLSearchParams(await req.text());
    for (const [k, v] of body) out[k] = v;
  }

  // client_secret_basic: the client id can arrive in the Authorization header.
  const auth = req.headers.get("authorization");
  if (!out.client_id && auth?.toLowerCase().startsWith("basic ")) {
    try {
      const decoded = Buffer.from(auth.slice(6), "base64").toString("utf8");
      const id = decodeURIComponent(decoded.split(":")[0] ?? "");
      if (id) out.client_id = id;
    } catch {
      // ignore a malformed header; client_id stays unset
    }
  }
  return out;
}

export async function POST(req: Request) {
  const p = await readParams(req);

  if (p.grant_type === "authorization_code") {
    const code = verify<CodePayload>("code", p.code);
    if (!code) return oauthError("invalid_grant", "The code is invalid or expired");
    if (p.client_id && !safeEqual(p.client_id, code.client_id)) {
      return oauthError("invalid_grant", "The code was issued to another client");
    }
    if (p.redirect_uri && p.redirect_uri !== code.redirect_uri) {
      return oauthError("invalid_grant", "redirect_uri does not match");
    }
    if (!p.code_verifier || !safeEqual(pkceS256(p.code_verifier), code.code_challenge)) {
      return oauthError("invalid_grant", "PKCE verification failed");
    }
    return jsonResponse(issueTokens(code.client_id, code.scope));
  }

  if (p.grant_type === "refresh_token") {
    const grant = verify<GrantPayload>("refresh", p.refresh_token);
    if (!grant) return oauthError("invalid_grant", "The refresh token is invalid or expired");
    if (p.client_id && !safeEqual(p.client_id, grant.client_id)) {
      return oauthError("invalid_grant", "The refresh token was issued to another client");
    }
    return jsonResponse(issueTokens(grant.client_id, grant.scope));
  }

  return oauthError("unsupported_grant_type", "Use authorization_code or refresh_token");
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
