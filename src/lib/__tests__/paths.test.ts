import { describe, expect, it } from "vitest";
import { allChains, chainFrom, nearestSegment, traceChain } from "../paths";
import type { EntityInstance } from "../../types/entities";

const corner = (id: string, targetname: string, target: string | undefined, origin: [number, number, number]): EntityInstance => ({
  id, classname: "path_corner", origin,
  fields: { classname: "path_corner", targetname, origin: origin.join(" "), ...(target ? { target } : {}) }
});

describe("patrol chains", () => {
  const es = [
    corner("a", "p1", "p2", [0, 0, 0]),
    corner("b", "p2", "p3", [100, 0, 0]),
    corner("c", "p3", undefined, [100, 100, 0]),
    corner("z", "other", undefined, [500, 500, 500])
  ];

  it("walks forward from a targetname with a loop guard", () => {
    expect(chainFrom(es, "p1").map((e) => e.id)).toEqual(["a", "b", "c"]);
    expect(chainFrom(es, "p2").map((e) => e.id)).toEqual(["b", "c"]);
    expect(chainFrom(es, "nope")).toEqual([]);
    const loop = [
      corner("x", "l1", "l2", [0, 0, 0]),
      corner("y", "l2", "l1", [10, 0, 0])
    ];
    expect(chainFrom(loop, "l1").map((e) => e.id)).toEqual(["x", "y"]);
  });

  it("traces the full chain from any member", () => {
    expect(traceChain(es, "b").map((e) => e.id)).toEqual(["a", "b", "c"]);
    expect(traceChain(es, "c").map((e) => e.id)).toEqual(["a", "b", "c"]);
    expect(traceChain(es, "z").map((e) => e.id)).toEqual(["z"]);
    expect(traceChain(es, "missing")).toEqual([]);
  });

  it("finds the nearest segment", () => {    const pts: ([number, number, number] | null)[] = [[0, 0, 0], [100, 0, 0], [100, 100, 0]];
    const h = nearestSegment(pts, [50, 10, 0])!;
    expect(h.index).toBe(0);
    expect(h.dist).toBeCloseTo(10);
    const h2 = nearestSegment(pts, [110, 50, 0])!;
    expect(h2.index).toBe(1);
    expect(nearestSegment([[0, 0, 0]], [5, 5, 5])).toBeNull();
    expect(nearestSegment([null, null], [0, 0, 0])).toBeNull();
  });

  it("lists every chain once, heads then loop stragglers", () => {
    const chains = allChains(es);
    expect(chains.map((c) => c.map((e) => e.id))).toEqual([["a", "b", "c"], ["z"]]);
    const loop = [
      corner("x", "l1", "l2", [0, 0, 0]),
      corner("y", "l2", "l1", [10, 0, 0])
    ];
    expect(allChains(loop).map((c) => c.map((e) => e.id).sort())).toEqual([["x", "y"]]);
  });
});
