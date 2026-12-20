// Phase 3 gate: drive the actual stdio MCP server through a JSON-RPC client —
// initialize, tools/list, and tools/call (read + write + refusal paths).
import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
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
    expect(tools.length).toBe(67);
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(["generate_map", "architecture_place", "layout_scan"]));
    for (const t of tools) {
      expect(t.name).toBeTruthy();
      expect(t.description.length).toBeGreaterThan(10);
      expect(t.inputSchema.type).toBe("object");
      expect(t.inputSchema.properties).toBeTruthy();
    }
    expect(tools.map((t) => t.name)).toContain("brush_cut");
    expect(tools.map((t) => t.name)).toContain("project_validate");
    expect(tools.map((t) => t.name)).toContain("run_recipe");
    expect(tools.map((t) => t.name)).toContain("selection_save");
    expect(tools.map((t) => t.name)).toContain("stamp_place");
    expect(tools.map((t) => t.name)).toContain("mirror_brushes");
    expect(tools.map((t) => t.name)).toContain("snapshot_save");
    expect(tools.map((t) => t.name)).toContain("bsp_scan");
    expect(tools.map((t) => t.name)).toContain("bsp_import");
  });

  it("generates a dry-run report over stdio and rejects CLI-only output", async () => {
    const r = await client.call("generate_map", { layout: { version: 1, seed: 42 }, dryRun: true });
    expect(r.envelope).toMatchObject({ ok: true, data: { graph: expect.anything(), counts: expect.anything() } });
    const bad = await client.call("generate_map", { stdout: true });
    expect(bad.envelope).toMatchObject({ ok: false, code: "USAGE" });
  });

  it("tools/call validate + inspect come back as envelopes", async () => {
    const v = await client.call("project_validate", { project: td("minimal-valid.embeemap.json") });
    expect(v.isError).toBe(false);
    expect(v.envelope).toMatchObject({ ok: true, data: { errorCount: 0, warningCount: 6 } });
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

  it("AGENT EXERCISE: validate -> refused kit (E3) -> add Objective2 -> kit -> validate -> exports", async () => {
    const base = td("minimal-valid.embeemap.json");
    const pObj = td("tmp/exercise-objective.embeemap.json");
    const pFull = td("tmp/exercise-full.embeemap.json");
    mkdirSync(td("tmp"), { recursive: true });
    rmSync(pFull, { force: true });
    rmSync(pObj, { force: true });

    // 1. Baseline: clean (warnings about small spawn counts only).
    const v0 = await client.call("project_validate", { project: base });
    expect(v0.envelope).toMatchObject({ ok: true, data: { errorCount: 0, warningCount: 6 } });

    // 2. Kit drop is gated: capture-point stamps objective 2, which doesn't exist.
    const refused = await client.call("kit_place", { project: base, out: pFull, kit: "capture-point", at: [400, 400, 0], side: 1 });
    expect(refused.isError).toBe(true);
    expect(String(refused.envelope.error)).toMatch(/E3/);
    expect(existsSync(pFull)).toBe(false);

    // 3. Add Objective2 to Team 1's siege block (the missing step the skill warns about).
    const added = await client.call("siege_objective_add", {
      project: base, out: pObj, team: "team1", index: 2,
      goalname: "Capture the point", final: 0,
      message_team1: "Point captured!", message_team2: "Point lost!",
    });
    expect(added.isError).toBe(false);
    expect(added.envelope.data).toMatchObject({ kind: "siege-objective-add", block: "Alpha", index: 2 });

    // 4. Now the kit lands and is pre-linked with a fresh stem + group.
    const kit = await client.call("kit_place", { project: pObj, out: pFull, kit: "capture-point", at: [400, 400, 0], side: 1 });
    expect(kit.isError).toBe(false);
    expect(kit.envelope.data).toMatchObject({ kind: "kit", id: "capture-point", stem: "cap" });
    expect(readFileSync(pFull, "utf8")).toContain("trigger_capture");

    // 5. Final validation is clean, and both artifacts derive from the project.
    const v1 = await client.call("project_validate", { project: pFull });
    expect(v1.envelope).toMatchObject({ ok: true, data: { errorCount: 0 } });
    const map = await client.call("map_export", { project: pFull });
    expect(map.isError).toBe(false);
    expect(String((map.envelope.data as Record<string, unknown>).text)).toContain("trigger_capture");
    const siege = await client.call("siege_export", { project: pFull });
    expect(siege.isError).toBe(false);
    expect(String((siege.envelope.data as Record<string, unknown>).text)).toContain("Objective2");
  });

  it("unknown JSON-RPC methods return -32601", async () => {
    const r = await client.request("no/such/method");
    expect(r.error?.code).toBe(-32601);
  });
});
