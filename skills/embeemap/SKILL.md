---
name: embeemap
description: Build and validate maps for the EmBeeMap editor (Movie Battles II / JKA Siege). Use when creating or editing .embeemap.json projects, placing bricks/entities/kits/glass, cutting brush holes, wiring objectives and spawns, setting skyboxes or Full Authentic class rosters, or diagnosing validation errors (E1-E17, W107).
---

# EmBeeMap mapping skill

EmBeeMap is a Tauri + React + Three.js map editor for Movie Battles II
(Jedi Academy Siege), Windows-only. Maps are authored as **new** projects;
.BSP import is available in the editor UI (Tauri-side) and headlessly for
agents via `bsp-import` / `bsp_import` / `run --source-bsp` (see
`specs/agentic-import-spec.md`). The source of truth is the `.embeemap.json`
project file; `.map` / `.siege` / `.pk3` / `.bsp` are derived artifacts.

## Project file (`.embeemap.json`, v1)

Top-level keys: `app` (`"EmBeeMap"`), `version` (`1`), `savedAt`,
`mapDoc`, `siege`, `teamConfigs`, `icarusScripts`, optional `presets`,
optional `generatedSkies` (AI/procedural skybox recipes), optional `editor`
(layers, groups, `brushTint`, `brushSrc` — editor-only, never exported).

`mapDoc`: `mapName`, `worldspawn` (`classname`, `message`, `sky`), `entities[]`,
`worldBrushes[]`. A **brush** = `planes[]`; each plane has `p1/p2/p3`
(corner points), `texture`, `xOff/yOff/rotation/xScale/yScale` (default 1/0/1
except scale 1). An **entity** = `id` (unique string), `classname`, `origin`
`[x,y,z]`, `fields` (string map; always includes `classname` + `origin` as
`"x y z"`), optional `brushes[]` (brush entities: triggers, glass, consoles).
`siamese twins`: generic sides only — **Team 1 / Team 2** (`"1"`/`"2"`).
Never write Rebels/Empire/faction names into fields the editor owns.

Key conventions the validator enforces:

- `side` fields are exactly `"1"` or `"2"` — never `0`, unset, or a name.
- `info_siege_objective` / `info_siege_decomplete`: the `(side, objective)`
  pair MUST exist as `Objectives[index]` in that side's `.siege` block.
- Every `target` must match a `targetname` somewhere in the map, except
  `siegeend` (which resolves to a `target_siege_end` entity if present).
- `usetime` is **milliseconds** (`5000` = 5 s). A `trigger_once` with
  `usetime` but no `USE_BUTTON` spawnflag fires on touch, not hold-to-hack.
- `origin` fields are `"x y z"` strings; entity `origin` arrays are numbers.

NPCs are **spawn markers, not simulated actors**: `sim_side` (or `side`) +
`sim_behavior` (`guard`/`patrol`/`wander`) metadata stamped at drop time.

## Coordinate system & placement rules

- Units are Quake inches, Z-up. Everything snaps to an 8-unit grid.
- **Overlap rule (default):** new solids may not interpenetrate existing
  world solids; touching faces always pass; trigger volumes never count.
  Blocked drops toast and are rejected. Moves/resizes are exempt.
- **Contact snap:** near-touching drops (within 8u) magnetize flush, including
  small push-outs. Deeper overlaps stay blocked.
- **Face snap (on by default, `F`):** drops starting on a face seat flush
  against it (side faces dock, floor seats the base, ceiling hangs the top).
- **Allow overlaps (`O`):** legacy free placement; skips snap and blocking.
- **Drag paint (on by default):** hold LMB in Place/Copy to keep stamping
  every footprint of travel; uncheck for click-only point mode.
- **Rotate drops:** hold `R` + wheel = 30° stops (rebindable).
- **Cut yaw rule:** rotated brushes translate rigidly, never stretch.

## Toolbox reference

**LEGO bricks** (solid world brushes, brick provenance kept editor-side):
floor slab `512x512x16`, wall `512x16x256` (R+wheel rotates), cube/pillar
`128x128x128`, stair step `128x128x64`, doorway (3 brushes, 128x192 opening),
crate `64x64x64`, supply box `128x64x64` (rotates), tapered stack
`64x64x96` (3 brushes).

