import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";

// A small, stateless OAuth 2.1 server for the remote MCP endpoint.
//
// Fuinnosho has one owner, so there are no user accounts here. The
// authorize page asks for MCP_API_TOKEN once. Client ids, authorization
// codes, access tokens and refresh tokens are all HMAC-signed payloads, so
// nothing is stored. Changing MCP_API_TOKEN (or MCP_OAUTH_SECRET, when set)
// revokes every token that was issued before.

export const MCP_PATH = "/api/mcp/mcp";
export const ACCESS_TOKEN_TTL_SECONDS = 60 * 60 * 24; // 1 day
export const REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 180; // 180 days
export const CODE_TTL_SECONDS = 60 * 5; // 5 minutes

type TokenKind = "client" | "code" | "access" | "refresh";

export interface ClientPayload {
  redirect_uris: string[];
  client_name?: string;
}

export interface CodePayload {
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  scope?: string;
  exp: number;
}

export interface GrantPayload {
  client_id: string;
  scope?: string;
  exp: number;
  jti: string;
}

export function getMcpApiToken(): string | undefined {
  const token = process.env.MCP_API_TOKEN?.trim();
  return token ? token : undefined;
}

function signingKey(): Buffer {
  const secret = process.env.MCP_OAUTH_SECRET?.trim() || getMcpApiToken();
  if (!secret) {
    throw new Error("MCP_API_TOKEN is not configured on the server");
  }
  return createHash("sha256").update(`fuinnosho-mcp-oauth:${secret}`).digest();
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function hmac(kind: TokenKind, body: string): string {
  return createHmac("sha256", signingKey()).update(`${kind}.${body}`).digest("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

const PREFIX: Record<TokenKind, string> = {
  client: "fc",
  code: "fk",
  access: "fa",
  refresh: "fr",
};

export function sign(kind: TokenKind, payload: object): string {
  const body = b64url(JSON.stringify(payload));
  return `${PREFIX[kind]}.${body}.${hmac(kind, body)}`;
}

export function verify<T>(kind: TokenKind, token: string | undefined | null): T | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== PREFIX[kind]) return null;
  const [, body, sig] = parts;
  let expected: string;
  try {
    expected = hmac(kind, body);
  } catch {
    return null;
  }
  if (!safeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (typeof payload?.exp === "number" && payload.exp < nowSeconds()) return null;
    return payload as T;
  } catch {
    return null;
  }
}

export function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

export function newJti(): string {
  return randomBytes(12).toString("base64url");
}

export function pkceS256(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

function isLoopback(url: URL): boolean {
  return (
    url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]")
  );
}

/** A redirect URI may be https, or http on a loopback address (native apps). */
export function isAllowedRedirectUri(uri: string): boolean {
  try {
    const url = new URL(uri);
    return url.protocol === "https:" || isLoopback(url);
  } catch {
    return false;
  }
}

/**
 * Checks a redirect URI against the ones the client registered. Loopback
 * URIs match on any port, as RFC 8252 section 7.3 asks.
 */
export function redirectUriMatches(registered: string[], requested: string): boolean {
  if (registered.includes(requested)) return true;
  let req: URL;
  try {
    req = new URL(requested);
  } catch {
    return false;
  }
  if (!isLoopback(req)) return false;
  return registered.some((r) => {
    try {
      const reg = new URL(r);
      return isLoopback(reg) && reg.hostname === req.hostname && reg.pathname === req.pathname;
    } catch {
      return false;
    }
  });
}

/**
 * Checks a credential sent to the MCP endpoint. Accepts MCP_API_TOKEN itself
 * (for agents that can set a header) or an access token from the OAuth flow.
 */
export function verifyMcpCredential(token: string | undefined): { clientId: string; scopes: string[]; expiresAt?: number } | null {
  if (!token) return null;
  const apiToken = getMcpApiToken();
  if (!apiToken) return null;
  if (safeEqual(token, apiToken)) {
    return { clientId: "mcp-api-token", scopes: [] };
  }
  const grant = verify<GrantPayload>("access", token);
  if (!grant) return null;
  return {
    clientId: grant.client_id,
    scopes: grant.scope ? grant.scope.split(" ") : [],
    expiresAt: grant.exp,
  };
}

export function issueTokens(clientId: string, scope?: string) {
  const now = nowSeconds();
  const access = sign("access", {
    client_id: clientId,
    scope,
    exp: now + ACCESS_TOKEN_TTL_SECONDS,
    jti: newJti(),
  } satisfies GrantPayload);
  const refresh = sign("refresh", {
    client_id: clientId,
    scope,
    exp: now + REFRESH_TOKEN_TTL_SECONDS,
    jti: newJti(),
  } satisfies GrantPayload);
  return {
    access_token: access,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    refresh_token: refresh,
    ...(scope ? { scope } : {}),
  };
}

export function publicOrigin(req: Request): string {
  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0].trim();
  if (forwardedHost) {
    const proto = req.headers.get("x-forwarded-proto")?.split(",")[0].trim() || "https";
    return `${proto}://${forwardedHost}`;
  }
  return new URL(req.url).origin;
}

export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/api/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    scopes_supported: ["inventory"],
  };
}

export function protectedResourceMetadata(origin: string) {
  return {
    resource: `${origin}${MCP_PATH}`,
    authorization_servers: [origin],
    scopes_supported: ["inventory"],
    bearer_methods_supported: ["header"],
    resource_name: "Fuinnosho film inventory",
  };
}

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "*",
};

export function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

export function oauthError(error: string, description: string, status = 400) {
  return jsonResponse({ error, error_description: description }, status);
}
