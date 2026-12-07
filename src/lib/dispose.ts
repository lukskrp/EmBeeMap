// Shared GPU-resource hygiene: everything a scene rebuild creates must die with it.
// Three.js never frees GL buffers implicitly — undisposed geometries/materials/
// textures accumulate per rebuild until the driver gives up (TDR on strict drivers).
import * as THREE from "three";

interface Disposable { dispose?: () => void }
interface MaybeTextured extends Disposable {
  map?: (Disposable & { userData?: { own?: boolean } }) | null;
}

/**
 * Deep-dispose a discarded scene graph: geometries, materials (single or array),
 * and only those textures explicitly flagged `userData.own` (shared/index-cached
 * textures stay alive — their cache owns them and evicts with dispose).
 */
export function disposeObject(root: THREE.Object3D): void {
  root.traverse((o) => {
    const geo = (o as unknown as { geometry?: Disposable & { userData?: { shared?: boolean } } }).geometry;
    // Session-cached model geometries are shared across rebuilds + ghosts —
    // the model cache owns them (evicts when the owning .pk3 is removed).
    if (geo && !geo.userData?.shared && typeof geo.dispose === "function") geo.dispose();
    const mat = (o as unknown as { material?: unknown }).material;
    const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
    for (const m of mats) {
      const mm = m as MaybeTextured;
      if (mm.map && mm.map.userData?.own && typeof mm.map.dispose === "function") mm.map.dispose();
      if (typeof mm.dispose === "function") mm.dispose();
    }
  });
}
