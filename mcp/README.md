# embeemap-mcp — headless CLI (+ future MCP server) for EmBeeMap projects

Operates on `.embeemap.json` files with the app's own pure `lib/` — never the
UI store, never the running editor. No GUI is involved or planned.

## Prereqs

- Node.js >= 20
- Repo dependencies installed at the repo root (`npm install` in `EmBeeMap/`)

## Build

```sh
node mcp/build.mjs   # emits mcp/dist/cli.js (single self-contained file)
```

## Use

```sh
node mcp/dist/cli.js [--json] <command> [options]

generate-map [--layout file.json] [--preset ID] [--name NAME] [--seed N] [--size small|medium|large] [--floors N] [--rooms N] [--routes N] [--crates none|low|medium|high] [--barrels none|low|medium|high] [--detail-level decorated|blockout|standard|ornate] [--corridor-profile auto|rectangular|chamfered|vaulted|reinforced|industrial|arched] [--corridor-width auto|narrow|medium|wide] [--pillars auto|none|single|paired] [--ceiling-ribs auto|none|low|medium|high] [--utility-detail auto|none|low|medium|high] [--lighting-style auto|neutral|industrial|emergency|ceremonial] [--verify-compile] [--q3map2 PATH] [--verify-workdir DIR] (--out FILE | --stdout | --dry-run)
architecture-place --project F --part JSON (--out F | --in-place | --stdout)
layout-scan --project F
validate --project map.embeemap.json            # validator report, exit 1 on errors
inspect --project map.embeemap.json             # counts, bbox, spawns, objectives
export-map --project map.embeemap.json (--out out.map | --stdout)
export-siege --project map.embeemap.json (--out out.siege | --stdout)
palette [--search query]                        # droppable entities + NPCs
registry [--classname X]                        # entity definitions (spec JSON)
place-brick --project F --brick ID --at x,y,z   # + --out F | --in-place | --stdout
place-glass --project F --glass ID --at x,y,z
place-kit --project F --kit ID --at x,y,z [--side 1|2]
place-entity --project F --class C --at x,y,z [--set k=v ...]
cut-brush --project F --at x,y,z --plane xy|xz|yz --rect u0,v0,u1,v1 --mode in|out
set-field --project F (--id ID | --targetname T) --key K (--value V | --delete)
move-brush --project F --at x,y,z --by dx,dy,dz
delete-brush --project F --at x,y,z
delete-entity --project F (--id ID | --targetname T)
siege-objective-add --project F --team team1|team2 --index N [--goalname G] [--final -1|0|1]
sky-set --project F --sky skies/NAME
sky-generate --project F --description "dark stormy night with stars" [--name NAME]
sky-list [--project F]
siege-block-set --project F --team team1|team2 [--timed 300] [--attackers 1] [--use-team NAME]
teamconfig-seed --project F --team team1|team2
teamconfig-set --project F --team team1|team2 [--name N] [--class NAME ...]
teamconfig-class-add --project F --team team1|team2 --class NAME [--subclass NAME ...]
teamconfig-class-remove --project F --team team1|team2 --class NAME
game-data-list --project F
game-data-read --project F --path V [--raw]
game-data-import --project F --path V --in FILE [--force] (--out F | --in-place | --stdout)
game-data-set --project F --path V --field K [--value V | --delete] [--block B] [--entry E] [--occurrence N] [--quoted] (--out F | --in-place | --stdout)
game-data-remove --project F --path V (--out F | --in-place | --stdout)
game-data-validate --project F [--path V]
game-data-diff --project F --path V [--against FILE]
game-data-roster-list --project F --path V
game-data-roster-class-add --project F --path V [--class NAME] (--out F | --in-place | --stdout)
game-data-roster-class-remove --project F --path V --slot N (--out F | --in-place | --stdout)
game-data-roster-class-set --project F --path V --slot N --class NAME (--out F | --in-place | --stdout)
game-data-roster-subclass-add --project F --path V --slot N [--class NAME] (--out F | --in-place | --stdout)
game-data-roster-subclass-remove --project F --path V --slot N --key K (--out F | --in-place | --stdout)
game-data-roster-subclass-set --project F --path V --slot N --key K --class NAME (--out F | --in-place | --stdout)
game-data-roster-subclass-move --project F --path V --from N --key K --to M (--out F | --in-place | --stdout)
template-list
enum-list
skybox-place --project F --min x,y,z --max x,y,z --lid N [--sky S]
brush-box --project F --min x,y,z --max x,y,z --texture T [--face AXIS=T ...] [--yaw N] [--entity C] [--set k=v ...] [--targetname N]
worldspawn-set --project F --key K [--value V | --delete]
overlap-resolve --project F [--max-rounds N] [--strict]
paint-faces --project F --to TEX [--from TEX] [--unpainted] [--at x,y,z [--radius R] | --index N] [--face N | --normal x,y,z] [--region x0,y0,z0,x1,y1,z1 | --sel NAME] [--dry-run]
faces-query --project F [--from TEX] [--unpainted] [--at x,y,z [--radius R] | --index N] [--normal x,y,z] [--region x0,y0,z0,x1,y1,z1 | --sel NAME] [--group-by brush] [--limit N]
brush-query --project F [--at x,y,z [--radius R] | --index N] [--region x0,y0,z0,x1,y1,z1 | --sel NAME] [--texture TEX] [--origin BRICK] [--unpainted] [--min-size dx,dy,dz] [--max-size dx,dy,dz] [--limit N]
entity-query --project F [--classname C] [--targetname T] [--id ID] [--side 1|2] [--region x0,y0,z0,x1,y1,z1 | --sel NAME] [--search Q] [--xref NAME] [--limit N]
support-scan --project F [--drop N] [--region x0,y0,z0,x1,y1,z1 | --sel NAME] [--limit N]
enclosure-scan --project F [--region x0,y0,z0,x1,y1,z1 | --sel NAME] [--depth N] [--min-area N] [--limit N]
light-scan --project F [--spacing N] [--eye N] [--dark N] [--min-area N] [--region x0,y0,z0,x1,y1,z1 | --sel NAME] [--limit N]
pack-readiness --project F [--limit N]
project-diff --project NEW --against OLD [--limit N]
capture-zone --project F --at x,y,z [--side 1|2] [--stem NAME] [--size N] [--height N] [--radius N] [--usetime N] [--spawnflags N] [--texture T] [--light N] [--allow-overlaps] [--dry-run] (--out F | --in-place | --stdout)
dressing-follow --project F --brick ID [--anchor SUBSTR] [--region ... | --sel NAME] [--offset dx,dy,dz] [--texture T] [--yaw N] [--allow-overlaps] [--limit N] [--dry-run] (--out F | --in-place | --stdout)
align-brushes --project F --axis x|y --edge min|max|center [--to N] [--region ... | --sel NAME | --texture T | --origin BRICK | --at x,y,z] [--dry-run] (--out F | --in-place | --stdout)
distribute-brushes --project F --axis x|y --mode center|edge [--region ... | --sel NAME | --texture T | --origin BRICK] [--dry-run] (--out F | --in-place | --stdout)
array-place --project F --brick ID --at x,y,z --along dx,dy,dz --count N [--rows R --row-step dx,dy,dz] [--texture T] [--yaw N] [--allow-overlaps] [--limit N] [--dry-run] (--out F | --in-place | --stdout)
stamp-place --project F --stamp NAME --at x,y,z [--yaw N] [--allow-overlaps] [--dry-run] (--out F | --in-place | --stdout)
mirror-brushes --project F --axis x|y [--region x0,y0,z0,x1,y1,z1 | --sel NAME] [--dry-run] (--out F | --in-place | --stdout)
pack-project --project F --out F.pk3 [--bsp F.bsp] [--long-name T] [--fraglimit N]
run --project F --recipe R.json [--dry-run] (--out F | --in-place | --stdout)
run (--source-bsp F.bsp | --source-map F.map) --recipe R.json [--assets DIR ...] [--pk3 F.pk3 ...] [--verify-compile] [--dry-run] --out F
selection-save --project F --name NAME --region x0,y0,z0,x1,y1,z1 [--note T] (--out F | --in-place)
selection-list --project F
selection-delete --project F --name NAME (--out F | --in-place)
waypoint-add --project F --at x,y,z [--flags N] [--weight N] (--out F | --in-place | --stdout)
waypoint-list --project F
waypoint-link --project F --a ID --b ID [--force-jump] (--out F | --in-place | --stdout)
waypoint-delete --project F --id ID (--out F | --in-place | --stdout)
waypoint-validate --project F
overlay-score --project F --bookmark NAME --screenshot F.png [--reference NAME] [--size N]
playtest-copy --project F [--name NAME] [--region x0,y0,z0,x1,y1,z1 | --sel NAME]
playtest-score --project F --run RUN [--reference NAME] [--size N]
bsp-scan --bsp F.bsp
bsp-import (--bsp F.bsp | --map F.map) [--assets DIR ...] [--pk3 F.pk3 ...] [--q3map2 PATH] [--verify-compile] [--verify-workdir DIR] (--out F | --in-place | --stdout)
snapshot-save --project F --name NAME
snapshot-list --project F
snapshot-restore --project F --name NAME (--out F | --in-place)
snapshot-delete --project F --name NAME
completion --shell bash|powershell|zsh
help [command] | version
```