**Objective kits** (pre-linked entity groups, one multi-select drop):
`hack-terminal` (USE-button 5 s trigger + console brush + objective),
`capture-point` (Team 1 capture volume + single-fire counter + objective +
defend decomplete, 256x256x128 footprint; defenders start holding via
`START_TEAM_2`, attacker caps once to complete), `payload-checkpoint` (touch trigger + extend-time +30 s +
checkpoint + objective).

**Glass & breakables** (brush entities, red dot = breakable, blue = static):
window pane `128x8x128` (`func_static`), window wall `512x16x256`
(`func_static`), window breakable `128x8x128` (`func_glass`, health 10,
maxshards), crate breakable `64x64x64` (`func_breakable`, health 10, fires
target on break), supply breakable `128x64x64` (`func_breakable`, health 10).
Glass texture defaults to `textures/common/glass`; any `*glass*`/`*window*`
face previews translucent. Editor collides them as solids; breaking happens
in-game. Same faceSnap/allowOverlap/dragPaint/R+wheel rules as bricks.

**Move tool (`V`):** gizmo-drag the selection (grid-snapped); orange corner
handles resize rooms (boundary brushes translate rigidly, spanning slabs
stretch, yawed brushes never stretch). **Copy (`C`):** picks up the selection,
every click stamps clones with fresh ids/targets; same snap/block rules.

## Box tool: Build vs Cut (`2`, `X` toggles mode, `T` flips In/Out)

- **Build** (default): drag on the grid or a wall face to draw the footprint,
  roll the wheel mid-drag to set the extrusion height live (the ghost shows
  the final block), release to commit with the armed paint texture. Esc
  cancels. Same contact-snap + overlap block as drops (O bypasses).
- **Cut**: drag must **start on a solid brush face** — that hit picks the
  single target brush + face plane (xy/xz/yz). The rect snaps to 8u; red
  under 8x8. **In** keeps only the rect (1 cropped brush, full thickness);
  **Out** drops the middle and keeps up to 4 side strips. Edge-touch yields
  fewer pieces; full-cover Out is blocked with a toast; slivers drop.
  Textures follow outward normals (`common/caulk` never leaks unless the
  source was caulk). Yawed brushes are blocked — axis-aligned only in v1.

## Face painting (agent: `paint-faces` / `paint_faces`)

- Single brush: `--at x,y,z` (or `--index N`) + `--to <shader>` repaints the
  whole brush; add `--face N` (one plane) or `--normal x,y,z` (e.g. `0,0,1`
  for tops only) to narrow it.
- Bulk: omit the selector, pass `--from <shader> --to <shader>` to repaint
  every matching face (e.g. placeholder tops → beach sand). Bulk without
  `--from` is refused; `system/` faces need an explicit `--from`.
  `--unpainted` is the other bulk filter (factory finish only; composes with
  `--from`); `--normal` / `--region` (face-bbox overlap) narrow either mode.
  `--dry-run` previews counts without writing (mutually exclusive with
  `--out`/`--in-place`/`--stdout`).

## Face query (agent: `faces-query` / `faces_query` — read-only, no write target)

- Knows what "has paint" means: **unpainted = the face still carries the
  default placeholder of the object that dropped it.** Origin comes from the
  per-brush `brushSrc` stamp (`floor` → `orange_floor`, `lantern` → gold/teal
  parts, ...); pre-stamp/manual geometry falls back to the global placeholder
  set (every brick/glass def default). Repainted faces never match.
- `faces-query --project F` prints the per-texture census + every face.
  `--unpainted` keeps only factory-finish faces; `--from` / `--normal`
  (outward, e.g. `0,0,1` for tops) / `--at` / `--index` / `--region`
  (face-bbox overlap) narrow it; `--limit` caps listed matches while counts
  stay full. `--group-by brush` rolls matches up per brush (faces,
  factory-vs-painted, textures, stable `at` locator) — the to-do list form.
  Each match reports brush/face, outward normal, texture, origin brick, face
  area, and bbox.
