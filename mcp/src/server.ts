// MCP stdio server for EmBeeMap. JSON-RPC 2.0, newline-delimited, no SDK.
// Messages: initialize / tools/list / tools/call / ping / notifications.
// Every tools/call result is one text content item containing the shared
// envelope JSON; isError mirrors envelope.ok. Stdout carries protocol ONLY.
import { createInterface } from "node:readline";
import { TOOLS, callTool } from "./tools";
import { CodedError } from "./envelope";
import appPkg from "../../package.json";

const VERSION = (appPkg as { version?: string }).version ?? "0.1.0";
const SERVER_INFO = { name: "embeemap", version: VERSION };

type Id = string | number | null;

function send(obj: unknown): void {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

function result(id: Id, value: unknown): void {
  send({ jsonrpc: "2.0", id, result: value });
}

function error(id: Id, code: number, message: string): void {
  send({ jsonrpc: "2.0", id, error: { code, message } });
}

async function handle(msg: Record<string, unknown>): Promise<void> {
  const id = (typeof msg.id === "string" || typeof msg.id === "number" ? msg.id : null) as Id;
  const isNotification = msg.id === undefined;
  const method = typeof msg.method === "string" ? msg.method : "";
  try {
    switch (method) {
      case "initialize": {
        const params = (msg.params ?? {}) as Record<string, unknown>;
        const wanted = typeof params.protocolVersion === "string" ? params.protocolVersion : "2025-06-18";
        result(id, {
          protocolVersion: wanted,
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
        });
        return;
      }
      case "notifications/initialized":
      case "initialized":
        return; // notification — no reply
      case "ping":
        result(id, {});
        return;
      case "tools/list": {
        result(id, { tools: TOOLS });
        return;
      }
      case "tools/call": {
        const params = (msg.params ?? {}) as Record<string, unknown>;
        const name = typeof params.name === "string" ? params.name : "";
        const args = params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
          ? params.arguments as Record<string, unknown>
          : {};
        let envelope;
        try {
          envelope = callTool(name, args);
        } catch (e) {
          if (e instanceof CodedError) {
            envelope = {
              ok: false,
              data: null,
              error: e.message,
              code: e.code,
              validation: { errors: [], warnings: [] },
            };
          } else {
            throw e;
          }
        }
        result(id, {
          content: [{ type: "text", text: JSON.stringify(envelope) }],
          isError: !envelope.ok,
        });
        return;
      }
      case "shutdown":
        if (!isNotification) result(id, {});
        return;
      case "exit":
        process.exit(0);
        return;
      default:
        if (!isNotification) error(id, -32601, `Method not found: ${method}`);
    }
  } catch (e) {
    if (!isNotification) {
      error(id, -32603, `Internal error: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg: unknown;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    error(null, -32700, "Parse error: invalid JSON");
    return;
  }
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
    error(null, -32600, "Invalid Request");
    return;
  }
  void handle(msg as Record<string, unknown>);
});
