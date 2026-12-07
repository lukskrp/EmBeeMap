// Named project snapshots (Phase 5): full-project sidecar files in the
// project's `snapshots/` dir (`<name>.embeemap.json` — directly openable).
// Restoring is an explicit whole-file replacement, so the validate-delta gate
// does not apply; every read re-validates via parseProjectFile.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { loadProjectFile, type LoadedProject } from "../project";
import { parseProjectFile } from "../../../src/lib/projectFile";
import { CodedError } from "../envelope";
import type { OutTarget } from "./common";

export const SNAPSHOT_NAME_RE = /^[\w-]{1,48}$/;

function checkName(name: unknown): string {
  if (typeof name !== "string" || !SNAPSHOT_NAME_RE.test(name)) {
    throw new CodedError("USAGE", `snapshot name must match [A-Za-z0-9_-]{1,48} (got ${typeof name === "string" ? `"${name}"` : "nothing"})`);
  }
  return name;
}

export function snapshotDirOf(projectPath: string): string {
  return join(dirname(projectPath), "snapshots");
}

export function snapshotSaveOp(projectPath: string, name: string): Record<string, unknown> {
  const clean = checkName(name);
  const proj = loadProjectFile(projectPath); // validates the source project
  const dir = snapshotDirOf(projectPath);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${clean}.embeemap.json`);
  const existed = existsSync(path);
  const text = readFileSync(projectPath, "utf8"); // byte-identical copy
  writeFileSync(path, text);
  return { kind: "snapshot-save", name: clean, path, bytes: text.length, updated: existed };
}

export function snapshotListOp(projectPath: string): Record<string, unknown> {
  const dir = snapshotDirOf(projectPath);
  let names: string[] = [];
  try {
    names = readdirSync(dir).filter((f) => f.endsWith(".embeemap.json"));
  } catch {
    names = []; // no snapshots dir yet
  }
  const snapshots = names
    .map((f) => {
      const path = join(dir, f);
      try {
        const st = statSync(path);
        const parsed = JSON.parse(readFileSync(path, "utf8")) as { savedAt?: unknown };
        return {
          name: basename(f, ".embeemap.json"),
          path,
          savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : null,
          bytes: st.size,
        };
      } catch {
        return null;
      }
    })
    .filter((s): s is NonNullable<typeof s> => s !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
  return { kind: "snapshot-list", count: snapshots.length, snapshots };
}

export function snapshotDeleteOp(projectPath: string, name: string): Record<string, unknown> {
  const clean = checkName(name);
  const path = join(snapshotDirOf(projectPath), `${clean}.embeemap.json`);
  if (!existsSync(path)) throw new CodedError("USAGE", `no snapshot "${clean}" for this project`);
  rmSync(path);
  return { kind: "snapshot-delete", name: clean, remaining: (snapshotListOp(projectPath) as { count: number }).count };
}

export function snapshotRestoreOp(
  proj: LoadedProject,
  target: OutTarget,
  name: string
): Record<string, unknown> {
  if (target.kind === "stdout") throw new CodedError("USAGE", "snapshot_restore needs --out or --in-place");
  const clean = checkName(name);
  const path = join(snapshotDirOf(proj.source), `${clean}.embeemap.json`);
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    throw new CodedError("USAGE", `no snapshot "${clean}" for this project`);
  }
  try {
    parseProjectFile(text); // validate before touching the target
  } catch (e) {
    throw new CodedError("VALIDATION", `snapshot "${clean}" is corrupt: ${e instanceof Error ? e.message : String(e)}`);
  }
  const dest = target.kind === "in-place" ? proj.source : target.path;
  try {
    writeFileSync(dest, text);
  } catch {
    throw new CodedError("IO", `cannot write ${dest}`);
  }
  return { kind: "snapshot-restore", name: clean, from: path, path: dest, bytes: text.length };
}
