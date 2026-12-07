// Toolbox refs for session-imported models: `model:<index key>` arms a
// misc_model drop stamped with the model's path, mirroring brick:/glass:/kit:.
export const MODEL_DROP_CLASSNAME = "misc_model";

export const modelRef = (key: string): string => `model:${key}`;

export const isModelRef = (ref: string | null | undefined): boolean =>
  typeof ref === "string" && ref.startsWith("model:");

export function modelKeyFromRef(ref: string | null | undefined): string | null {
  return isModelRef(ref) ? (ref as string).slice("model:".length) : null;
}

/** Short label for ghosts, tags and rows: the file name without directories. */
export function modelBasename(key: string): string {
  const slash = key.replace(/\\/g, "/").lastIndexOf("/");
  return slash >= 0 ? key.slice(slash + 1) : key;
}