Every write op ends with `--out <file>` (new file), `--in-place` (explicit
overwrite), or `--stdout`. Choose exactly one. Add `--allow-overlaps` to
brick/glass drops to bypass the default snap/no-overlap rule. Brush targets
are resolved per call from `--at x,y,z` (+ optional `--radius`) — there are
no durable brush indices. Entity targets use stable `--id` or `--targetname`.

Exit codes: `0` ok (warnings allowed) · `1` validation errors **or refusals** · `2` usage/IO errors.
`--json` (or `--format json`) prints one envelope object: `{ok, data, error, code, validation:{errors[], warnings[]}}`
(except `--stdout`, which emits the artifact/project text; with `--json` the
envelope carries that text in `data.text`). `--format table` renders aligned
columns for the list/scan commands (faces-/brush-/entity-query, support-,
enclosure- and light-scan); unknown commands suggest the closest match
(`brush-bx` → did you mean `brush-box`?). `completion --shell
bash|powershell|zsh` prints a shell completion script generated from the live
command list.

## Game data (FA classes, teams and rosters)

Author or import game text assets (`.mbch`, `.mbtc`, `.siege`, `.team`, `.scl`, `.npc`, `.sab`, `.veh`, `.vwp`, `.jkb`, `.shader`, `.wpn`, `.itm`, and raw `.efx`/`.ent`/`.dat`/`.cfg`/`.txt`) into the project's `gameFiles` map. The same templates, byte-exact parser, validator and roster helpers are used by the UI, CLI and MCP.

