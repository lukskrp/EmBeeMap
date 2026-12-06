// embee: headless CLI for EmBeeMap project files. Read-only except for
// explicit --out writes (copies-first: never overwrites the input).
//
//   embee [--json] <command> [options]
//   validate --project F            run the app validator
//   inspect --project F             counts, bbox, spawns, objectives
//   export-map --project F (--out F | --stdout)
//   export-siege --project F (--out F | --stdout)
//   palette [--search q]            droppable entities + NPCs
//   registry [--classname C]        entity definitions
//   help [command] | version
//
// Exit codes: 0 ok (warnings allowed) · 1 validation errors · 2 usage/IO errors.
// --json prints one envelope JSON object to stdout (except --stdout raw artifacts).
import { validateOp } from "./ops/validate";
import { inspectOp } from "./ops/inspect";
import { exportMapOp, exportSiegeOp } from "./ops/export";
import { paletteOp } from "./ops/palette";
import { registryOp } from "./ops/registry";
import { loadProjectFile } from "./project";
import { CodedError, type Envelope } from "./envelope";
import appPkg from "../../package.json";

const VERSION = (appPkg as { version?: string }).version ?? "0.1.0";

type GlobalFlags = { json: boolean; help: boolean };

function parseArgs(argv: string[]): { cmd: string; rest: string[]; flags: GlobalFlags; opts: Record<string, string | true> } {
  const rest: string[] = [];
  const opts: Record<string, string | true> = {};
  let json = false;
  let help = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") { json = true; continue; }
    if (a === "--help" || a === "-h") { help = true; continue; }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq >= 0) {
        opts[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const key = a.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("--")) { opts[key] = next; i++; }
        else opts[key] = true;
      }
      continue;
    }
    rest.push(a);
  }
  const [cmd, ...tail] = rest;
  return { cmd: cmd ?? "", rest: tail, flags: { json, help }, opts };
}

function optString(opts: Record<string, string | true>, name: string): string | undefined {
  const v = opts[name];
  return typeof v === "string" ? v : undefined;
}

function usageError(message: string): never {
  throw new CodedError("USAGE", message);
}

const HELP: Record<string, string> = {
  "": `embee — headless CLI for EmBeeMap projects
usage: embee [--json] <command> [options]
  validate --project F              run the app validator
  inspect --project F               counts, bbox, spawns, objectives
  export-map --project F (--out F | --stdout)
  export-siege --project F (--out F | --stdout)
  palette [--search q]              droppable entities + NPCs
  registry [--classname C]          entity definitions
  help [command] | version
exit codes: 0 ok · 1 validation errors · 2 usage/IO errors`,
  validate: "usage: embee [--json] validate --project <file.embeemap.json>",
  inspect: "usage: embee [--json] inspect --project <file.embeemap.json>",
  "export-map": "usage: embee export-map --project <file> (--out <file.map> | --stdout)",
  "export-siege": "usage: embee export-siege --project <file> (--out <file.siege> | --stdout)",
  palette: "usage: embee [--json] palette [--search <query>]",
  registry: "usage: embee [--json] registry [--classname <classname>]",
};

function humanIssues(env: Envelope<unknown>): string[] {
  const lines: string[] = [];
  for (const e of env.validation.errors) lines.push(`${e.code} [error] ${e.message}`);
  for (const w of env.validation.warnings) lines.push(`${w.code} [${w.severity}] ${w.message}`);
  return lines;
}

function printHuman(cmd: string, env: Envelope<unknown>, extra: { out?: string }): void {
  if (cmd === "validate") {
    for (const l of humanIssues(env)) console.log(l);
    const n = env.validation.errors.length, m = env.validation.warnings.length;
    console.log(`${n} error${n === 1 ? "" : "s"}, ${m} warning${m === 1 ? "" : "s"}`);
    return;
  }
  if (cmd === "inspect") {
    const d = env.data as { mapName: string; worldBrushes: number; entities: number; bbox: { min: number[]; max: number[] } | null; spawns: { team1: number; team2: number }; intermissions: number; objectives: number; entitiesByClass: Record<string, number> };
    console.log(`map: ${d.mapName}`);
    console.log(`world brushes: ${d.worldBrushes}  entities: ${d.entities}`);
    console.log(`bbox: ${d.bbox ? `[${d.bbox.min.join(", ")}] → [${d.bbox.max.join(", ")}]` : "(empty)"}`);
    console.log(`spawns: T1=${d.spawns.team1} T2=${d.spawns.team2}  intermissions: ${d.intermissions}  objectives: ${d.objectives}`);
    return;
  }
  if (cmd === "export-map" || cmd === "export-siege") {
    const d = env.data as { path: string | null; bytes: number } | null;
    if (extra.out === "-") return; // artifact already on stdout
    if (d?.path) console.log(`wrote ${d.path} (${d.bytes} bytes)`);
    for (const l of humanIssues(env)) console.log(l);
    return;
  }
  if (cmd === "palette") {
    for (const e of (env.data ?? []) as { classname: string; category: string; hint: string }[]) {
      console.log(`${e.classname} — ${e.category}${e.hint ? ` — ${e.hint}` : ""}`);
    }
    return;
  }
  if (cmd === "registry") {
    console.log(JSON.stringify(env.data, null, 2));
    return;
  }
}

