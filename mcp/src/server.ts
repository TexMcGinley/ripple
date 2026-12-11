// The MCP server: lists Ripple's tools and runs them. After every call it
// tells the app what the agent did (POST /api/agent/activity), so the Agent
// tab can show it live.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { AGENT_TEXT, AGENT_TOOLS, API } from "@ripple/shared";
import type { AgentActivityBody } from "@ripple/shared";
import { ToolError } from "./http.js";
import { TOOLS, toolByName, type ToolContext } from "./tools.js";
import { ToolInputError, isRecord } from "./validate.js";

export const SERVER_INFO = { name: "ripple", version: "0.1.0" };

/** The tool list as MCP clients see it. */
export function toolList() {
  return TOOLS.map((tool) => ({
    name: tool.name,
    description: AGENT_TOOLS[tool.name].description,
    inputSchema: tool.inputSchema,
    annotations: { readOnlyHint: tool.readOnly, openWorldHint: false },
  }));
}

/** A short, one-line form of a tool's input for the activity list. */
export function shortInput(args: Record<string, unknown>): string {
  const text = JSON.stringify(args);
  return text === "{}" ? "" : text.length > 160 ? `${text.slice(0, 157)}...` : text;
}

async function report(ctx: ToolContext, body: AgentActivityBody): Promise<void> {
  try {
    await ctx.http.request(body.tool, API.agentActivity, { method: "POST", body });
  } catch {
    // The app is not running or not reachable: nothing to show it in.
  }
}

/** Runs one tool call and reports it. Bad input and app errors come back as tool errors with a plain message. */
export async function callTool(ctx: ToolContext, name: string, rawArgs: unknown): Promise<CallToolResult> {
  const args = isRecord(rawArgs) ? rawArgs : {};
  const tool = toolByName(name);
  if (!tool) return { isError: true, content: [{ type: "text", text: `Unknown tool: ${name}.` }] };
  try {
    const result = await tool.run(ctx, args);
    await report(ctx, { tool: name, input: shortInput(args), result: result.summary, ok: true, scenarioId: result.createdId ?? null });
    return {
      content: [
        { type: "text", text: result.summary },
        { type: "text", text: JSON.stringify(result.data, null, 2) },
      ],
    };
  } catch (error) {
    const known = error instanceof ToolError || error instanceof ToolInputError;
    const message = known ? error.message : error instanceof Error ? error.message : String(error);
    if (message !== AGENT_TEXT.notRunning) await report(ctx, { tool: name, input: shortInput(args), result: message, ok: false });
    return { isError: true, content: [{ type: "text", text: message }] };
  }
}

export function createMcpServer(ctx: ToolContext): Server {
  const server = new Server(SERVER_INFO, { capabilities: { tools: {} }, instructions: AGENT_TEXT.instructions });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: toolList() }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => callTool(ctx, request.params.name, request.params.arguments));
  return server;
}
