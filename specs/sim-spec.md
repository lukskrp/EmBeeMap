# EmBeeMap — EmBeeSim Play Mode (abstracted in-map simulation)

EmBeeSim answers one question: *"does this map's logic work?"* It is a kinematic
approximation of JKA Siege semantics — no ballistics, no AI, no navmesh.

## What it simulates (and what it deliberately doesn't)

| Simulated | NOT simulated |
|---|---|
| Fly avatar (WASD + QE, Shift sprint), point-vs-brush collision push-out | No gravity, crouch, ladders; no camera collision (camera may clip) |
| Trigger enter / hold-E-to-hack (`usetime`), `teamuser` filtering, INACTIVE spawnflag | No damage, weapons, use-key except E-hold |
| `target_delay/relay/counter/random/print`, `func_timer`, activate/deactivate | `func_*` movers don't animate (they log + fire targets) |
| `info_payload_checkpoint` / `target_extend_time`: `timeToAdd` + message, then fires `target` | No payload HUD/cart logic; checkpoints are logic nodes, not visuals |
| `info_siege_objective/decomplete`, round timer (`Timed`), `target_siege_end` | No scoring beyond win/lose message; no respawns |
| NPC stand-ins: guard (face avatar), patrol (path_corner chains), wander in radius + repick | No pathfinding (straight lines, may clip brushes); no combat |
| Click NPC to kill → fires its `target` (death chains like the rancor gate) | No health/damage model; kill is binary |
| NPC name tags always face camera; hidden-layer NPCs don't simulate | NPC visuals are boxes, never models (by design) |

## Architecture

- `src/lib/sim.ts` — pure logic, fully unit-tested:
  - `SimEngine` — event dispatch (`fireTargetname`/`use`) mirroring `G_UseTargets`
    semantics: `RELAY` team flags + RANDOM pick-one, `counter` threshold + reset,
    `delay` via sim-time scheduler, `prime()` for INACTIVE + `trigger_always`.
  - `pointInBrush` / `pushOut` — oriented-plane convex tests for triggers + collision.
  - `resolvePath` — `targetname` chain following with loop guard.
- Viewport owns the per-frame loop (avatar, NPCs, triggers, timers, camera follow);
  store holds only HUD state (`sim` slice: playing/side/objectives/messages/roundOver/timeLeft).
- NPC visuals: colored box + canvas tag sprite (`makeTag`), registered per entity id.
- Registry: `NPC_spawner` full entry (spawn keys + `sim_*` keys); direct `NPC_*`
  classes resolve via a generic fallback def; roster (`src/lib/npcRoster.ts`) generated
  from the fork's `g_spawn.c` spawn table with groupings + SWTOR/CIS/Wookiee notes.

## Tests

- `src/lib/__tests__/sim.test.ts` — event propagation incl. siege messages, counter
  thresholds, team-flag filtering, delay scheduling with fake time, INACTIVE priming,
  patrol loop-guard, collision push-out, NPC roster resolvability, E16 gating.
- Headless playthrough in `scripts/smoke.mjs` (Play → hold W → screenshot + HUD asserts).

## Known v1 limitations (future work, not bugs)

- Camera has no collision (clips through walls when flown into them).
- NPCs ignore collision and move through geometry.
- No audio, particles, or lighting preview of objectives.
- Sim state resets on map edit (rebuild), not preserved across edits.
- `trigger_push/teleport/hurt` and payload/conquest specifics log instead of acting.
