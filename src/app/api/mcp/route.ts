import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";
import { getRouteAuth, unauthorizedJson } from "@/lib/auth-server";
import { guarded } from "@/lib/route-errors";
import { OPERATIONS, runOperation, type Client, type Input } from "../../../../cli/src/core/operations";

type Message = { id?: number | string | null; method?: string; params?: { name?: string; arguments?: Input; protocolVersion?: string } };

const tools = OPERATIONS.map(({ name, description, fields }) => ({
  name, description,
  inputSchema: {
    type: "object",
    properties: Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, { type: field.type, description: field.description }])),
    required: Object.entries(fields).filter(([, field]) => field.required).map(([key]) => key),
    additionalProperties: false,
  },
}));

/** Tools go through the public API with the caller's own key, so its permission and ownership checks apply. */
async function clientFor(request: NextRequest): Promise<Client> {
  const origin = request.nextUrl.origin;
  const authorization = request.headers.get("authorization")!;
  // A Worker reaches itself through its service binding; `next dev` has plain HTTP.
  const self = process.env.NODE_ENV === "production"
    ? (await getCloudflareContext({ async: true })).env as unknown as { WORKER_SELF_REFERENCE?: { fetch: typeof fetch } }
    : null;
  return {
    baseUrl: origin,
    call: async <T>(url: string, method = "GET", body?: unknown) => {
      const init = { method, headers: { authorization, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) };
      const response = self?.WORKER_SELF_REFERENCE ? await self.WORKER_SELF_REFERENCE.fetch(`${origin}${url}`, init) : await fetch(`${origin}${url}`, init);
      const data = await response.json().catch(() => null) as { error?: unknown } | null;
      if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : `Request failed (${response.status}).`);
      return data as T;
    },
  };
}

/** A stateless Streamable HTTP MCP server, authenticated with an ibx API key. */
async function handlePOST(request: NextRequest) {
  const auth = request.headers.get("authorization") ? await getRouteAuth(request) : null;
  if (auth?.type !== "apiKey") return unauthorizedJson();
  const message = await request.json().catch(() => null) as Message | null;
  if (!message || typeof message.method !== "string") return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Send one JSON-RPC message." } }, { status: 400 });
  const { id, method, params } = message;
  if (id === undefined || id === null) return new NextResponse(null, { status: 202 });
  const reply = (body: object) => NextResponse.json({ jsonrpc: "2.0", id, ...body }, { headers: { "Cache-Control": "private, no-store" } });
  if (method === "initialize") return reply({ result: { protocolVersion: params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "ibx", version: "1.0.0" } } });
  if (method === "tools/list") return reply({ result: { tools } });
  if (method === "ping") return reply({ result: {} });
  if (method !== "tools/call") return reply({ error: { code: -32601, message: "Method not found." } });
  try {
    const result = await runOperation(await clientFor(request), params?.name ?? "", params?.arguments ?? {});
    return reply({ result: { content: [{ type: "text", text: JSON.stringify(result) }] } });
  } catch (error) {
    return reply({ result: { isError: true, content: [{ type: "text", text: error instanceof Error ? error.message : "Request failed." }] } });
  }
}

export const POST = guarded("mcp", handlePOST);
