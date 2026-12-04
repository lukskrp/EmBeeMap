// Living-environment backdrop (Phase B): grass ground, gradient sky dome, clouds.
// Editor-only dressing — these meshes are added to the Three scene, never to mapDoc.
// Canvas textures are generated (no asset dependency, deterministic across rebuilds).
import * as THREE from "three";

export const ENV_COLORS = {
  /** Pale horizon blue — also the scene background + fog color when env is on. */
  horizon: 0xbfd9e8,
  /** Zenith blue at the top of the dome. */
  zenith: 0x3a7bd5,
  grassBase: "#4d7c3a",
  grassDark: "#3c6230",
  grassLight: "#5f9147",
};

/** Green base with two-tone speckle noise; repeats cleanly at 128 world units. */
export function makeGrassTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = S; c.height = S;
  const g = c.getContext("2d")!;
  g.fillStyle = ENV_COLORS.grassBase;
  g.fillRect(0, 0, S, S);
  // Deterministic speckle (LCG) so every rebuild looks identical.
  let seed = 1234567;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 5200; i++) {
    const v = rnd();
    g.fillStyle = v < 0.5 ? ENV_COLORS.grassDark : ENV_COLORS.grassLight;
    g.globalAlpha = 0.25 + rnd() * 0.4;
    const s = 1 + Math.floor(rnd() * 3);
    g.fillRect(Math.floor(rnd() * S), Math.floor(rnd() * S), s, s);
  }
  g.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  (tex.userData as Record<string, unknown>).own = true; // scene-owned: dies with rebuilds
  return tex;
}

/** Soft white blob cluster for billboard clouds. */
export function makeCloudTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement("canvas");
  c.width = S; c.height = S;
  const g = c.getContext("2d")!;
  const blobs: Array<[number, number, number]> = [[64, 74, 40], [38, 80, 26], [90, 80, 28], [58, 58, 30], [80, 62, 22]];
  for (const [x, y, r] of blobs) {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, "rgba(255,255,255,0.85)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  (tex.userData as Record<string, unknown>).own = true; // scene-owned: dies with rebuilds
  return tex;
}

/** Gradient sky dome (BackSide, fog-immune) centered on the map. */
export function makeSkyDome(radius: number, center: [number, number, number]): THREE.Mesh {
  const geo = new THREE.SphereGeometry(radius, 24, 16);
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const horizon = new THREE.Color(ENV_COLORS.horizon);
  const zenith = new THREE.Color(ENV_COLORS.zenith);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    // Dome-local Z is world-up (Z-up world, sphere unrotated).
    const nz = pos.getZ(i) / radius; // -1..1
    const t = Math.max(0, Math.min(1, (nz + 0.05) / 0.65));
    tmp.copy(horizon).lerp(zenith, t * t * (3 - 2 * t)); // smoothstep
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })
  );
  mesh.position.set(center[0], center[1], center[2]);
  mesh.renderOrder = -10;
  return mesh;
}

/** Deterministic cloud layout (golden-angle ring) — stable across scene rebuilds. */
export function cloudTransforms(dist: number, center: [number, number, number]): Array<{ pos: [number, number, number]; scale: number }> {
  const out: Array<{ pos: [number, number, number]; scale: number }> = [];
  for (let i = 0; i < 10; i++) {
    const a = i * 2.39996;
    const r = dist * (0.8 + 0.03 * ((i * 37) % 10));
    out.push({
      pos: [
        center[0] + Math.cos(a) * r,
        center[1] + Math.sin(a) * r,
        center[2] + dist * (0.45 + 0.02 * ((i * 53) % 10))
      ],
      scale: 260 + ((i * 29) % 5) * 90
    });
  }
  return out;
}
