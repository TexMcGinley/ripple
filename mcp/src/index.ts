// npm run mcp: Ripple's MCP server over stdio. It talks to the running app at
// RIPPLE_URL (default http://localhost:4400). stdout carries MCP messages
// only; notes go to stderr.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { DEFAULT_RIPPLE_URL } from "@ripple/shared";
import { RippleHttp } from "./http.js";
import { RunTracker } from "./runs.js";
import { createMcpServer } from "./server.js";
import { WAIT_MS } from "./tools.js";

const url = process.env.RIPPLE_URL?.trim() || DEFAULT_RIPPLE_URL;
const server = createMcpServer({ http: new RippleHttp(url), runs: new RunTracker(), waitMs: WAIT_MS, pollMs: 2000, cache: {} });
await server.connect(new StdioServerTransport());
console.error(`Ripple MCP server on stdio, using the app at ${url}`);
// The client closed the pipe: stop, even if a run request is still open (the app finishes the run).
process.stdin.on("end", () => process.exit(0));
