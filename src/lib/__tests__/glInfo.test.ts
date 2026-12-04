import { describe, expect, it } from "vitest";
import { describeRenderer, isSoftwareRenderer, type GLForInfo } from "../glInfo";

const gl = (unmasked: unknown, throws = false): GLForInfo => ({
  getExtension: (name: string) => {
    if (throws) throw new Error("no extensions");
    return name === "WEBGL_debug_renderer_info" ? { UNMASKED_RENDERER_WEBGL: 37465 } : null;
  },
  getParameter: (p: number) => {
    if (p === 37465) return unmasked;
    return "WebGL 2.0 (masked)";
  },
  RENDERER: 7937
});

describe("gpu renderer diagnostic", () => {
  it("prefers the unmasked renderer string", () => {
    expect(describeRenderer(gl("ANGLE (NVIDIA GeForce RTX 4070)"))).toBe("ANGLE (NVIDIA GeForce RTX 4070)");
  });

  it("falls back to the masked renderer string", () => {
    expect(describeRenderer(gl(undefined))).toBe("WebGL 2.0 (masked)");
  });

  it("never throws — reports unknown instead", () => {
    expect(describeRenderer(gl(null, true))).toBe("unknown WebGL renderer");
    const bothBad: GLForInfo = {
      getExtension: () => null,
      getParameter: () => 42,
      RENDERER: 7937
    };
    expect(describeRenderer(bothBad)).toBe("unknown WebGL renderer");
  });

  it("flags software rasterizers", () => {
    expect(isSoftwareRenderer("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)))")).toBe(true);
    expect(isSoftwareRenderer("WebGL 2.0 (Basic render)")).toBe(true);
    expect(isSoftwareRenderer("ANGLE (NVIDIA GeForce RTX 4070)")).toBe(false);
    expect(isSoftwareRenderer("Mesa Intel(R) UHD Graphics")).toBe(false);
  });
});