```sh
# import an MB2 class and team roster into a project
node mcp/dist/cli.js game-data-import --project map.embeemap.json --path ext_data/mb2/character/Siege_Medic.mbch --in Siege_Medic.mbch --in-place
node mcp/dist/cli.js game-data-import --project map.embeemap.json --path ext_data/mb2/teamconfig/MyTeam.mbtc --in MyTeam.mbtc --in-place

# inspect and edit typed fields
node mcp/dist/cli.js game-data-list --project map.embeemap.json --json
node mcp/dist/cli.js game-data-read --project map.embeemap.json --path ext_data/mb2/character/Siege_Medic.mbch
node mcp/dist/cli.js game-data-set --project map.embeemap.json --path ext_data/mb2/character/Siege_Medic.mbch --field maxhealth --value 150 --in-place
node mcp/dist/cli.js game-data-set --project map.embeemap.json --path ext_data/mb2/character/Siege_Medic.mbch --block WeaponInfo0 --field NewWorldModel --value "models/weapons2/test/shotgun.glm" --in-place

# validate, diff and inspect the roster graph
node mcp/dist/cli.js game-data-validate --project map.embeemap.json
node mcp/dist/cli.js game-data-diff --project map.embeemap.json --path ext_data/mb2/character/Siege_Medic.mbch
node mcp/dist/cli.js game-data-roster-list --project map.embeemap.json --path ext_data/mb2/teamconfig/MyTeam.mbtc
node mcp/dist/cli.js game-data-roster-class-add --project map.embeemap.json --path ext_data/mb2/teamconfig/MyTeam.mbtc --class Siege_Medic --in-place
node mcp/dist/cli.js game-data-roster-subclass-add --project map.embeemap.json --path ext_data/mb2/teamconfig/MyTeam.mbtc --slot 1 --class Siege_Medic_Alt --in-place

# catalog metadata
node mcp/dist/cli.js template-list
node mcp/dist/cli.js enum-list --json
```

