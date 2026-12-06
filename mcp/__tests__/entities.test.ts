// entity-query: search filters + target cross-reference over entities.
import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectFile } from "../src/project";
import { entityQueryOp } from "../src/ops/entities";
import type { EntityInstance } from "../../src/types/entities";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = () => loadProjectFile(join(here, "..", "testdata", "minimal-valid.embeemap.json"));

function point(id: string, classname: string, fields: Record<string, string> = {}): EntityInstance {
  return {
    id,
    classname,
    origin: [0, 0, 0],
    fields: { classname, origin: "0 0 0", ...fields },
  } as EntityInstance;
}

describe("entity-query", () => {
  it("censuses every entity by classname", () => {
    const p = fixture();
    const d = entityQueryOp(p, {}) as unknown as {
      totalEntities: number; matchingEntities: number; census: Record<string, number>;
    };
    expect(d.totalEntities).toBe(7);
    expect(d.matchingEntities).toBe(7);
    expect(d.census).toMatchObject({
      info_player_intermission: 1,
      info_player_siegeteam1: 2,
      info_player_siegeteam2: 2,
      info_siege_objective: 1,
      info_siege_decomplete: 1,
    });
  });

  it("filters by classname substring, side, region, and search", () => {
    const p = fixture();
    const byClass = entityQueryOp(p, { classname: "siegeteam1" }) as unknown as { matchingEntities: number };
    expect(byClass.matchingEntities).toBe(2);
    const side1 = entityQueryOp(p, { side: 1 }) as unknown as { matchingEntities: number; matches: { id: string }[] };
    expect(side1.matchingEntities).toBe(3);
    expect(side1.matches.map((m) => m.id).sort()).toEqual(["obj_1", "t1a", "t1b"]);
    const side2 = entityQueryOp(p, { side: 2 }) as unknown as { matchingEntities: number };
    expect(side2.matchingEntities).toBe(3);
    const region = entityQueryOp(p, { region: { min: [-310, -360, 0], max: [-290, -340, 16] } }) as unknown as {
      matchingEntities: number; matches: { id: string }[];
    };
    expect(region.matchingEntities).toBe(1);
    expect(region.matches[0].id).toBe("t1a");
    const search = entityQueryOp(p, { search: "siege" }) as unknown as { matchingEntities: number };
    expect(search.matchingEntities).toBe(6);
  });

  it("traces a targetname both ways (bearers, incoming, outgoing)", () => {
    const p = fixture();
    p.file.mapDoc.entities.push(point("holder1", "info_notnull", { targetname: "link_x" }));
    p.file.mapDoc.entities.push(point("ref1", "info_notnull", { target: "link_x" }));
    const d = entityQueryOp(p, { xref: "link_x" }) as unknown as {
      matchingEntities: number;
      xref: {
        name: string;
        bearers: { id: string }[];
        incoming: { id: string; via: string[] }[];
        outgoing: unknown[];
        truncated: boolean;
      };
    };
    expect(d.xref.name).toBe("link_x");
    expect(d.xref.bearers.map((b) => b.id)).toEqual(["holder1"]);
    expect(d.xref.incoming.map((i) => i.id)).toEqual(["ref1"]);
    expect(d.xref.incoming[0].via).toEqual(["target"]);
    expect(d.xref.outgoing).toEqual([]);
    expect(d.xref.truncated).toBe(false);
    // bare xref focuses bearers + incoming
    expect(d.matchingEntities).toBe(2);

    const fromRef = entityQueryOp(p, { xref: "ref1" }) as unknown as {
      xref: { bearers: { id: string }[]; outgoing: { fromId: string; key: string; value: string; resolvedId: string | null }[] };
    };
    expect(fromRef.xref.bearers.map((b) => b.id)).toEqual(["ref1"]);
    expect(fromRef.xref.outgoing).toEqual([{ fromId: "ref1", key: "target", value: "link_x", resolvedId: "holder1" }]);
  });

  it("reports dangling refs instead of resolving them", () => {
    const p = fixture();
    p.file.mapDoc.entities.push(point("ref2", "info_notnull", { target: "nowhere" }));
    const d = entityQueryOp(p, { id: "ref2" }) as unknown as {
      matches: { targets: { key: string; value: string; resolvedId: string | null }[] }[];
    };
    expect(d.matches[0].targets).toEqual([{ key: "target", value: "nowhere", resolvedId: null }]);
    const x = entityQueryOp(p, { xref: "nowhere" }) as unknown as {
      xref: { bearers: unknown[]; incoming: { id: string }[] };
    };
    expect(x.xref.bearers).toEqual([]);
    expect(x.xref.incoming.map((i) => i.id)).toEqual(["ref2"]);
  });

  it("rejects bad selectors", () => {
    const p = fixture();
    expect(() => entityQueryOp(p, { region: { min: [5, 0, 0], max: [0, 0, 0] } })).toThrow();
    expect(() => entityQueryOp(p, { limit: 0 })).toThrow();
    expect(() => entityQueryOp(p, { classname: "  " })).toThrow();
  });
});
