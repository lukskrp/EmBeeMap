export type GameDataSeverity = "error" | "warning" | "info";

export interface GameDataFix {
  label: string;
  kind: string;
  payload?: unknown;
}

export interface GameDataDiagnostic {
  code: string;
  severity: GameDataSeverity;
  file: string;
  block?: string;
  blockIndex?: number;
  key?: string;
  valueIndex?: number;
  line?: number;
  message: string;
  fix?: GameDataFix;
}

export interface DiagnosticSummary {
  errors: number;
  warnings: number;
  infos: number;
  byCode: Record<string, number>;
  blocking: boolean;
}

const severityOrder: Record<GameDataSeverity, number> = { error: 0, warning: 1, info: 2 };

export function createDiagnostic(
  input: Omit<GameDataDiagnostic, "severity"> & { severity?: GameDataSeverity },
): GameDataDiagnostic {
  return { severity: "warning", ...input };
}

/** Stable ordering: file, severity, line, code, key. */
export function sortDiagnostics(diagnostics: GameDataDiagnostic[]): GameDataDiagnostic[] {
  return [...diagnostics].sort((a, b) =>
    a.file.localeCompare(b.file)
    || severityOrder[a.severity] - severityOrder[b.severity]
    || (a.line ?? 0) - (b.line ?? 0)
    || a.code.localeCompare(b.code)
    || (a.key ?? "").localeCompare(b.key ?? ""));
}

export function summarizeDiagnostics(diagnostics: GameDataDiagnostic[]): DiagnosticSummary {
  const byCode: Record<string, number> = {};
  let errors = 0, warnings = 0, infos = 0;
  for (const d of diagnostics) {
    byCode[d.code] = (byCode[d.code] ?? 0) + 1;
    if (d.severity === "error") errors++;
    else if (d.severity === "warning") warnings++;
    else infos++;
  }
  return { errors, warnings, infos, byCode, blocking: errors > 0 };
}

export function formatDiagnostic(d: GameDataDiagnostic): string {
  const where = [d.file, d.block, d.key].filter(Boolean).join(" / ");
  return `${d.severity.toUpperCase()} ${d.code}${where ? ` (${where})` : ""}: ${d.message}`;
}

export function stripToErrorCodes(diagnostics: GameDataDiagnostic[]): string[] {
  return diagnostics.filter(d => d.severity === "error").map(d => d.code);
}