Notes:
- Authored files live inside `.embeemap.json` under `gameFiles`; loose files are import/export only.
- `game-data-import` records `originalText` and `originalSha256`; `game-data-diff` compares against that baseline unless `--against FILE` is given.
- `--block` scopes a field edit to a block (for example `WeaponInfo0`, `ForceInfo0`, `Classes`); `--entry` selects a block entry for block-entry formats such as `.npc`.
- Mutations use copies-first writes and refuse to introduce new map validation errors; `--out`, `--in-place` or `--stdout` is required.
- All commands accept `--json` and return the standard envelope. Validation exit code is 1, usage/IO is 2.

## Recipes (multi-op jobs, one gate)

A recipe is JSON with `{version: 1, name?, steps: [{op, args?, note?}]}`.
Ops are CLI command names; args are JSON values (arrays for vecs, numbers for
numbers). All steps run against one in-memory project with a single
validate-delta gate at the end; the first failure stops the run and names its
step. Per-step write targets are rejected — output belongs to the recipe.
`--source-bsp`/`--source-map` replaces `--project` as the seed (headless
import, see "Agentic import loop"); `--out` is then required and the
validate-delta baseline is the imported doc's errors. `bsp-import` is not a
step op; `--verify-compile` is run-level only.

```json
{
  "version": 1,
  "name": "beach corner",
  "steps": [
    { "op": "brush-box", "args": { "min": [600, 600, 0], "max": [700, 700, 32], "texture": "textures/embeemap_starter/rock" } },
    { "op": "selection-save", "args": { "name": "corner", "region": [600, 600, 0, 900, 900, 128] } },
    { "op": "place-brick", "note": "dais slab", "args": { "brick": "floor", "at": [1500, 1500, 0] } },
    { "op": "paint-faces", "args": { "to": "textures/embeemap_starter/sand", "from": "textures/embeemap_starter/rock", "sel": "corner" } },
    { "op": "validate", "note": "checkpoint" }
  ]
}
```

```sh
node mcp/dist/cli.js run --project mymap.embeemap.json --recipe beach.json --dry-run
node mcp/dist/cli.js run --project mymap.embeemap.json --recipe beach.json --out draft.embeemap.json
```

Supported step ops: all mutating builders (`place-*`, `brush-box`,
`skybox-place`, `cut-brush`, `set-field`, `move-brush`, `delete-brush`,
`delete-entity`, `sky-set/generate`, `siege-*`, `teamconfig-*`,
`worldspawn-set`, `paint-faces`, `capture-zone`, `dressing-follow`,
`align/distribute-brushes`, `array-place`, `overlap-resolve`,
`selection-save/delete`, `stamp-place`, `mirror-brushes`,
`waypoint-add/link/delete`) plus read-only
`validate` / `inspect` checkpoints. `pack-project` is excluded (different
artifact — pack separately). Waypoint reads (`waypoint-list`,
`waypoint-validate`), `overlay-score`, `playtest-copy/score`, and `bsp-scan`
are CLI/MCP-only, not recipe steps (`bsp-scan` takes a `.bsp` path, not a
project, so the recipe gate cannot apply).

## Snapshot playtest loop (agent iteration)

```sh
node mcp/dist/cli.js playtest-copy --project m.embeemap.json --region 0,0,0,1024,1024,256
# ...walk the restored copy in-editor (EmBeeSim records path + screenshots)...
node mcp/dist/cli.js playtest-score --project m.embeemap.json --run run-abc
```

`playtest-copy` clips the project (region/sel, or the whole map by default)
into a `snapshots/playtest-<map>.embeemap.json` sidecar — instant open, no
`q3map2`. `playtest-score` grades every `shot-*.png` in
`playtest/<run>/` against the reference overlay (same C3 math, poses from
`path.json` ride along per shot), so the agent can re-frame and iterate.

## Overlay scoring (camera bookmarks)

```sh
node mcp/dist/cli.js overlay-score --project m.embeemap.json --bookmark Base --screenshot shot.png
```

Grades a screenshot (8-bit non-interlaced PNG) against the project's
reference overlay at a named camera bookmark: 0–100 edge-alignment
heuristic (70% Sobel cosine + 30% edge-pixel IoU on a 64×64 grid,
`--size 8..256` overrides). The bookmark pose rides along in the output so
an agent can reproduce the framing, re-screenshot, and iterate. Reference
art resolves from `reference/` next to the project; `--reference NAME`
picks one when several are listed.

## BSP scan (compiled-map census)

```sh
node mcp/dist/cli.js bsp-scan --bsp maps/mymap.bsp
```