async function main(): Promise<number> {
  const { cmd, rest, flags, opts } = parseArgs(process.argv.slice(2));
  if (cmd === "" || flags.help) {
    const topic = cmd === "" ? "" : cmd;
    if (topic && !(topic in HELP)) return usageError(`unknown command "${topic}". ${HELP[""]}`);
    console.log(HELP[topic] ?? HELP[""]);
    return 0;
  }
  if (cmd === "version") {
    console.log(`embeemap-mcp 0.1.0 (app ${VERSION})`);
    return 0;
  }
  try {
    if (rest.length > 0) return usageError(`unexpected argument "${rest[0]}"`);
    const needOut = cmd === "export-map" || cmd === "export-siege";
    if (needOut && opts["out"] !== undefined && opts["stdout"] !== undefined) {
      return usageError("--out and --stdout are mutually exclusive");
    }
    const out = opts["stdout"] !== undefined ? "-" : optString(opts, "out");
    switch (cmd) {
      case "validate":
      case "inspect":
      case "export-map":
      case "export-siege": {
        const project = optString(opts, "project");
        if (!project) return usageError(`missing --project <file> (${HELP[cmd]})`);
        if (opts["search"] !== undefined || opts["classname"] !== undefined) {
          return usageError(`--search/--classname do not apply to ${cmd}`);
        }
        if (!needOut && out !== undefined) return usageError(`--out/--stdout only apply to export-map and export-siege`);
        const proj = loadProjectFile(project);
        let env: Envelope<unknown>;
        if (cmd === "validate") env = validateOp(proj);
        else if (cmd === "inspect") env = inspectOp(proj);
        else if (cmd === "export-map") env = exportMapOp(proj, out) as Envelope<unknown>;
        else env = exportSiegeOp(proj, out) as Envelope<unknown>;
        const failed = env.validation.errors.length > 0;
        if (flags.json) {
          console.log(JSON.stringify(env));
          return failed ? 1 : 0;
        }
        if (needOut && out === "-") {
          const text = (env.data as { text?: string } | null)?.text ?? "";
          process.stdout.write(text.endsWith("\n") ? text : text + "\n");
          for (const l of humanIssues(env)) console.error(l);
          return failed ? 1 : 0;
        }
        printHuman(cmd, env, { out });
        return failed ? 1 : 0;
      }
      case "palette":
      case "registry": {
        if (opts["project"] !== undefined || opts["out"] !== undefined || opts["stdout"] !== undefined) {
          return usageError(`--project/--out/--stdout do not apply to ${cmd}`);
        }
        if (cmd === "palette" && opts["classname"] !== undefined) return usageError(`palette takes --search, not --classname`);
        if (cmd === "registry" && opts["search"] !== undefined) return usageError(`registry takes --classname, not --search`);
        const env: Envelope<unknown> = cmd === "palette"
          ? paletteOp(optString(opts, "search"))
          : registryOp(optString(opts, "classname"));
        if (flags.json) {
          console.log(JSON.stringify(env));
          return 0;
        }
        printHuman(cmd, env, {});
        return 0;
      }
      default:
        return usageError(`unknown command "${cmd}". ${HELP[""]}`);
    }
  } catch (e) {
    if (e instanceof CodedError) {
      if (flags.json) console.log(JSON.stringify({ ok: false, data: null, error: e.message, code: e.code, validation: { errors: [], warnings: [] } }));
      else console.error(`error: ${e.message}`);
      return 2;
    }
    throw e;
  }
}

const code = await main();
process.exit(code);
