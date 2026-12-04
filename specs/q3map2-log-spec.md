# q3map2 Log Parser Spec (EmBeeMap v0.3)

## Input
Raw stdout/stderr of `q3map2 -game ja [-meta] [-vis [-fast]] [-light [-fast]] [-onlyents] <map>.map`,
streamed via the Tauri sidecar (`compile_map` → `q3map2-log` events) and accumulated in App state.

## Parsing (src/lib/q3map2Log.ts)
- Stage tracking: `--- BSP ---`, `--- Vis ---`, `--- Light ---` (and `----- X -----` variants); `q3map2` banner → `q3map2`.
- Progress spam (`... 45%`) dropped unless it carries warning/error text.
- Kept: stage headers, totals/timings (seconds/entities/brushes/tris/portals/clusters/nodes), everything matching error/warning signals.
- Severity signals (first match wins): `leak` → error LEAK; `MAX_MAP_*`/exceeded/overflow → error LIMIT; target/targetname complaints → error ENTITY_LINK; texture/shader/image/missing-file → warning TEXTURE; model load failures → warning MODEL; `^warning`/`warning:` → warning; `^error`/`error:`/`failed`/`could not`/`can't`/`cannot`/`bad`/`invalid`/`unexpected`/`unbalanced` → error; `warning` anywhere → warning; else info.
- Links extracted per line: `entity #N` (worldspawn = 0 → `doc.entities[N-1]`), `brush #N`, first `(x y z)` tuple → origin.

## Clickable errors
`findEntityForEntry`: entity number wins (N=0 is worldspawn, not selectable); else nearest entity origin within 512 units; else no link. The log row shows `→ classname` when linked and selects it on click (viewport + inspector follow via shared `selectedId`).

## Non-goals v1
No fix-suggestions engine (phase 2), no source-line mapping (q3map2 doesn't emit any), no incremental re-parse (full re-parse per render is trivial at log sizes).
