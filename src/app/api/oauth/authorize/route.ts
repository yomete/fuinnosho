import {
  CODE_TTL_SECONDS,
  getMcpApiToken,
  nowSeconds,
  redirectUriMatches,
  safeEqual,
  sign,
  verify,
  type ClientPayload,
  type CodePayload,
} from "@/lib/mcp/oauth";

// The OAuth authorize step for the remote MCP endpoint. The owner proves who
// they are by entering MCP_API_TOKEN once; the client then gets a short-lived
// authorization code bound to its PKCE challenge.

const PARAMS = [
  "response_type",
  "client_id",
  "redirect_uri",
  "code_challenge",
  "code_challenge_method",
  "state",
  "scope",
  "resource",
] as const;

type Params = Partial<Record<(typeof PARAMS)[number], string>>;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function html(body: string, status = 200) {
  return new Response(
    `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Connect to Fuinnosho</title>
<style>
  :root { color-scheme: light dark; }
  body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 24px; display: flex; justify-content: center; }
  main { max-width: 420px; width: 100%; }
  h1 { font-size: 1.4rem; margin: 0 0 8px; }
  p { line-height: 1.5; opacity: 0.85; }
  label { display: block; font-weight: 600; margin: 20px 0 6px; }
  input[type=password] { width: 100%; box-sizing: border-box; font-size: 16px; padding: 12px; border-radius: 10px; border: 1px solid #8886; background: transparent; color: inherit; }
  button { margin-top: 16px; width: 100%; font-size: 16px; padding: 12px; border-radius: 10px; border: 0; background: #d97706; color: white; font-weight: 600; }
  .error { color: #dc2626; font-weight: 600; }
  code { font-size: 0.9em; }
</style>
</head>
<body><main>${body}</main></body>
</html>`,
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy": "frame-ancestors 'none'",
      },
    }
  );
}

function errorPage(message: string, status = 400) {
  return html(
    `<h1>Can't connect</h1><p class="error">${escapeHtml(message)}</p>`,
    status
  );
}

/** Returns an error message, or null when the request is valid. */
function validate(params: Params): string | null {
  if (!getMcpApiToken()) return "MCP_API_TOKEN is not set on the server.";
  if (params.response_type !== "code") return "response_type must be code.";
  const client = verify<ClientPayload>("client", params.client_id);
  if (!client) return "Unknown client. Remove the connector and add it again.";
  if (!params.redirect_uri || !redirectUriMatches(client.redirect_uris, params.redirect_uri)) {
    return "The redirect URI does not match the registered client.";
  }
  if (!params.code_challenge || params.code_challenge_method !== "S256") {
    return "PKCE with S256 is required.";
  }
  return null;
}

function form(params: Params, error?: string) {
  const client = verify<ClientPayload>("client", params.client_id);
  const name = client?.client_name || "An AI app";
  const hidden = PARAMS.filter((k) => params[k] !== undefined)
    .map(
      (k) =>
        `<input type="hidden" name="${k}" value="${escapeHtml(params[k] as string)}">`
    )
    .join("\n");
  return html(
    `<h1>Connect to Fuinnosho</h1>
<p><strong>${escapeHtml(name)}</strong> wants to read and change your film, gear and trip inventory.</p>
${error ? `<p class="error">${escapeHtml(error)}</p>` : ""}
<form method="post" action="/api/oauth/authorize">
${hidden}
<label for="token">Access token</label>
<input id="token" name="token" type="password" autocomplete="current-password" required autofocus>
<p style="font-size:0.9rem">This is the <code>MCP_API_TOKEN</code> value set in the Vercel project.</p>
<button type="submit">Allow access</button>
</form>`,
    error ? 401 : 200
  );
}

export function GET(req: Request) {
  const url = new URL(req.url);
  const params: Params = {};
  for (const k of PARAMS) {
    const v = url.searchParams.get(k);
    if (v !== null) params[k] = v;
  }
  const problem = validate(params);
  if (problem) return errorPage(problem);
  return form(params);
}

export async function POST(req: Request) {
  const data = await req.formData();
  const params: Params = {};
  for (const k of PARAMS) {
    const v = data.get(k);
    if (typeof v === "string") params[k] = v;
  }
  const problem = validate(params);
  if (problem) return errorPage(problem);

  const token = data.get("token");
  const expected = getMcpApiToken()!;
  if (typeof token !== "string" || !safeEqual(token.trim(), expected)) {
    return form(params, "That token is not right. Check MCP_API_TOKEN in Vercel.");
  }

  const code = sign("code", {
    client_id: params.client_id!,
    redirect_uri: params.redirect_uri!,
    code_challenge: params.code_challenge!,
    scope: params.scope,
    exp: nowSeconds() + CODE_TTL_SECONDS,
  } satisfies CodePayload);

  const redirect = new URL(params.redirect_uri!);
  redirect.searchParams.set("code", code);
  if (params.state) redirect.searchParams.set("state", params.state);

  return new Response(null, {
    status: 302,
    headers: { Location: redirect.toString(), "Cache-Control": "no-store" },
  });
}