- Brush-level sibling: `brush-query --project F` inventories **objects**
  (bbox, dims, volume, face/texture census, origin brick, factory-vs-painted
  counts, `--region` overlap, `--min-size`/`--max-size`). Each match carries
  a stable `at` locator (bbox center) — pass it back as `--at` for follow-up
  calls instead of raw indices, which shift on edit.
- Entity wiring: `entity-query --project F` searches entities (`--classname`
  substring, `--targetname`, `--id`, `--side 1|2`, `--region`, `--search`)
  and traces the targetname graph with `--xref NAME`: bearers, incoming links
  (with `via` keys), outgoing links with resolution (`null` = dangling).
  Brush entities at the world origin are judged by their brush bbox, never by
  `0,0,0`. Bare `--xref` focuses bearers + incoming.

- Support scan: `support-scan --project F` checks what floats over a hole —
  spawns + NPC markers vs walkable surface below, `trigger_*` volumes vs
  floor under their footprint (bottom center + corners), world-brush bottoms
  above the dominant walkable plane vs support (ground slabs, foundations,
  embedded bases, and connected structures exempt). `--drop N` sets the float
  allowance (default 64u); `--region` scopes the samples. Statuses: ok / far
  (with the distance and supporting brush) / unsupported / buried.

- Enclosure scan: `enclosure-scan --project F` checks sky containment (every
  brush center + entity origin must satisfy all sky-face half-spaces —
  outsiders flag leak/void flicker; shell contributors and embedded centers
  skipped, and a rock pit shell stacked below the skybox reads as outside,
  which is opaque and benign) and kill coverage (every walkable top is
  sampled: covered = kill column below within `--depth`, poking = kill top
  above the surface, uncovered = void trip).

- Light scan: `light-scan --project F` estimates coverage on a grid at eye
  height (default 128u spacing, +64u eye) as ambient + distance falloff over
  point lights — a heuristic with NO occlusion, for finding pockets far from
  any light, not shadowed nooks. Always read min/p10/median/max with the
  dark-cell list.

- Dressing follow: `dressing-follow --project F --brick ID` stamps dressing
  relative to anchors (default: `lantern` under every `light`): each anchor
  drops straight down onto the walkable surface, +`--offset`. Anchors over
  void and overlap refusals are skipped and reported, not fatal.

- Layout: `align-brushes` (line one face/center up along x/y), and
  `distribute-brushes` (even centers or gaps across 3+ brushes). Selectors:
  `--region` / `--texture` / `--origin` (at least one required); moves are
  rigid and never block. `array-place` stamps N copies along a vector
  (`--rows` + `--row-step` for grids, cap 1000). All four take `--dry-run`
  for a faithful no-write preview.

- Pack readiness: `pack-readiness --project F` runs the real pack assembler
  dry and classifies every face texture — bundled CC0 (ships), base-game
  (install-only), sky, system, or unknown (ships with nothing). Reports sky
  status, generated entries, bundled file list, preset gaps; pack-blocking
  errors surface as validation errors.

- Project diff: `project-diff --project NEW --against OLD` reviews an
  iteration — brushes matched by content (unchanged / moved / repainted /
  moved+repainted / created / deleted, bboxes not indices), entities by
  stable id with field diffs, texture census delta, worldspawn key diff,
  siege block changes.

- Capture zone: `capture-zone --project F --at x,y,z` builds a working
  objective area in one call — stock capture-point kit, hologram beacon
  (`target2`), glowing floor octagon, optional overhead light, and the
  missing Objective2 siege entries both sides need. Requires walkable floor
  under the drop point; everything created is declared; `--dry-run`
  previews.

## Validation codes (errors block export; warns/confirms don't)