Headless census of a compiled `.bsp` — no q3map2, no Tauri, no project
file. Reports the RBSP ident/version, entity count, shader list, vert/face
counts, face-type breakdown, bounds, and triangle total. Read-only; the
intended agent loop is: scan a stock map to learn its shape, `playtest-copy`
the project, walk it, `playtest-score` the screenshots. For the full
agentic import loop (decompile → editable project) see below.

## Generate an enclosed map

Start with `mcp/examples/imperial-reactor.json`: three decks, opposing
team starts on the middle deck, two attack lanes, a flooded maintenance
bay, a central bridge over a lethal shaft, and a hack terminal upstairs.
Run from the repository root in PowerShell, with a writable output directory:

```powershell
node mcp/build.mjs
$layout = 'mcp/examples/imperial-reactor.json'
node mcp/dist/cli.js generate-map --layout $layout --dry-run
node mcp/dist/cli.js generate-map --layout $layout --verify-compile --verify-workdir "$env:TEMP\reactor-check" --out reactor.embeemap.json
node mcp/dist/cli.js layout-scan --project reactor.embeemap.json --json
node mcp/dist/cli.js pack-project --project reactor.embeemap.json --bsp "$env:TEMP\reactor-check\maps\imperial_reactor.bsp" --out imperial_reactor.pk3
```

`--verify-compile` runs the pinned BSP/VIS/LIGHT pipeline, rejects leaks,
checks visibility and verifies non-solid water/trigger contents. Keep the
workdir outside this repo. Generated water and trigger shaders are staged
by the CLI and included by `pack-project`. Use the BSP for the current
geometry; recompile after any edit. Without verification the generator only
needs Node. `--dry-run` returns counts, graph and diagnostics without writing.

**Presets:** `imperial-facility` (default), `underground-bunker`,
`spaceship-interior`, `industrial-complex`, `reactor-complex`,
`research-laboratory`, `temple-interior`, `sewer-network`, `hangar-complex`,
`vertical-stronghold`. These vary a shared opposing-wings and central-hub
layout. Change the seed to redistribute bays and cargo. CLI flags override
JSON keys; MCP `generate_map` takes the whole JSON object as `layout`.

Version 2 is the default and reserves width-aware corridors; an explicit
`version: 1` reproduces the legacy geometry byte-for-byte and rejects
`detailing`. Narrow/medium/wide guarantee 128/224/384 clear units: 32/48/56
per side are reserved for later structural detail, so `decorated` is the
default even with cargo off. `--dry-run` reports `data.reservations` with
each run's planned width, shell and exclusions.

| Layout field | Accepted values |
|---|---|
| `version` | `1` (legacy) or `2` (default) |
| `name`, `size`, `seed` | Map stem, small/medium/large, unsigned 32-bit integer |
| `floors`, `layout.mainRoutes`, `layout.alternativeRoutes` | 1–3 decks, 1–4 total lanes including alternatives |
| `layout.rooms` | Three rooms per deck plus up to two extra bays per route per deck |
| `layout.spawnOpeningScale` | 1–2.5 × the 160-unit door width (default 1.75) |
| `architecture` | Boolean `stairs`, `ramps`, `curvedCorridors`, `circularChambers`, `catwalks` |
| `gameplay.doors` | `automatic-double`, `automatic`, `button` (USE), `none` |
| `gameplay.elevators`, `waterReservoirs`, `lethalShafts` | Each 0–2. Each platform links two decks; leave a way between every pair. |
| `dressing.crates`, `dressing.barrels` | `none` (default), `low`, `medium`, `high`; reserved wall slots, clear lanes |
| `dressing.preferCorridors`, `preserveTraversal` | Default true. False for the former moves cargo into side galleries. Traversal is mandatory. |
| `detailing.level` | `decorated` (default), `blockout`, `standard`, `ornate` |
| `detailing.corridorWidth`, `corridorProfile` | `auto` or a width/profile from `--corridor-width`/`--corridor-profile`; `auto` follows the area role and preset |
| `detailing.pillars`, `ceilingRibs`, `utilityDetail`, `lightingStyle` | `auto` or an explicit value from the matching flag |

### Place individual parts

Run `help architecture-place` for parameter names. Use inline JSON or a
recipe step like `{"op":"architecture-place","args":{"part":{"kind":"stairs","at":[0,0,0],"height":128,"steps":8,"length":384,"width":192}}}`.
The same `part` goes to `architecture_place`. Anchors are bottom centre;
length along X, width along Y, Z up. Geometry accepts `yaw` in degrees
and `texture`. Circles use outer radii and convex segments, with `start`
and `angle` in degrees counterclockwise from +X. `room` and `corridor`
use outer dimensions. `stairs` and `ramp` rise towards local +X.

