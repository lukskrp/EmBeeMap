// GPU path diagnostic (editor smoothness work): report the actual WebGL renderer so a
// "feels slow" report becomes a fact (discrete GPU vs integrated vs SwiftShader fallback).
// Pure and headless-testable — the Viewport calls it once per renderer creation.
export interface GLForInfo {
  getExtension(name: string): { UNMASKED_RENDERER_WEBGL: number } | null;
  getParameter(p: number): unknown;
  RENDERER: number;
}

/** e.g. "ANGLE (NVIDIA GeForce RTX ...)"; "unknown WebGL renderer" when masked. */
export function describeRenderer(gl: GLForInfo): string {
  try {
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    if (dbg) {
      const v = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
      if (typeof v === "string" && v) return v;
    }
    const fallback = gl.getParameter(gl.RENDERER);
    if (typeof fallback === "string" && fallback) return fallback;
    return "unknown WebGL renderer";
  } catch {
    return "unknown WebGL renderer";
  }
}

/** True for known software rasterizers (no GPU acceleration). */
export function isSoftwareRenderer(label: string): boolean {
  return /swiftshader|llvmpipe|softpipe|swrast|basic render|^software/i.test(label);
}
