// Machine contract for every embee op (CLI JSON mode and, later, MCP tools).
// Exit codes: 0 ok (warnings allowed) · 1 validation errors · 2 usage/IO errors.
export type IssueRef = { code: string; severity: "error" | "warn" | "confirm"; message: string };

export interface ValidationReport {
  errors: IssueRef[];
  warnings: IssueRef[];
}

export type ErrorCode = "VALIDATION" | "USAGE" | "IO";

export interface Envelope<T> {
  ok: boolean;
  data: T | null;
  error: string | null;
  code: ErrorCode | null;
  validation: ValidationReport;
}

export function ok<T>(data: T, validation?: ValidationReport): Envelope<T> {
  return { ok: true, data, error: null, code: null, validation: validation ?? { errors: [], warnings: [] } };
}

export function fail<T>(code: ErrorCode, error: string, validation?: ValidationReport): Envelope<T> {
  return { ok: false, data: null, error, code, validation: validation ?? { errors: [], warnings: [] } };
}

/** Thrown for usage/IO problems; mapped to exit code 2. */
export class CodedError extends Error {
  readonly code: Exclude<ErrorCode, "VALIDATION">;
  constructor(code: Exclude<ErrorCode, "VALIDATION">, message: string) {
    super(message);
    this.code = code;
  }
}

/** Split validator issues: errors block, warns + confirms ride along as warnings. */
export function reportFromIssues(issues: Array<{ code: string; severity: string; message: string }>): ValidationReport {
  const errors: IssueRef[] = [];
  const warnings: IssueRef[] = [];
  for (const i of issues) {
    const ref: IssueRef = { code: i.code, severity: i.severity === "error" ? "error" : i.severity === "confirm" ? "confirm" : "warn", message: i.message };
    if (i.severity === "error") errors.push(ref);
    else warnings.push(ref);
  }
  return { errors, warnings };
}
