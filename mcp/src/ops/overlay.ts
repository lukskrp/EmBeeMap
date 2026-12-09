// C3 overlay-score: grade a screenshot against the reference overlay at a
// named camera bookmark (0–100 edge-alignment heuristic). Read-only: the
// agent frames the bookmark pose, captures a screenshot with its own harness,
// and iterates on the number. Reference art resolves from the project's
// reference/ folder (Tauri layout); the project file's referenceImages list
// is the membership check.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";
import { normalizeBookmarks } from "../../../src/lib/bookmarks";
import { scoreOverlay, SCORE_GRID } from "../../../src/lib/overlayScore";
import { decodePngGray } from "./png";

export interface OverlayScoreArgs {
  bookmark: string;
  screenshot: string;
  reference?: string;
  size?: number;
}

function readPng(path: string, what: string): { w: number; h: number; gray: Uint8Array } {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(readFileSync(path));
  } catch {
    throw new CodedError("IO", `cannot read ${what} file: ${path}`);
  }
  try {
    return decodePngGray(bytes);
  } catch (e) {
    throw new CodedError("IO", `${what} file is not a supported PNG: ${path} (${e instanceof Error ? e.message : String(e)})`);
  }
}

/**
 * Resolve which project reference image to score against: explicit --reference
 * (must be listed), the only image when exactly one, or a USAGE error naming
 * the choices. Shared with playtest-score.
 */
export function resolveReferenceName(proj: LoadedProject, reference: string | undefined): string {
  const listed = Array.isArray(proj.file.editor?.referenceImages)
    ? (proj.file.editor.referenceImages as unknown[]).filter((n): n is string => typeof n === "string")
    : [];
  if (reference) {
    if (!listed.includes(reference)) {
      throw new CodedError("USAGE", `reference "${reference}" is not in this project (have: ${listed.length ? listed.join(", ") : "none"})`);
    }
    return reference;
  }
  if (!listed.length) {
    throw new CodedError("USAGE", "project has no reference images — drop one in the reference tab first");
  }
  if (listed.length > 1) {
    throw new CodedError("USAGE", `project has ${listed.length} reference images — pass --reference NAME (have: ${listed.join(", ")})`);
  }
  return listed[0] as string;
}

export function overlayScoreOp(proj: LoadedProject, a: OverlayScoreArgs): Record<string, unknown> {
  const marks = normalizeBookmarks(proj.file.mapDoc.cameraBookmarks);
  const hit = marks.find((b) => b.name === a.bookmark);
  if (!hit) {
    throw new CodedError("USAGE", marks.length
      ? `no camera bookmark "${a.bookmark}" (have: ${marks.map((b) => b.name).join(", ")})`
      : `project has no camera bookmarks — save one with B first`);
  }
  const refName = resolveReferenceName(proj, a.reference);
  const size = a.size ?? SCORE_GRID;
  if (!Number.isInteger(size) || size < 8 || size > 256) {
    throw new CodedError("USAGE", "--size must be an integer 8..256");
  }
  const shot = readPng(a.screenshot, "screenshot");
  const dir = dirname(proj.source);
  const ref = readPng(join(dir, "reference", refName), `reference "${refName}"`);
  const s = scoreOverlay(shot.gray, shot.w, shot.h, ref.gray, ref.w, ref.h, size);
  return {
    kind: "overlay-score",
    bookmark: { name: hit.name, pos: hit.pos, target: hit.target },
    reference: refName,
    screenshot: a.screenshot,
    ...s,
  };
}
