import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { createMcpSupabaseClient } from "@/lib/mcp/supabase";
import {
  createToolHandlers,
  runTool,
  TOOL_DEFINITIONS,
  jsonSchemaObjectToZodRawShape,
  type MCPToolResult,
} from "@/lib/mcp/tools";
import { verifyMcpCredential } from "@/lib/mcp/oauth";

const handler = createMcpHandler(
  (server) => {
    const { supabase, userId } = createMcpSupabaseClient();
    const tools = createToolHandlers(supabase, userId);

    for (const def of TOOL_DEFINITIONS) {
      server.registerTool(def.name, {
        description: def.description,
        inputSchema: jsonSchemaObjectToZodRawShape(def.inputSchema),
      }, async (args) => {
        return (await runTool(tools, def.name, args)) as MCPToolResult & {
          [key: string]: unknown;
        };
      });
    }
  },
  {
    capabilities: { tools: {} },
  },
  {
    basePath: "/api/mcp",
    maxDuration: 60,
  }
);

// Accepts MCP_API_TOKEN itself (for agents that can set a header) or an
// access token issued by the OAuth flow under /api/oauth (for the Claude apps,
// which sign in through OAuth and cannot send a fixed header).
async function verifyToken(_req: Request, token?: string) {
  const auth = verifyMcpCredential(token);
  if (!auth) return undefined;
  return { token: token!, ...auth };
}

const authedHandler = withMcpAuth(handler, verifyToken, { required: true });

export { authedHandler as GET, authedHandler as POST, authedHandler as DELETE };