| Code | Severity | Meaning → fix |
|------|----------|---------------|
| E1 | error | No `info_player_intermission` → drop one (any variant) with an overview. |
| E2 | error/warn | 0 spawns = error; <16 per side = warn (16 min, 32 recommended). `info_player_siegeteam{1,2}_authentic` count toward the same per-side total (Full Authentic mode). |
| E3 | error | `(side, objective)` has no matching `Objectives[index]` in that side's `.siege` block → set the entity's `objective` to an existing index, or add the Objective entry. |
| E5 | error | `target` matches no `targetname` (except `siegeend` → `target_siege_end`). |
| E6 | error | Objective/decomplete `side` must be `"1"` or `"2"` — never unset. |
| E11 | warn | `usetime` < 1000 ms — value is milliseconds; `5000` = 5 s. |
| E12 | confirm | `trigger_once` + `usetime` without `USE_BUTTON` fires on touch. |
| E13 | warn | Texture not in the asset index → scan GameData in Pack/Textures, attach via Pack Extras, or re-texture. `system/*` shaders resolve via base-game scan. |
| E16 | warn | Preset texture not indexed → scan owning assets or re-point. Base-game paths need a license check before redistributing. |
| E17 | warn | `worldspawn.sky` missing or not a known shader (built-in `skies/*`, scanned GameData shader, or project `generatedSkies`) → sky renders as a void. Fix in Map Setup → World or `sky_set` / `sky_generate`. |
| W107 | warn | Trigger-volume brush has non-`system/trigger` faces → re-texture those faces. |
| W108 | warn | Same-facing coplanar faces with real area overlap (z-fighting shimmer) → move or trim one brush (`overlap-resolve` trims to a touch automatically). Stacked slabs (opposite normals) and trigger/caulk/system faces are exempt. |

## Compile pipeline (first test draft)

q3map2 comes from the official open-source NetRadiant-custom Windows release
(`Garux/netradiant-custom` GitHub releases, `-game ja` supported). Copy
`q3map2.exe`, the root DLLs, and `gamepacks/` beside `embeemap.exe`. The editor
stages the current `.map` plus engine-safe JPG texture bytes to
`<GameData>/maps/<map>.map` + `<GameData>/EmBeeMap/textures/...` and compiles
with that directory as cwd and `-fs_game EmBeeMap`. Stages run as separate
invocations with explicit selection: `-bsp -meta`, then `-light[-fast]`.
Two build-specific facts: `-meta` never writes a `.prt` file, so `-vis` is
unavailable (it errors on the missing `.prt`); and `-fs_game MBII` must never
be used — a stock `MBAssets3` shader aborts this q3map2 build at parse time.
Headless packaging: `embee pack-project --project F --out F.pk3 --bsp F.bsp`
(siege + arena + teamconfigs + bundled CC0 JPGs + generated skies).
For a local MBII server: install the pk3 into `GameData/MBII/`, then
`mbiided.x86.exe +set fs_game MBII +set g_gametype 7 +map <map>` (UDP 29070);
client: `connect 127.0.0.1:29070`. Quick listen server: `devmap <map>`.

1. Fix errors until validation is clean (warnings OK for a draft; keep E2
   spawns ≥16/side if playtesting).
2. **Save .map + .siege**, then **Compile (q3map2)** (meta/vis/light) → `.bsp`
   (single-flight; the button disables while compiling).
3. **Pack tab** → `.pk3` (map + siege + arena + ext_data teamconfigs + auto
   preset textures + attached extras). Custom textures go in Pack Extras
   (`mymap/*`); base-game paths are reference-only.
4. Install to GameData from the Pack tab, or copy the `.pk3` over manually;
   launch with the devmap command the panel copies for you.
5. In-game check: spawn flow, objective progress/uncapture, breakables.

## Skybox & Full Authentic rosters

- **Sky:** `mapDoc.worldspawn.sky` is a shader name (`skies/yavin` etc.), written
  to `.map`. Base JKA skies are reference-only — never bundle them. Map Setup →
  World has a picker (built-in + scanned `skies/*` shaders + project-generated)
  and a **description → sky** generator; the same recipe is available headless
  via `sky_generate`. Generated skies stay compact in the project and are
  derived at pack time into `scripts/<name>.shader` + six
  `env/<name>_{up,ft,rt,bk,lf,dn}.tga` faces (uncompressed 128x128, deterministic
  from the description). Generation
  is keyword-based: space/night/desert/ice/jungle/sunset/storm, else temperate.
