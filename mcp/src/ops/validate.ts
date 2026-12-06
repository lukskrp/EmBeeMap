// validate: run the app's validator over a project file. Read-only.
import { validateProject } from "../../../src/lib/validation";
import type { LoadedProject } from "../project";
import { reportFromIssues, type Envelope } from "../envelope";

export interface ValidateData {
  errorCount: number;
  warningCount: number;
}

export function validateOp(proj: LoadedProject): Envelope<ValidateData> {
  const { mapDoc, siege, icarusScripts, presets, generatedSkies } = proj.file;
  const report = reportFromIssues(validateProject(mapDoc, siege, icarusScripts ?? [], presets ?? [], generatedSkies ?? []));
  return {
    ok: report.errors.length === 0,
    data: { errorCount: report.errors.length, warningCount: report.warnings.length },
    error: null,
    code: null,
    validation: report,
  };
}
