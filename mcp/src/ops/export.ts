// export-map / export-siege: derive game artifacts from a project file.
// Mirrors the app's Save action (no validation gate — compose with `validate`).
import { writeFileSync } from "node:fs";
import { serializeMap } from "../../../src/lib/mapParser";
import { exportSiege } from "../../../src/lib/siegeExport";
import type { LoadedProject } from "../project";
import { CodedError, fail, ok, type Envelope } from "../envelope";

export interface ExportData {
  path: string | null;
  bytes: number;
  stdout: boolean;
  /** Artifact text; present only when printing to stdout. */
  text?: string;
}

function writeOrStdout(out: string | undefined, text: string, suffix: string): ExportData {
  if (out === "-") return { path: null, bytes: text.length, stdout: true, text };
  if (!out) throw new CodedError("USAGE", `missing --out <file> (or --stdout to print the ${suffix})`);
  try {
    writeFileSync(out, text, "utf8");
  } catch {
    throw new CodedError("IO", `cannot write ${out}`);
  }
  return { path: out, bytes: text.length, stdout: false };
}

export function exportMapOp(proj: LoadedProject, out: string | undefined): Envelope<ExportData> {
  const text = serializeMap(proj.file.mapDoc);
  return ok(writeOrStdout(out, text, ".map artifact"));
}

export function exportSiegeOp(proj: LoadedProject, out: string | undefined): Envelope<ExportData> {
  const { text, errors, warnings } = exportSiege(proj.file.siege);
  if (errors.length > 0) {
    return fail("VALIDATION", `siege export blocked: ${errors.join("; ")}`, {
      errors: errors.map((message) => ({ code: "SIEGE", severity: "error" as const, message })),
      warnings: warnings.map((message) => ({ code: "SIEGE", severity: "warn" as const, message })),
    });
  }
  const data = writeOrStdout(out, text, ".siege artifact");
  return {
    ok: true,
    data,
    error: null,
    code: null,
    validation: {
      errors: [],
      warnings: warnings.map((message) => ({ code: "SIEGE", severity: "warn" as const, message })),
    },
  };
}