Gameplay parts require `id`, `at`, `width`, `height`, and `length` except
for doors, which take `mode` instead. Doors span Y and accept `wait` and
`speed`; `elevator` accepts `speed` and uses the lower stop as anchor.
`shaft` uses its **top** as anchor and adds sides, a cap and a lethal field;
`death` is just the field. `water` adds a swim volume. Individual placement
is additive: first cut any needed openings and reserve mover space.

Detailing options shape corridor shells and, from Phase 3, emit convex roof
fill for the selected profile, a rib at each habitable span centre and wall
pilasters in the central bay (every span at `ornate`). Common profiles are
`rectangular`, `chamfered`, `vaulted`, `reinforced`, `industrial` and
`arched`; `standard` emits fill only. Wall utilities are fitted to the side
reserve in the central bay, split around ribs and pilasters, and light
entities use the resolved style's colour, intensity and visible ceiling
patch. `layout-scan` additionally checks the stored straight-wing section
widths over their full span. `--dry-run --json` also returns
`reservations.details`: per-run roof/rib/pilaster/utility brush counts,
skipped placements with reason codes, and the brush budget.

`layout-scan` checks the saved design paths with a 32×32×64 player volume,
16-unit step and 8-unit sampling, plus spawn support, hazards and wiring.
Without a graph it reports straight spawn lanes only. Rerun after edits:
graph coordinates represent the original plan. This assumes doors open and
lifts run, ignores patch collision, and cannot measure balance. In MBII
check both teams, ride each lift from both stops, retrigger doors, swim and
exit, fall through the shaft, and complete the terminal objective.

## Agentic import loop (headless)

```sh
node mcp/dist/cli.js bsp-import --bsp maps/swgeek.bsp --assets GameData/base --pk3 GameData/base/zzzzz_MOO.pk3 --out swgeek.embeemap.json --json
node mcp/dist/cli.js bsp-import --map decompiled/mymap.map --stdout
node mcp/dist/cli.js bsp-import --bsp maps/mixed.bsp --assets staging --verify-compile --out mixed.embeemap.json --json
node mcp/dist/cli.js run --source-bsp maps/mixed.bsp --recipe edit.json --out edited.embeemap.json
```

`bsp-import` is the headless equivalent of the editor's **Import .bsp** UI
(`src/App.tsx doImportBsp`, palette `bsp:import` — those stay Tauri-side):
hash-verified locked q3map2 `-convert -format map -game ja`, then `parseMap` →
pure UV restore (`--assets`/`--pk3` resolver) → origin normalization →
canonical order → project assembly → full validation in the envelope.
`--map` accepts an already-converted `.map` (no binary, UV leg skipped).
`--verify-compile` additionally runs the locked 3-stage compile + census
compare and refuses the write on failure. Per-stage notes
(`converted`, `uvRestore`, `originNotes`, `canonicalNotes`, `parseWarnings`,
`census`, `assets`, `compile`) are machine-readable; see
`specs/agentic-import-spec.md` for the exact contract.

Exit codes: `0` ok (warnings allowed) · `1` validation errors/refusals
(standalone import still writes — no baseline project to delta against) ·
`2` usage/IO (incl. q3map2 missing/hash mismatch). `--in-place` writes the
derived `<mapName>.embeemap.json` next to the source. The q3map2 binary is
resolved from `--q3map2` / `EMBEE_Q3MAP2` / `src-tauri/target/debug/q3map2.exe`
/ PATH, hash-verified against `C38475D0…88B`, and NEVER committed.

`run --source-bsp` (or `--source-map`) seeds a recipe with the imported
project: seed xor against `--project`, `--out` required, recipe errors are
deltas against the imported doc's pre-existing validation errors.
`bsp-import` itself is NOT a recipe step; `--verify-compile` is run-level only.

Full loop: `bsp-scan` → `bsp-import`/`run --source-bsp` → `validate` → edit
ops → `export-map`/`export-siege` → `--verify-compile` → `pack-project`.
Goldens/regression: `mcp/__tests__/importLoop.test.ts` + `mcp/testdata/import/`
(provenance-logged self-authored fixtures; no third-party map bytes).

## Named selections (--sel)

