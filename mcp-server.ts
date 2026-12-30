#!/usr/bin/env node

// All logging goes to stderr. Nothing may ever write to stdout except the
// transport — stdout carries the JSON-RPC stream.

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

import {
  createConfiguredToolRunner,
  MCP_SERVER_VERSION,
  TOOL_DEFINITIONS,
} from "./src/lib/mcp/tools.js";

const server = new Server(
  { name: "fuinnosho-film-inventory", version: MCP_SERVER_VERSION },
  { capabilities: { tools: {} } }
);
const runTool = createConfiguredToolRunner();

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: TOOL_DEFINITIONS,
}));
server.setRequestHandler(CallToolRequestSchema, (request) =>
  runTool(request.params.name, request.params.arguments)
);

server.connect(new StdioServerTransport()).then(() => {
  console.error("Film Inventory MCP server running on stdio");
}).catch(console.error);
