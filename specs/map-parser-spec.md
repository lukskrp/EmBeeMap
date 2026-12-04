# .map Subset Parser Spec (EmBeeMap v1, new maps only)

Source truth: id Tech 3 `.map` as consumed by `q3map2` (`-game ja`) and emitted by GtkRadiant/NetRadiant.
Scope: **write new maps**; no `.bsp`/`.ent` import in v1.

## 1. File grammar (subset)
```
map        := entity+
entity     := "{" kv* brushOrPatch* "}"
kv         := '"' key '"' '"' value '"'        // key/value strings; numbers stored raw
brush      := "{" plane+ "}"                    // v1: brushes only, NO patches/bezier
plane      := "(" x y z ")" "(" x y z ")" "(" x y z ")" texture xOff yOff rot xScale yScale [contents flags value]
```
- First entity MUST be `worldspawn` (classname=worldspawn). Its brushes = `worldBrushes`.
- Other entities: `classname` required. Point entities have no brushes; brush entities have ≥1 brush.
- `origin` = `"x y z"` floats. `angle`/`angles` optional. All other fields = raw strings (preserve on round-trip).
- Texture names: e.g. `textures/yavin/wall01`, `system/trigger`, `common/caulk`. Case preserved.
- Comments (`//`) allowed between tokens; parser skips them.

## 2. TS model mapping
- `parseMap(text, mapName): MapDoc` (`src/lib/mapParser.ts`): tokenizes `{ } ( )` + quoted strings + bare tokens (texture names/numbers).
- `EntityInstance.fields`: all kv except `classname`/`origin` (origin parsed to tuple AND kept in fields for export).
- `Brush.planes`: each plane keeps texture + offsets/rotation/scales + optional contents/flags/value (default 0).
- `serializeMap(doc): string`: canonical writer — 2-space kv indent, planes as `( %g %g %g ) x3 + texture + numbers`. Round-trip stable: parse(serialize(doc)) deep-equals doc (float formatting via `%g`-like `String(Number)` trimming).

## 3. Validation on parse
- E101 unbalanced braces/parens → error with line number.
- E102 entity missing classname → error.
- E103 first entity not worldspawn → error.
- E104 brush with <3 planes or degenerate plane → error.
- W105 patch (`patchDef2`/`terrain`) encountered → warn + skip (v2 feature), list count.
- W106 unknown classname (not in `entity-registry.json`, not `worldspawn`) → warn, keep as generic point/brush (forward-compat).

## 4. Canonical export rules
- kv order: `classname` first, `origin` second (if any), rest alphabetical (stable diffs).
- Entities order: worldspawn, then by category order in registry (Spawns → Objectives → Triggers → Func → Targets → misc), then creation order.
- Brush entity: kv block THEN brushes. Trigger brushes SHOULD use `system/trigger` on all faces (validator W107 if not).
- Floats: max 3 decimals, strip trailing zeros.

## 5. Viewport mapping (Three.js)
- Brush → convex polyhedron mesh per brush (face-triangulate planes via existing q3map-style intersection in Rust later; v1 TS: per-plane quads clipped naively — blocky rooms/terminals render correctly, complex bevels approximate).
- Point entity → billboard cube using registry `bbox` (default 16³) + `color`; side-tinted ring for side 1/2.
- Trigger/func brush entities → translucent volume (green/red) + wireframe; selectable; linked `target→targetname` shown in graph, not viewport lines (v1).

## 6. Non-goals v1
- No `patchDef2`/terrain/beziers, no `misc_bsp`, no lightmap/lightgrid readback, no `.bsp` entity-lump merge. Fresh `.map` → `q3map2` → `.bsp` only.

## 7. Tests (add under src/lib/__tests__ when vitest lands)
1. Parse minimal room (worldspawn 6 brushes + 1 light) → 1 world + 1 entity.
2. Round-trip sample room byte-stable modulo whitespace.
3. `trigger_once` + `info_siege_objective` link sample parses; validator E3/E5 hooks receive correct N/S.
4. Unknown classname → W106, preserved on serialize.
5. Patch input → W105 skip, rest parses.
