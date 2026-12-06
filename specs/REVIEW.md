# EmBeeMap Specs — Review Draft v0.1 (Tauri + TS, Windows-only v1, new maps only)

## What is here
- `entity-registry.json` — placeable entity catalogue for the editor inspector + 3D viewport + event graph. Source truth: `Moviebattles-III-main` (`g_spawn.c`, `g_client.c`, `g_saga.c`, `g_trigger.c`, `g_target.c`, `bg_saga.c/h`).
- `siege-schema.json` — JSON Schema (draft 2020-12) for the intermediate `SiegeDef` model. Exporter writes `maps/<map>.siege`; importer (v2) reverses it.
- `siege.example.siege` — minimal valid export using generic Team1/Team2 with labels Rebels/Imperials.

## Key decisions (need your sign-off)
1. **Generic sides**: `side 1 = Team1`, `side 2 = Team2` everywhere (`info_siege_objective`, `teamuser`, `radarteam`). Labels editable. Matches `SIEGETEAM_TEAM1/TEAM2` in `bg_saga.h:7-8`.
2. **V1 entity cut**: ~35 classes fully specified (spawns, objectives, triggers, funcs, core targets, resupply, payload/conquest basics, `NPC_spawner` generic, lights/models/fx). Full 60+ `NPC_*`, bot `waypoint_*`, exotic `target_*`/physics deferred to v2 (`deferredToV2` in registry). Keeps fresh viewport + inspector shippable.
3. **`usetime` = milliseconds**: UI shows seconds (e.g. 5.0s → 5000). Warn if 0 < value < 1000. Matches `g_trigger.c` + tutorial (5000 = 5s hack).
4. **Graph roles**: `trigger/func -> target_delay/relay/counter/scriptrunner/etc -> info_siege_objective/decomplete -> target_siege_end`. `target→targetname` edges must resolve (except `roundbegin_target`/`roundover_target`).
5. **`.siege` limits enforced**: ≤16384 bytes, balanced braces, `Timed` on at most one block, `final ∈ {-1,0,1}`, `RequiredObjectives ≤ count(final==0)` unless `final==1` present, `UseTeam` must resolve to `ext_data/mb2/teamconfig/*.mbtc`, `mapName` must equal BSP base name.
6. **Tauri mapping**: TS owns model + validation + `.map`/`.siege`/`.pk3` text I/O; Rust sidecar only for `q3map2.exe` spawn, dialogs, fs. No engine linking in v1.

## Validation matrix (implemented in TS validators, mirrored in UI)
| # | Rule | Severity |
|---|------|----------|
| E1 | ≥1 `info_player_intermission` | error |
| E2 | ≥16 each `siegeteam1/2` (recommend 32) | warn if 1-15, error if 0 |
| E3 | `info_siege_objective(N,S)` has `ObjectiveN` in side S block | error |
| E4 | `ObjectiveN` without any `info_siege_objective(N,S)` | warn |
| E5 | Dangling `target` (no matching `targetname`) | error (excl. roundbegin/over) |
| E6 | `side` not 1/2 on objective/decomplete | error |
| E7 | `Timed` on both blocks | error |
| E8 | `.siege` >16384 bytes / unbalanced braces | error |
| E9 | `UseTeam` file missing | error |
| E10 | `objgfx/mapgraphic/radargraphic` missing or wrong dims | warn |
| E11 | `usetime` 1-999 ms | warn (likely seconds entered) |
| E12 | `trigger_once` with `usetime>0` but no `USE_BUTTON` | confirm dialog |
| E17 | `worldspawn.sky` unset/unknown (built-in, scanned, or generated) | warn |

## Open questions for you
1. `delay`/`wait` units differ per entity (`target_delay` seconds-float vs `trigger delay` int). Registry currently exposes both; OK to normalize to **seconds-float in UI, export raw**?
2. ~~Include `info_player_siegeteam*_authentic` + payload/conquest spawns in v1~~ — resolved: authentic spawns are in the registry/palette and counted by E2; payload/conquest remain v2.
3. `NPC_spawner(npc_type)` generic vs. full `NPC_*` list in v1? Kept generic for scope; say now if you need concrete Rancor/Droideka tuning v1.
4. Accept `siege.example.siege` as canonical export style (CRLF, `//` comments stripped on export)?

## How to review
- Check `entity-registry.json`: missing keys/spawnflags for your mapping habits? Wrong defaults (`usetime`, `count=-1`, `wait/random`)?
- Check `siege-schema.json`: run any JSON-Schema validator; does your existing `.siege` (renamed to match schema field names) pass?
- Reply with: APPROVED / CHANGES: <list>.
