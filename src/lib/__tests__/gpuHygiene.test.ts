import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { disposeObject } from "../dispose";
import { LruCache } from "../lru";

function counted<T extends { dispose: () => void }>(obj: T, counter: { n: number }): T {
  const orig = obj.dispose.bind(obj);
  obj.dispose = () => { counter.n++; orig(); };
  return obj;
}

describe("gpu hygiene", () => {
  it("disposeObject frees geometries, materials, and only own-flagged maps", () => {
    const g = { n: 0 }, m = { n: 0 }, own = { n: 0 }, shared = { n: 0 };
    const ownTex = counted(new THREE.Texture(), own);
    (ownTex.userData as { own?: boolean }).own = true;
    const sharedTex = counted(new THREE.Texture(), shared);
    const mesh = new THREE.Mesh(
      counted(new THREE.BoxGeometry(1, 1, 1), g) as THREE.BufferGeometry,
      counted(new THREE.MeshBasicMaterial({ map: ownTex }), m) as THREE.Material
    );
    const sharedMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ map: sharedTex })
    );
    const grp = new THREE.Group();
    grp.add(mesh, sharedMesh);
    disposeObject(grp);
    expect(g.n).toBe(1);
    expect(m.n).toBe(1);
    expect(own.n).toBe(1); // flagged: freed with the scene
    expect(shared.n).toBe(0); // cache-owned: survives
  });

  it("disposeObject handles material arrays and empty graphs", () => {
    const a = { n: 0 }, b = { n: 0 };
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      [counted(new THREE.MeshBasicMaterial(), a), counted(new THREE.MeshBasicMaterial(), b)] as unknown as THREE.Material
    );
    disposeObject(mesh);
    expect(a.n).toBe(1);
    expect(b.n).toBe(1);
    expect(() => disposeObject(new THREE.Group())).not.toThrow();
  });

  it("LruCache evicts oldest-first, refreshes on read, revokes on evict", () => {
    const revoked: string[] = [];
    const c = new LruCache<string>(2, (v) => { revoked.push(v); });
    c.set("a", "url-a");
    c.set("b", "url-b");
    expect(c.get("a")).toBe("url-a"); // refresh: b is now oldest
    c.set("c", "url-c");
    expect(c.size).toBe(2);
    expect(c.get("b")).toBeUndefined();
    expect(revoked).toEqual(["url-b"]);
    c.set("a", "url-a2"); // overwrite refreshes, no evict
    expect(c.size).toBe(2);
    expect(revoked).toHaveLength(1);
  });
});
