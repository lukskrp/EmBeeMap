// Bounded least-recently-used cache. Unbounded `Map` caches (thumbnails, blob
// URLs, GL textures) grow forever across scene rebuilds — this one evicts the
// oldest entry past `limit`, handing it to `onEvict` for real cleanup
// (URL.revokeObjectURL, texture.dispose).
export class LruCache<V> {
  private map = new Map<string, V>();

  constructor(private limit: number, private onEvict?: (value: V, key: string) => void) {}

  get size(): number { return this.map.size; }

  get(key: string): V | undefined {
    const v = this.map.get(key);
    if (v !== undefined) {
      this.map.delete(key);
      this.map.set(key, v);
    }
    return v;
  }

  set(key: string, value: V): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.limit) {
      const oldest = this.map.keys().next();
      if (oldest.done) break;
      const k = oldest.value as string;
      const v = this.map.get(k) as V;
      this.map.delete(k);
      this.onEvict?.(v, k);
    }
  }

  clear(): void {
    if (this.onEvict) {
      for (const [k, v] of this.map) this.onEvict(v, k);
    }
    this.map.clear();
  }
}
