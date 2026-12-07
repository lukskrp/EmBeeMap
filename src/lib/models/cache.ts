// Session model geometry cache: indexed model bytes -> THREE geometries.
// Keyed by model key; entries remember their root so a removed .pk3 evicts
// cleanly on next access. Static formats (md3/ase/obj) become real meshes;
// skeletal formats (glm/mdr) and failures resolve to labeled-proxy status.
import * as THREE from "three";
import { assetIndex } from "../assetIndex";
import { modelCategoryOf, parseModelBytes, UnsupportedModelError, type ParsedModel } from "./index";
import { probeSkeletal } from "./glm";
import { findModelRefs, readModelBytes } from "../assets";

export interface ModelViewData {
  key: string;
  rootId: string;
  status: "mesh" | "proxy" | "missing" | "error";
  geometry?: THREE.BufferGeometry;
  bounds?: { min: [number, number, number]; max: [number, number, number] };
  triCount?: number;
  note?: string;
}

const cache = new Map<string, ModelViewData>();
const inflight = new Map<string, Promise<ModelViewData>>();
let version = 0;
export const modelCacheVersion = () => version;

function toGeometry(parsed: ParsedModel): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(parsed.positions, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(parsed.normals, 3));
  g.setIndex(new THREE.BufferAttribute(parsed.indices, 1));
  // Shared across scene rebuilds + ghosts; disposeObject skips flagged geometry.
  g.userData.shared = true;
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

function rootAlive(rootId: string): boolean {
  return assetIndex.roots.some((r) => r.id === rootId);
}

async function resolve(key: string): Promise<ModelViewData> {
  version++;
  const refs = findModelRefs(key);
  const ref = refs.find((r) => rootAlive(r.rootId)) ?? refs[0];
  if (!ref) return { key, rootId: "", status: "missing", note: "not in the session asset index" };
  let bytes: Uint8Array;
  try {
    bytes = await readModelBytes(ref);
  } catch (e) {
    return { key, rootId: ref.rootId, status: "error", note: `unreadable: ${String(e)}` };
  }
  const cat = modelCategoryOf(key);
  if (cat === "meta") {
    return { key, rootId: ref.rootId, status: "proxy", note: ".skin material list — no geometry" };
  }
  if (cat === "ghoul2" || cat === "unsupported") {
    const probe = cat === "ghoul2" ? probeSkeletal("glm", key, bytes) : null;
    return {
      key, rootId: ref.rootId, status: "proxy", triCount: 0,
      note: probe ? probe.note : `"${key}": format has no mesh preview — engine-side only`,
    };
  }
  try {
    const parsed = parseModelBytes(key, bytes);
    const geometry = toGeometry(parsed);
    return {
      key, rootId: ref.rootId, status: "mesh", geometry,
      bounds: parsed.bounds, triCount: parsed.indices.length / 3,
      note: parsed.note,
    };
  } catch (e) {
    if (e instanceof UnsupportedModelError) {
      return { key, rootId: ref.rootId, status: "proxy", note: e.message };
    }
    return { key, rootId: ref.rootId, status: "error", note: `parse failed: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** Cached view data (may be undefined before first resolve). Evicts stale roots. */
export function peekModelView(key: string): ModelViewData | undefined {
  const hit = cache.get(key);
  if (hit && hit.rootId && !rootAlive(hit.rootId)) cache.delete(key);
  const live = cache.get(key);
  return live;
}

/** Resolve (or return cached) view data; concurrent callers share one parse. */
export function getModelView(key: string): Promise<ModelViewData> {
  const hit = peekModelView(key);
  if (hit) return Promise.resolve(hit);
  const run = inflight.get(key);
  if (run) return run;
  const p = resolve(key).then((data) => {
    // A removed root between resolve and store must not poison the cache.
    if (data.rootId && !rootAlive(data.rootId)) {
      const miss: ModelViewData = { key, rootId: "", status: "missing", note: "asset root removed while loading" };
      inflight.delete(key);
      return miss;
    }
    cache.set(key, data);
    inflight.delete(key);
    return data;
  });
  inflight.set(key, p);
  return p;
}

/** Geometry for scene building: mesh only, otherwise undefined (caller draws proxy). */
export function peekModelGeometry(key: string): THREE.BufferGeometry | undefined {
  const hit = peekModelView(key);
  return hit?.status === "mesh" ? hit.geometry : undefined;
}
