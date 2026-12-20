# Enclosed generation v1.1 — Phase 1 evidence

Reference: `a9e5532`, 2026-12-20, Windows 11, Node 24.15.0. This is a
measurement record for the [design contract](enclosed-generation-spec.md),
not a description of flags shipped by v1.

## What the local maps support

Measure RBSP v1 world-model solids, not texture sizes or room bounding boxes.
Each row is one straight, enclosed, constant-width **run**, not one map or
one independent design decision. Coordinates are map units. The cross-axis
interval is Y for X travel and X for Y travel.

| Map | Travel interval | Cross-axis interval | Floor Z | Length | Clear width | Headroom |
|---|---|---|---:|---:|---:|---:|
| by_tcw_grievous | Y −3520…−3136 | 5080…5184 | 136 | 384 | 104 | 176 |
| by_tcw_grievous | X 3488…4116 | −3800…−3664 | 136 | 628 | 136 | 224 |
| by_tcw_grievous | X 1200…1664 | −3256…−3048 | 136 | 464 | 208 | 224 |
| by_tcw_grievous | X 0…1024 | −3256…−3048 | 136 | 1024 | 208 | 224 |
| by_tcw_grievous | X 5192…5888 | −2744…−2368 | 136 | 696 | 376 | 368 |
| by_tcw_swgeek | X −3800…−3416 | 592…824 | 16 | 384 | 232 | 240 |

**Decision:** choose 128u for the 104–136u service examples, 224u for
208–232u passages, 384u for the 376u broad run. All land on a 32u grid.
The wide class has only one qualifying reference. The two 208u runs
share a wall line. These are starting dimensions, not population percentiles.
`mymap` had no qualifying runs, so it contributes no width estimate.

### Sampling and cross-check

- Read `maps/*.bsp` directly from the local Clone Wars example PK3 and
  `mymap.pk3`. SHA-256 prefixes: `f7b5f30c7909` (grievous), `5f90eaaef8ed`
  (swgeek), `add935e71673` (mymap). The lab swgeek copy is the same BSP.
  Do not count duplicate copies, synthetic compiler fixtures or the generated
  showcase as independent evidence. No third-party map files are included.
- Decode model 0 brush ranges, shader contents, side planes and convex
  vertical intervals. Keep solid brushes except sky materials. At flat floor
  elevations, sample cell centres on an 8u grid, then repeat at 4u. Require
  floor support, an overhead solid 80–512u above the floor, no intervening
  solid below 80u, and walls on both sides at both +24u and +64u.
- Scan both axes for contiguous constant wall pairs, width 64–768u, length
  at least **max(128u, 1.5 × width)**. This filters short openings, most
  junctions and square rooms. Both grids gave the same six widths. Only
  the 136u run changed length (624u vs 628u); table uses the finer grid.
- Verify each width directly against convex plane intersections at 20%,
  50% and 80% of length, at +24, +48 and +64u. All 54 probes agree with
  the table. Centre floor-to-roof distances agree at all three stations.
  This excludes diagonals, curved or sloped routes, patch-only boundaries,
  movers and model collision; it is not a full player navigation test.

## Imperial Reactor control

`mcp/examples/imperial-reactor.json`, seed 4821, layout version 1. Layout
SHA-256 `97E54EFA0E2E3A0055902AF263198163C0D0A94C3E95445BAA451B8D9C7E3116`.
The original showcase is retained separately from future decorated builds.

| Location | v1 dimensions / constraint |
|---|---|
| Main wing | 1,024u run; 496u shell interior, 240u floor to ceiling; lanes Y ±416 |
| Cargo | Slot centres ±192u from lane centre; 64u crate leaves a 320u centred strip with paired placement |
| Openings | 160u door, 256u chamber neck, 280u spawn exit; 160u lintel height |
| Stairs / ramp | 192u wide, 256u rise over 1,024u; 16 × 16u stair rises |
| Lift | 192u square platform, 200u upper cut, 256u travel |
| Flooded bay | 464 × 304 × 112u; maintain the full water exit |
| Catwalk | 128u deck; 112u between inside rail faces |

