// Phase 3 gate: drive the actual stdio MCP server through a JSON-RPC client —
// initialize, tools/list, and tools/call (read + write + refusal paths).
import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const td = (n: string) => join(here, "..", "testdata", n);
const dist = join(here, "..", "dist", "server.js");
const original = readFileSync(td("minimal-valid.embeemap.json"), "utf8");

interface RpcResult {
  jsonrpc: string;
  id: number;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

class McpClient {
  private child: ChildProcessWithoutNullStreams | null = null;
  private buffer = "";
  private pending = new Map<number, (r: RpcResult) => void>();
  private nextId = 1;

  start(): void {
    if (this.child) return;
    this.child = spawn(process.execPath, [dist], { stdio: ["pipe", "pipe", "pipe"] });
    this.child.stdout.on("data", (chunk: Buffer) => {
      this.buffer += chunk.toString("utf8");
      let nl = this.buffer.indexOf("\n");
      while (nl >= 0) {
        const line = this.buffer.slice(0, nl);
        this.buffer = this.buffer.slice(nl + 1);
        if (line.trim()) {
          const msg = JSON.parse(line) as RpcResult;
          const cb = this.pending.get(msg.id);
          if (cb) { this.pending.delete(msg.id); cb(msg); }
        }
        nl = this.buffer.indexOf("\n");
      }
    });
  }

  stop(): void {
    if (this.child) { this.child.stdin.end(); this.child.kill(); this.child = null; }
  }

  request(method: string, params?: Record<string, unknown>): Promise<RpcResult> {
    this.start();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`MCP timeout: ${method}`)), 15000);
      this.pending.set(id, (r) => { clearTimeout(timer); resolve(r); });
      this.child!.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  }

  notify(method: string): void {
    this.start();
    this.child!.stdin.write(JSON.stringify({ jsonrpc: "2.0", method }) + "\n");
  }

  async call(name: string, args: Record<string, unknown>): Promise<{ isError: boolean; envelope: Record<string, unknown> }> {
    const r = await this.request("tools/call", { name, arguments: args });
    expect(r.error).toBeUndefined();
    const content = r.result?.content as Array<{ type: string; text: string }> | undefined;
    expect(Array.isArray(content)).toBe(true);
    expect(content?.[0].type).toBe("text");
    return { isError: r.result?.isError === true, envelope: JSON.parse(content![0].text) as Record<string, unknown> };
  }
}

describe("MCP stdio server", () => {
  const client = new McpClient();
  beforeAll(() => {
    mkdirSync(join(here, "..", "dist"), { recursive: true });
    buildSync({
      entryPoints: [join(here, "..", "src", "server.ts")],
      bundle: true, platform: "node", format: "esm", target: "node20",
      outfile: dist, logLevel: "silent",
    });
    expect(existsSync(dist)).toBe(true);
  }, 120000);
  afterAll(() => client.stop());

  it("initialize advertises tools capability", async () => {
    const r = await client.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    expect(r.result?.protocolVersion).toBe("2025-06-18");
    expect(r.result?.capabilities).toMatchObject({ tools: {} });
    expect(r.result?.serverInfo).toMatchObject({ name: "embeemap" });
    client.notify("notifications/initialized");
  });

  it("tools/list exposes all read and write tools with JSON Schema", async () => {
    const r = await client.request("tools/list");
    const tools = r.result?.tools as Array<{ name: string; description: string; inputSchema: { type: string; properties: Record<string, unknown> } }>;
    expect(tools.length).toBe(16);
    for (const t of tools) {
      expect(t.name).toBeTruthy();
      expect(t.description.length).toBeGreaterThan(10);
      expect(t.inputSchema.type).toBe("object");
      expect(t.inputSchema.properties).toBeTruthy();
    }
    expect(tools.map((t) => t.name)).toContain("brush_cut");
    expect(tools.map((t) => t.name)).toContain("project_validate");
  });

  it("tools/call validate + inspect come back as envelopes", async () => {
    const v = await client.call("project_validate", { project: td("minimal-valid.embeemap.json") });
    expect(v.isError).toBe(false);
    expect(v.envelope).toMatchObject({ ok: true, data: { errorCount: 0, warningCount: 2 } });
    const i = await client.call("project_inspect", { project: td("minimal-valid.embeemap.json") });
    expect(i.isError).toBe(false);
    expect((i.envelope.data as Record<string, unknown>).mapName).toBe("fixture_minimal");
  });

  it("tools/call brick_place writes a new file and leaves the input untouched", async () => {
    const out = td("tmp/mcp-brick.embeemap.json");
    mkdirSync(dirname(out), { recursive: true });
    const r = await client.call("brick_place", {
      project: td("minimal-valid.embeemap.json"), out,
      brick: "floor", at: [600, 600, 16],
    });
    expect(r.isError).toBe(false);
    expect(r.envelope.data).toMatchObject({ kind: "brick", id: "floor", count: 1 });
    expect(existsSync(out)).toBe(true);
    expect(readFileSync(out, "utf8")).toContain('"brick": "floor"');
    expect(readFileSync(td("minimal-valid.embeemap.json"), "utf8")).toBe(original);
  });

  it("tools/call kit_place is refused by the validation gate (isError true)", async () => {
    const out = td("tmp/mcp-never.embeemap.json");
    const r = await client.call("kit_place", {
      project: td("minimal-valid.embeemap.json"), out,
      kit: "capture-point", at: [400, 400, 0], side: 1,
    });
    expect(r.isError).toBe(true);
    expect(r.envelope).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(String(r.envelope.error)).toMatch(/E3/);
    expect(existsSync(out)).toBe(false);
  });

  it("unknown tool names return an MCP error result, not a crash", async () => {
    const r = await client.call("no_such_tool", {});
    expect(r.isError).toBe(true);
    expect(r.envelope.code).toBe("USAGE");
  });

  it("unknown JSON-RPC methods return -32601", async () => {
    const r = await client.request("no/such/method");
    expect(r.error?.code).toBe(-32601);
  });
});
