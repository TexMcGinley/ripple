// The MCP server's only way to Ripple: the running app's HTTP API. Every
// request carries X-Ripple-Client: mcp, so the app can show what the agent did.
import { AGENT_CLIENT_HEADER, AGENT_CLIENT_MCP, AGENT_TEXT, AGENT_TOOL_HEADER } from "@ripple/shared";

/** An error whose message is shown to the agent as is. */
export class ToolError extends Error {
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface RequestOptions {
  method?: "GET" | "POST";
  body?: unknown;
}

export class RippleHttp {
  readonly baseUrl: string;

  constructor(
    baseUrl: string,
    private readonly fetchImpl: FetchLike = (url, init) => fetch(url, init),
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  /** One request to the app for one tool. Not running, still loading and HTTP errors become a ToolError. */
  async request<T>(tool: string, path: string, options: RequestOptions = {}): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(this.baseUrl + path, {
        method: options.method ?? "GET",
        headers: {
          "content-type": "application/json",
          [AGENT_CLIENT_HEADER]: AGENT_CLIENT_MCP,
          [AGENT_TOOL_HEADER]: tool,
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      });
    } catch {
      throw new ToolError(AGENT_TEXT.notRunning);
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      // Something else answers on this address, or nothing that speaks JSON.
      throw new ToolError(response.ok ? AGENT_TEXT.notRunning : `Request failed (${response.status}).`, response.status);
    }
    if (!response.ok) {
      const record = typeof body === "object" && body !== null ? (body as { error?: unknown; loading?: unknown }) : {};
      if (response.status === 503 && record.loading === true) throw new ToolError(AGENT_TEXT.loading, 503);
      const message = typeof record.error === "string" && record.error ? record.error : `Request failed (${response.status}).`;
      throw new ToolError(message, response.status);
    }
    return body as T;
  }
}