Cross-check: relaxing only the aspect filter recovers 34 constant 496u
segments of at least 128u from the reactor BSP. Bays, frames and cargo
break up longer stretches. V1 `size` varies run length only. The standalone
`corridor` part instead defaults to 192u **outside** and 16u walls (160u
inside). These numbers are not interchangeable.

### Reference views

Six 1280×720 offline BSP renders using packed textures and baked lightmaps.
100° horizontal FOV, eye 50u above floor, Z up, yaw from +X towards +Y,
positive pitch up. Lighting and translucent water are approximations;
movers are in their compiled positions. These are not MBII screenshots.

| View | Eye XYZ | Yaw / pitch | Design comparison |
|---|---|---|---|
| Start | −2256, 48, 306 | 0 / 2 | Frame both exits without narrowing them |
| Main lane | −1736, 416, 306 | 0 / 2 | Replace the flat span with a visible vault and paired supports |
| Maintenance | −1704, 416, 50 | 0 / 4 | Distinguish the service roof; retain a readable water exit |
| Lift | −2112, 152, 306 | 207 / −12 | Make the flush platform and controls recognizable |
| Reactor | −544, 240, 306 | −24 / 1 | Tie support rhythm into the existing ceiling rings |
| Gate | −990, 416, 306 | 0 / 6 | Reveal leaf edges and frame depth against the dark wall |

### Cost baseline and proposed review thresholds

Three separate CLI invocations per mode, same machine and layout. Generate
times: 1.829, 1.865, 1.808s. Generate with verification: 7.792, 8.225,
8.419s. These are end-to-end wall times, not per-stage engine timings.
Compiler-reported BSP/VIS/LIGHT rounded to 0/4/1s. VIS is the main cost.
Compare medians on the same host, concurrency and flags. Re-baseline on a
different machine. PK3 sizes vary slightly; never gate on binary hashes.

| Metric | Baseline | Decorated review threshold |
|---|---:|---:|
| Generate median | 1.829s | +25% |
| Generate + verify median | 8.225s | +25% |
| World brushes / source entities | 494 / 129 | Track by feature |
| Compiled brushes / entities | 539 / 80 | Track by feature |
| Faces / triangles / vertices | 1,829 / 4,806 / 8,447 | +30% faces |
| Lightmaps | 11 (540,672 bytes) | 14 maximum |
| VIS clusters / active portals | 1,022 / 5,662 | Track structural splits |
| PVS length / stride | 130,824 / 128 bytes | +15% length |
| BSP bytes | 2,111,216 | +20% |
| PK3 bytes | 1,075,774–1,075,776 | +20% |

These thresholds trigger profiling and design review, not automatic
permission to remove requested detail. Compare the same seed with cargo
on. Keep correctness gates independent of performance.

**Hard gates:** all 32 spawns supported, all 57 original nodes reachable,
70/70 original route edges clear plus any added routes, no travel overlaps,
zero validator errors or warnings. Preserve 12 paired doors, two lifts,
one lethal shaft and the terminal chain. Require clean locked BSP/VIS/LIGHT,
valid PVS, 18 non-solid triggers (`0x400`), one water brush (`0x80000004`)
and matching packaged BSP, shader and team files. The static mover advisory
remains expected. No inference of native gameplay success from compilation.

### Implementation audit

`mcp/src/ops/facility.ts` fixes centre offsets, ±248u wing walls, spawn
frames, pocket thickness and cargo slots independently. Derive these
together before emission. `architecture.ts` already has convex segments,
arches and local yaw. `layout-scan.ts` samples a 32×32×64 body at 8u
intervals; one clear line is insufficient for a width guarantee.
`src/lib/mapParser.ts` preserves optional face contents/flags and strips
the compiler texture prefix. Verify detail behavior on a compiled fixture;
serialization alone is not proof. `mcp/src/ops/pack.ts` stages bundled
materials and gameplay shaders. Audit any additional material in the PK3.
