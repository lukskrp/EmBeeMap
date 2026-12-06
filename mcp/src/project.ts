// Project file loading shared by every op that takes --project.
import { readFileSync } from "node:fs";
import { parseProjectFile, type ProjectFile } from "../../src/lib/projectFile";
import { CodedError } from "./envelope";

export interface LoadedProject {
  file: ProjectFile;
  source: string;
}

/** Read + shape-check a .embeemap.json file. Throws CodedError("IO") on any problem. */
export function loadProjectFile(path: string): LoadedProject {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    throw new CodedError("IO", `cannot read project file: ${path}`);
  }
  try {
    return { file: parseProjectFile(text), source: path };
  } catch (e) {
    throw new CodedError("IO", `invalid project file ${path}: ${e instanceof Error ? e.message : String(e)}`);
  }
}