- **Full Authentic:** the engine uses separate spawns
  `info_player_siegeteam{1,2}_authentic` (fork `g_saga.c`) and per-side `.mbtc`
  rosters (`ext_data/mb2/teamconfig/<UseTeam>.mbtc`). Sides stay generic
  Team 1 / Team 2. Map Setup → Teams has **Seed stock MB2 roster (Side N)**
  using verified MBAssets3 `Siege1_Rebel` / `Siege1_Imperial` six-class lists
  (real `.mbch` base names; no base assets bundled). Headless equivalents:
  `teamconfig_seed`, `teamconfig_set`, `teamconfig_class_add`/`remove`.

## Recipes

**Starter room:** New map dialog → `room` preset (2048² hollow box + light +
intermission), or `duel` (1024² room + Team 1/2 spawns, press ▶ to play).

**Doorway + window:** `2` → `X` (Cut) → In mode → drag on a wall face to
notch the hole → Esc → Place a `window-wall` or `window-breakable` with
Face snap on so it seats flush. Full-cover Out is blocked by design — size
the rect inside the face.

**Capture point (Team 1 caps, Team 2 defends + uncaps):** drop the
`capture-point` kit on the point → set the stamped objective's `side: "1"`
and `objective` to an index that exists in Team 1's `.siege` block (add the
Objective entry there first if needed) → mirror a defend entry for Team 2 if
the design needs one → place 16–32 `info_player_siegeteam1/2` spawns →
drop `info_player_intermission` → validate to zero errors. Wiring the kit
stamps for you: attackers' captures fire `target3` → counter (single-fire,
`count 1`) → objective; defender recaps fire `target4` → decomplete (a
completed objective un-completes; harmless otherwise). Never point the generic
`target` at the counter — it fires for BOTH teams and feeds defender recaps
into the attackers' progress. `START_TEAM_2` means defenders start holding
(first attacker capture takes ~2× `usetime`: neutralize, then own).

**Selectable, deletable solids:** Select tool (`1`) → click a placed brick →
status names it (`Floor slab · solid #N`) → `Del` removes it; `Ctrl+Z`
restores. If clicks select nothing, check: still armed in Place/Copy
(Esc disarms), world layer locked, or camera needs Reset view.

## Hotkeys (rebindable in-app via Hotkey Shortcuts; Esc is fixed)

`1` select · `2` box · `3` face paint · `V` move · `C` copy · `Del/Backspace`
delete · `Ctrl+G` group · `Ctrl+Z` / `Ctrl+Shift+Z` undo/redo · `O` allow
overlaps · `F` face snap · `X` Build/Cut · `T` In/Out · `R`+wheel rotate 30° ·
`P` pause sim · arrows pan (Shift ×3) · right-drag orbit · middle-drag pan.

## Agent guardrails (read before mutating any project)

- Sides are `"1"`/`"2"` strings everywhere. Never invent faction names.
- Validate after every mutation; never hand a map to compile with errors.
- Copies first: write new files, never overwrite the user's project in place
  unless explicitly asked (`--in-place` style opt-in).
- Never pass brush indices between operations — they shift on edit. Resolve
  targets per call (entity id, `targetname`, or position query).
- Never hand-edit `.map`/`.siege` text: change the project, re-export.
- Never vendor base-JKA assets; CC0/generated or user-scanned only.

## Enclosed map generation

Start from `mcp/examples/imperial-reactor.json` or a preset (`generate-map
--help`). Translate intent into the v2 layout fields in `mcp/README.md`.
Use `detailing` (or the matching flags) for corridor width, profile, pillars,
ribs, utilities and lighting; `version: 1` only reproduces legacy maps.
Use `generate_map` with `layout` and `dryRun: true`, inspect `data.graph`,
`counts`, `diagnostics` and `data.reservations.details` (feature counts,
skipped placements and brush budget), then request `out` and
`verifyCompile: true`.
Use the same seed for revisions. Keep starting exits broad and cargo off
unless requested. Leave at least one vertical connector between each deck.
`architecture_place` adds parametric geometry and wired kits; its recipe
name is `architecture-place`. Reserve openings and travel before adding
movers. Re-run `layout_scan` and `project_validate` after edits. Use the
matching compiled BSP in `project_pack`; playtest movement and objectives
in MBII. Static path checks assume functioning movers.

## FA and game-data authoring

