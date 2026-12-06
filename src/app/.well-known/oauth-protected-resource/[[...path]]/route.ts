import {
  CORS_HEADERS,
  jsonResponse,
  protectedResourceMetadata,
  publicOrigin,
} from "@/lib/mcp/oauth";

// RFC 9728 metadata for the remote MCP endpoint. Clients read it to find the
// authorization server. The catch-all also answers the path-suffixed form,
// /.well-known/oauth-protected-resource/api/mcp/mcp.
export function GET(req: Request) {
  return jsonResponse(protectedResourceMetadata(publicOrigin(req)));
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
