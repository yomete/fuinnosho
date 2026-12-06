import {
  authorizationServerMetadata,
  CORS_HEADERS,
  jsonResponse,
  publicOrigin,
} from "@/lib/mcp/oauth";

// RFC 8414 authorization server metadata for the remote MCP endpoint.
export function GET(req: Request) {
  return jsonResponse(authorizationServerMetadata(publicOrigin(req)));
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
