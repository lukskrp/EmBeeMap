// Phase 5 headless: snapshot sidecars (save/list/restore/delete) round-trip
// against tmp project dirs; validation runs on every read.
import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { loadProjectFile } from "../src/project";
import { snapshotSaveOp, snapshotListOp, snapshotRestoreOp, snapshotDeleteOp } from "../src/ops/snapshots";
import { callTool } from "../src/tools";

const here = dirname(fileURLToPath(import.meta.url));
const td = (n: string) => join(here, "..", "testdata", n);

function tmpProject(): { dir: string; proj: string } {
  const dir = mkdtempSync(join(tmpdir(), "embee-snap-"));
  const proj = join(dir, "p.embeemap.json");
  copyFileSync(td("minimal-valid.embeemap.json"), proj);
  return { dir, proj };
}

describe("snapshot ops", () => {
  it("save/list/restore/delete round-trips through sidecar files", () => {
    const { dir, proj } = tmpProject();
    try {
      const s = snapshotSaveOp(proj, "before-terraform");
      expect(s).toMatchObject({ kind: "snapshot-save", name: "before-terraform", updated: false });
      expect(existsSync(join(dir, "snapshots", "before-terraform.embeemap.json"))).toBe(true);
      const l = snapshotListOp(proj) as unknown as { count: number; snapshots: { name: string }[] };
      expect(l.count).toBe(1);
      expect(l.snapshots[0].name).toBe("before-terraform");
      // mutate the project, then restore the snapshot over a copy
      const out = join(dir, "restored.embeemap.json");
      writeFileSync(proj, readFileSync(proj, "utf8").replace("fixture_minimal", "mutated_name"));
      const r = snapshotRestoreOp(loadProjectFile(proj), { kind: "file", path: out }, "before-terraform");
      expect(r).toMatchObject({ kind: "snapshot-restore" });
      expect(loadProjectFile(out).file.mapDoc.mapName).toBe("fixture_minimal");
      const d = snapshotDeleteOp(proj, "before-terraform");
      expect(d).toMatchObject({ kind: "snapshot-delete", remaining: 0 });
      expect(() => snapshotDeleteOp(proj, "before-terraform")).toThrow(/no snapshot/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects bad names and missing snapshots", () => {
    const { dir, proj } = tmpProject();
    try {
      expect(() => snapshotSaveOp(proj, "bad name")).toThrow(/must match/);
      expect(() => snapshotRestoreOp(loadProjectFile(proj), { kind: "file", path: join(dir, "x") }, "missing")).toThrow(/no snapshot/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("wires through callTool", () => {
    const { dir, proj } = tmpProject();
    try {
      const s = callTool("snapshot_save", { project: proj, name: "v1" }) as { ok: boolean };
      expect(s.ok).toBe(true);
      const l = callTool("snapshot_list", { project: proj }) as { ok: boolean; data: { count: number } };
      expect(l.ok).toBe(true);
      expect(l.data.count).toBe(1);
      const out = join(dir, "o.embeemap.json");
      const r = callTool("snapshot_restore", { project: proj, name: "v1", out }) as { ok: boolean };
      expect(r.ok).toBe(true);
      expect(existsSync(out)).toBe(true);
      const d = callTool("snapshot_delete", { project: proj, name: "v1" }) as { ok: boolean };
      expect(d.ok).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