```sh
node mcp/dist/cli.js selection-save --project m.embeemap.json --name corner --region 600,600,0,900,900,128 --note "fresh corner" --in-place
node mcp/dist/cli.js selection-list --project m.embeemap.json
node mcp/dist/cli.js brush-query --project m.embeemap.json --sel corner
node mcp/dist/cli.js selection-delete --project m.embeemap.json --name corner --in-place
```

Selections live in the project file (`selections` section; the editor
preserves them on save) and resolve on every region-capable command, MCP tool,
and recipe step. `--region` and `--sel` are mutually exclusive.

## Named snapshots (checkpoints)

A snapshot is the whole project saved as `snapshots/<name>.embeemap.json`
next to the project file — directly openable, byte-exact on restore.
Restoring replaces the target file (in the editor it loads like an open
project, so undo history resets).

```sh
node mcp/dist/cli.js snapshot-save --project m.embeemap.json --name before-terrace
node mcp/dist/cli.js snapshot-list --project m.embeemap.json
node mcp/dist/cli.js snapshot-restore --project m.embeemap.json --name before-terrace --out o.embeemap.json
node mcp/dist/cli.js snapshot-delete --project m.embeemap.json --name before-terrace
```

In the editor: the drawer's **snapshots** tab lists sidecars with
save/restore/delete (web preview: in-memory for the session, no disk
sidecars).

## Cordon / region compile

Compile only a slice of the map for fast iteration: pick the current
selection or a saved selection as the cordon, then **Compile region** (header,
next to Compile). World brushes are clipped to the box (axis-aligned;
crossing non-axis brushes are kept whole when their center is inside),
point entities inside and overlapping brush entities are kept, everything
else is dropped — then compiled as `<map>_region.bsp` with `devmap
<map>_region` ready to run. Boundary faces show void (no auto sky shell);
the release .bsp and the pack job are never touched.

## Saved stamps + mirroring