Game text files (`.mbch`, `.mbtc`, `.siege`, `.team`, `.scl`, `.npc`, `.sab`, `.veh`, `.vwp`, `.jkb`, `.shader`, `.wpn`, `.itm`, and raw `.efx`/`.ent`/`.dat`/`.cfg`/`.txt`) live in the project under `gameFiles` as authored/imported `AuthoredGameFile` records. Use the same operations in the desktop Game Data workspace, CLI and MCP:

- `template-list` / `template_list`, `enum-list` / `enum_list` — inspect the 18 templates and 13 source-cited enum sets.
- `game-data-import` / `game_data_import` — copy a loose file into the project (`--path V --in FILE`, `--force` to replace). Keep `originalText` for diff/revert.
- `game-data-list` / `game_data_list`, `game-data-read` / `game_data_read` (`--raw` for exact text).
- `game-data-set` / `game_data_set` — set or delete a field (`--field`, `--value` or `--delete`, optional `--block`, `--entry`, `--occurrence`, `--quoted`). It only rewrites the touched tokens.
- `game-data-remove` / `game_data_remove`.
- `game-data-validate` / `game_data_validate` — syntax, field types, engine byte limits, required values, special bindings and point-buy.
- `game-data-diff` / `game_data_diff` — LCS line diff against stored `originalText` or `--against`.
- `game-data-roster-list` and `game-data-roster-class-add/remove/set`, `game-data-roster-subclass-add/remove/set/move` — edit `.mbtc`/`.team` class and subclass slots.
- Recipes accept `game-data-import`, `game-data-set`, `game-data-remove` and the roster mutation ops alongside map ops.

Rules: never edit `ext_data/` game files by hand and assume the project knows; import them so `gameFiles` is authoritative. Packing uses an authored `.mbtc` override instead of regenerating it, includes authored `.mbch` files, and errors on authored/generated path collisions. Mutations are copies-first: pass `--out`, `--in-place` or `--stdout`; `--json` returns the standard envelope.

## Automation (CLI/MCP — Phase 1+, extends this doc)

Planned machine surface, same rules as above: `validate`, `inspect`,
`export-map`, `export-siege`, `palette`, `registry` (read-only first);
then `place-brick|glass|kit|entity`, `cut-brush`, `set-field`, `move`,
`delete` — all auto-validating, refusing on errors, envelope
`{ok, data|error, validation:{errors[], warnings[]}}`, exit codes
0 ok / 1 validation errors / 2 usage-IO errors. Shipped additions:
`sky-set`, `sky-generate`, `sky-list`, `siege-block-set`, `teamconfig-set`,
`teamconfig_seed`, `teamconfig-class-add`, `teamconfig-class-remove`,
`pack-project`, `skybox-place`, `brush-box`, `worldspawn-set`, `paint-faces`, `faces-query`, `brush-query`, `entity-query`, `support-scan`, `enclosure-scan`, `light-scan`, `dressing-follow`, `align-brushes`, `distribute-brushes`, `array-place`, `pack-readiness`, `project-diff`, `capture-zone` (MCP: `sky_set`, `sky_generate`, `sky_list`, `siege_block_set`,
`teamconfig_*`, `project_pack`, `skybox_place`, `brush_box`, `worldspawn_set`, `overlap_resolve`, `paint_faces`, `faces_query`, `brush_query`, `entity_query`, `support_scan`, `enclosure_scan`, `light_scan`, `dressing_follow`, `align_brushes`, `distribute_brushes`, `array_place`, `pack_readiness`, `project_diff`, `capture_zone`, `bsp_import`, `bsp_scan`).
84 tools total (including the 17 `game_data_*` / `template_list` / `enum_list` tools). Headless import + agent loop: `bsp_scan` (census) →
`bsp_import` / `run --source-bsp` (hash-verified convert, UV/origin/canonical
stages, validation in the envelope) → `project_validate` → edit tools →
`map_export` / `siege_export` → `--verify-compile` → `project_pack`.
Imported stock docs carry pre-existing validation errors by design: exit 1
with `ok:false` still WRITES the project (no delta baseline); inspect
`validation` and `stages` notes, then iterate. The q3map2 binary is
hash-pinned — never substitute another build, never commit binaries or
third-party map bytes.