Stamps are named fragments of dropped geometry, saved in the editor (Place
tab → Saved stamps, from the selection or a picked-up copy) and persisted in
the project file (`stamps` section). `stamp-place` drops one with the same
contact-snap + overlap rules as a Toolbox placement (targetnames remapped so
clones never share the source's link graph); repeat with `--yaw`.

```sh
node mcp/dist/cli.js stamp-place --project m.embeemap.json --stamp hut --at 2000,2000,0 --out draft.embeemap.json
node mcp/dist/cli.js mirror-brushes --project m.embeemap.json --axis x --sel corner --in-place
```

`mirror-brushes` mirrors world geometry in place across the region's center
plane: overlapping world brushes, point entities with origins inside, and
overlapping brush-entity brushes (origins stay put). Yaw mirrors across the
plane; brush-face texture alignment mirrors with the geometry (re-point faces
that read backwards). In the editor, `M` / `Shift+M` mirror-copy the
selection across X / Y, and `D` re-arms whatever landed last.

Examples:

```sh
node mcp/dist/cli.js validate --project mymap.embeemap.json
node mcp/dist/cli.js validate --project mymap.embeemap.json --json
node mcp/dist/cli.js inspect --project mymap.embeemap.json --json
node mcp/dist/cli.js export-map --project mymap.embeemap.json --out mymap.map
node mcp/dist/cli.js export-siege --project mymap.embeemap.json --stdout
node mcp/dist/cli.js place-brick --project mymap.embeemap.json --brick floor --at 600,600,16 --out draft.embeemap.json --json
node mcp/dist/cli.js cut-brush --project mymap.embeemap.json --at 600,600,24 --plane xy --rect 576,576,768,768 --mode out --out draft.embeemap.json
```

## MCP tools (84)

Read: `project_validate`, `project_inspect`, `project_read`, `map_export`,
`siege_export`, `palette_list`, `registry_list`, `sky_list`, `faces_query`,
`brush_query`, `entity_query`, `support_scan`, `enclosure_scan`, `light_scan`,
`pack_readiness`, `project_diff`, `capture_zone`, `selection_list`, `snapshot_list`,
`bsp_scan`, `layout_scan`, `template_list`, `enum_list`, `game_data_list`,
`game_data_read`, `game_data_validate`, `game_data_diff`, `game_data_roster_list`.
Write (all auto-validating, copies-first): `brick_place`, `glass_place`,
`kit_place`, `entity_place`, `brush_cut`, `field_set`, `brush_move`,
`brush_delete`, `entity_delete`, `siege_objective_add`, `sky_set`,
`sky_generate`, `siege_block_set`, `teamconfig_set`, `teamconfig_seed`,
`teamconfig_class_add`, `teamconfig_class_remove`, `project_pack`, `skybox_place`,
`brush_box`, `worldspawn_set`, `overlap_resolve`, `paint_faces`, `dressing_follow`,
`align_brushes`, `distribute_brushes`, `array_place`, `run_recipe`,
`selection_save`, `selection_delete`, `stamp_place`, `mirror_brushes`,
`snapshot_save`, `snapshot_restore`, `snapshot_delete`, `bsp_import`,
`generate_map`, `architecture_place`, `game_data_import`, `game_data_set`,
`game_data_remove`, `game_data_roster_class_add`,
`game_data_roster_class_remove`, `game_data_roster_class_set`,
`game_data_roster_subclass_add`, `game_data_roster_subclass_remove`,
`game_data_roster_subclass_set`, `game_data_roster_subclass_move`
(`run_recipe` also accepts `sourceBsp`/`sourceMap` seed args).

Every tool result is `{ content: [{ type: "text", text: "<envelope JSON>" }], isError }`
where `isError` mirrors `envelope.ok`. Stdout carries protocol messages only.

## Wire into an agent

The MCP server is the recommended entry point (the CLI remains available for
scripts). Rebuild first (`node mcp/build.mjs`) — both `dist/cli.js` and
`dist/server.js` are emitted.

**OpenCode** (`~/.config/opencode/opencode.json` or project config):

```json
{
  "mcp": {
    "embeemap": {
      "type": "local",
      "command": ["node", "/abs/path/to/EmBeeMap/mcp/dist/server.js"],
      "enabled": true
    }
  }
}
```

**Claude Code** (project scope or `claude mcp add`):

```sh
claude mcp add --transport stdio embeemap -- node /abs/path/to/EmBeeMap/mcp/dist/server.js
```

**Antigravity / other stdio clients:** launch
`node /abs/path/to/EmBeeMap/mcp/dist/server.js` with no arguments; the server
speaks JSON-RPC 2.0 over newline-delimited stdin/stdout. Ask the agent to use
`project_validate` first, and always pass an `out` path (or `inPlace: true`)
to write tools.

> Phase 3 will replace/augment this with a true MCP `tools/list` + `tools/call`
> server over the same op functions. The CLI envelope is already the tool
> result shape, so prompts and goldens carry over.

## Rules (enforced by `mcp/__tests__/cli.test.ts`)

- **Bytes in, bytes out.** Ops never mutate the input file. No `--in-place` until Phase 2.
- **Validate-delta gate.** Every mutating op validates the result and refuses to write (exit 1) if it introduced NEW errors vs the input — so an agent can iterate on an already-imperfect map. A real example in the fixtures: `place-kit capture-point` stamps `objective: 2`; with no `Objective2` in the siege block the gate refuses with `E3`.
- **No brush indices cross calls.** Ops resolve targets per call from position (`--at`), never return index handles; tests verify a stale position reference resolves safely after deletion.
  Blocked: the zustand store, `assets` (Vite PNG imports), `tga`, `tauriActions`,
  hotkeys with window listeners, `three`, `react`, `zustand`, any `components/`
  or `hooks/`. A test greps every `mcp/src` import line for these.
- **No brush indices cross calls.** Ops resolve targets per call; results carry
  human references (ids, bboxes), never index handles.
- **Validation is the contract.** `validate` output shape is golden-tested;
  export commands mirror the app (no gate — compose `validate && export-*`).
- **Agentic import.** `bsp-import` uses only pure libs (boundary-safe), hash-verifies
  the locked q3map2 before any spawn, and is synchronous end-to-end (`callTool`
  stays sync). Standalone import writes despite validation errors (exit 1), since
  there is no baseline project for the delta gate — see
  `specs/agentic-import-spec.md`. Imported fixtures are provenance-logged; never
  commit the binary, third-party map bytes, or scratch `.bsp` outputs.

## Tests

```sh
npx vitest run mcp/__tests__/cli.test.ts   # from EmBeeMap/ (builds the bundle inline, runs it headless)
```

Covers: op contracts + golden fixtures (`mcp/testdata/`), the import boundary,
and an end-to-end spawn of the bundled CLI under plain Node (proves no
Vite/DOM/Tauri dependency leaks in).
