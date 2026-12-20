# Enclosed generation v1

The CLI and MCP share a synchronous deterministic generator. Emit native
project v1 brushes, entities, siege data and lights. No editor runtime imports.
Same layout and seed give the same document, IDs and report (except save time,
output and compiler paths). Invalid dimensions, unknown options and unbounded
counts are usage errors. Never silently omit a requested feature.

## Surface

`generate-map [--layout file.json] [--preset ID] [--name NAME] [--seed N]
[--size small|medium|large] [--floors N] [--rooms N] [--routes N]
[--crates none|low|medium|high] [--barrels none|low|medium|high]
[--verify-compile] [--q3map2 PATH] [--verify-workdir DIR]
(--out FILE | --stdout | --dry-run)`; CLI overrides layout. MCP `generate_map`
accepts a layout object, out or dryRun, and camelCase compiler options.
`architecture-place --project F --part JSON` and `architecture_place` add
one parametric kit at a world anchor; also a recipe step with `{part: ...}`.
Use existing validation delta and copies-first semantics. `layout-scan` /
`layout_scan` reports spatial and wiring diagnostics for a project.
JSON envelope, exit 0 success, 1 refusal, 2 usage/IO. Generated projects
have no baseline: refuse validation errors, broken required routes or failed
requested verification before writing. Dry runs never write.

## Layout

Version 1 object: `version`, `name`, `preset`, `size`, `seed`, `floors`,
`layout:{rooms,mainRoutes,alternativeRoutes,spawnOpeningScale}`,
`architecture:{stairs,ramps,curvedCorridors,circularChambers,catwalks}`,
`gameplay:{doors,elevators,waterReservoirs,lethalShafts}`,
`dressing:{crates,barrels,preferCorridors,preserveTraversal}`.
Presets: imperial-facility, underground-bunker, spaceship-interior,
industrial-complex, reactor-complex, research-laboratory, temple-interior,
sewer-network, hangar-complex, vertical-stronghold. Defaults are overridable.
The checked-in reactor layout is the acceptance example. Default dressing
off unless requested. Distinct preset dimensions, connectivity or features.

Build a graph of rooms and floor elevations, then allocate shells, openings,
connectors, movers, lights, spawns and optional dressing. Preserve a clear
lane and wider starts. Structural world brushes seal all sides, including
bottoms of death shafts. Curves use convex segments for collision. Water and
triggers require compiler-recognized shaders, not opaque placeholders.
Doors and lifts require native mover entities with deterministic links and
clear travel. Return the graph, counts and diagnostics. Check spawn space,
reachability, headroom, blocked routes, targets and hazards; distinguish
static checks from physical gameplay. Repair or refuse invalid allocations.

## Evidence

Tests cover parts, composition, seed stability, illegal inputs, clearance,
recipe and CLI/MCP parity, output refusal and showcase. Optional compile
uses the agentic-import locked hash and three stages; inspect leak evidence,
brush contents and census. Native MBII ride, retrigger, swim, fall, balance
and team spawn tests require an in-game session. Keep generated output outside
the repository. No CI or lab gate changes.

Verification amendment: the locked VIS stage consumes and removes `.prt`.
Check RBSP lump 16 for a positive cluster count and matching PVS byte count,
and brush contents for non-solid JA water and trigger flags. The extra strict
MCP typecheck covers the shared recipe commands too: preserve narrowing across
mirror callbacks and snapshot restore, eliminate unused bindings, and keep
browser-only audio dispatch guarded when loaded by Node.

Arch seams: W109's XY + Z test alone cannot distinguish adjacent sloping
segments. When an opposing pair of coincident inclined faces separates
both brush point sets, treat contact as a seam. Retain the existing epsilon
and report penetration when segments actually intersect.

## v1.1 — Architectural detailing and corridor profiles (design)

Phase 1 freezes the v1 acceptance example at `a9e5532`, records reference
views and compiler costs and calibrates `narrow`, `medium` and `wide` from
local geometry. Measure the sustained usable passage separately from the
structural shell, short door throats and junctions. Treat generated maps as
controls, never as independent examples of mapper preferences. Runtime
options and geometry changes start in subsequent phases.

The [calibration and acceptance baseline](enclosed-generation-v1.1-baseline.md)
records the six measured runs, reactor control, camera positions and cost
thresholds. Units below are native map units (u).

### Width contract

`--corridor-width auto|narrow|medium|wide` maps to
`detailing.corridorWidth` in the CLI layout file and the MCP layout object.
Default `auto` selects a width per **run**, not per station. An explicit
choice applies to every generated run. `size` still controls length
(768/1024/1280); it never changes the width class. Horizontal bends and
ceiling profiles remain independent. Do not reinterpret `architecture-place`
`width`: on the existing corridor part that is *outer* width including walls.

| Class | Minimum clear path | Reserve per side | Base inside shell | Default use |
|---|---:|---:|---:|---|
| narrow | 128 | 32 | 192 | Dry service passages, optional flanks |
| medium | 224 | 48 | 320 | Ordinary two-way halls, flooded maintenance |
| wide | 384 | 56 | 496 | Major combat lanes, hangars, spawn approaches |

These are guaranteed **finished clear widths** across a straight section,
not distances between unfinished walls. Reserve = (shell − clear) / 2.
Wider gaps between supports are fine. Maintain a continuous centred clear
strip along the plan, measured perpendicular to travel through bends.
Test the full strip from walking surface to 128u above it; vaulted crowns
may rise to the available ceiling. Preserve at least 160u at the centre.
The existing 32×32×64 player check remains a separate minimum. Report actual
minimum clear width, height, station and limiting objects, not just class.
At turns check the swept footprint, not independent centre samples alone.

- Main route default: medium; wide for hangar, reactor and industrial main
  lanes. Alternative routes default narrow. Flooded runs default medium or
  wider. Starting approaches take wide where available. Resolve competing
  automatic roles to the larger requirement. For the reactor use wide main
  lanes and a medium flooded service lane, with a flared start transition.
- Doors, chamber necks, stairs, ramps, lifts and transitions are **separate
  local constraints**, never examples of sustained width. Retain the reactor
  160u door, 256u neck, 280u spawn opening and 192u vertical connectors.
  Expand short landing bays for frames, leaves, pockets and trigger sweeps
  when the shell is too narrow. Report every local constriction and its
  longitudinal extent. Never shrink a broad spawn to fit a tunnel.
- Plan lateral reserves before emitting walls. A 64u crate cannot fit in a
  56u reserve: recess its bay or move it to a wider station. Neither prop
  density nor `ornate` may encroach on the clear strip. Avoid placing both
  columns and cargo in the same slot. Preserve the current 16u minimum
  divider between adjacent shells; re-plan lane offsets before cutting
  openings. If a local flare or requested feature cannot fit, refuse with
  `VALIDATION`, run ID and required vs available dimensions.

### Detail controls and compatibility

Keep project format v1. The target generator accepts layout `version: 2`
for v1.1 defaults, while explicit `version: 1` reproduces the legacy algorithm
and geometry. No layout file or omitted version selects the new defaults.
Never silently ignore a new option on an explicit v1 file: require upgrading
the layout to version 2 first. Keep the existing v1 example as the control;
derive a separate v2 showcase layout. Do not rewrite saved maps on load.

| CLI flag | `detailing` key | Allowed values (first is default) |
|---|---|---|
| `--detail-level` | `level` | `decorated`, `blockout`, `standard`, `ornate` |
| `--corridor-profile` | `corridorProfile` | `auto`, `rectangular`, `chamfered`, `vaulted`, `reinforced`, `industrial`, `arched` |
| `--corridor-width` | `corridorWidth` | `auto`, `narrow`, `medium`, `wide` |
| `--pillars` | `pillars` | `auto`, `none`, `single`, `paired` |
| `--ceiling-ribs` | `ceilingRibs` | `auto`, `none`, `low`, `medium`, `high` |
| `--utility-detail` | `utilityDetail` | `auto`, `none`, `low`, `medium`, `high` |
| `--lighting-style` | `lightingStyle` | `auto`, `neutral`, `industrial`, `emergency`, `ceremonial` |

Precedence: CLI override > layout value > area role > preset > global fallback.
Reject unknown values and contradictory explicit requests as `USAGE`.
Blockout has a plain shell and functional lighting. Standard adds roof
profile and supports. Decorated adds rhythmic ribs, side bays, material
breaks, fixtures and framed transitions. Ornate adds secondary trim and
utilities. Neither structural detail nor lighting requires crates or barrels.
Derive independent deterministic streams from seed, area ID and feature.
Changing lighting, cargo or trim must not reroll topology or wiring.

| Preset | Automatic main profile | Signature |
|---|---|---|
| imperial-facility | reinforced | Paired posts and inset blast frames |
| underground-bunker | chamfered | Heavy lintels, sparse utilities |
| spaceship-interior | chamfered | Ribbed panels and service conduits |
| industrial-complex | industrial | Exposed framing and work lights |
| reactor-complex | vaulted | Paired columns, radial hub, chamfered maintenance |
| research-laboratory | rectangular | Clean inset panels and neutral light strips |
| temple-interior | arched | Tall supports and ceremonial light |
| sewer-network | vaulted | Barrel vaults and lit pipe ledges |
| hangar-complex | reinforced | Broad spans and guide lights |
| vertical-stronghold | arched | Layered arches and marked landings |

### Acceptance for subsequent phases

1. Split planning from brush emission. Replace fixed ±248 offsets and fixed
   cargo slots with section envelopes. Reserve player paths, all mover sweeps,
   triggers, terminal, water exits and shaft rims before ornamentation.
2. Keep the outer shell continuous. Generate continuous roof sections
   between ribs; a flat roof with occasional arch props is not a vault.
   Align segment endpoints, materials, jambs and roof transitions. Only use
   compiler detail flags after demonstrating their RBSP effect. Bound
   repetition and simplify optional trim first; record every omission.
3. Share resolved options, section dimensions, clearance findings, placements,
   exclusions and budget usage across CLI/MCP dry runs and writes. Preserve
   copies-first, no write on failure and the locked compiler gate. Extend
   help, completions, recipe part support, README and mapping skill together.
4. Cover all presets with cargo off and high, all width classes, rotated and
   short sections, transitions and deliberate clearance violations. Compare
   six matched views for blockout, decorated and decorated with cargo.
   Inspect seams, sightlines, lighting and silhouettes. Run the baseline
   gates below alongside the normal release checks. Require separate native
   MBII testing for movement, swimming, lifts, doors, hazards and balance.

### Phase 2 delivery boundary

Version 2 and unversioned generation resolve the seven controls above.
Emit width-aware structural walls, flare bays, necks, reserved cargo and
water exits now. Return `data.reservations` in dry runs and writes, with
`stage: "planning"`, `runs` and `exclusions`. Each run identifies its
role, resolved options, clear strip, shell, local intervals and independent
feature seeds. Profile, support, utility and lighting choices describe
planned space, not finished visual geometry until phases 3–4. Show this
distinction in human output and help. Explicit v1 has no reservation pass.

Measure local distances from hub to spawn. Keep route centres stable across
detail/prop choices using the maximum supported bay envelope. Plan protected
regions around movable, vertical and objective gameplay features before
allocating stations. Keep reserved cargo bays even without cargo so changing
density cannot reroll structure. Reject contradictory blockout overrides;
other explicit feature values take priority over detail-level defaults.

### Phase 3 delivery boundary

V2 now emits convex roof fill over `run`, `cargo` and `water` slices from the
resolved profile, one rib at each such slice centre and wall pilasters in the
central bay (every slice at `ornate`). Door, approach, neck, flare and spawn
slices stay flat, so each profile terminates against an existing bulkhead
face instead of entering a door opening. `standard` emits fill only;
`blockout` emits none. Fill chords are straight segments below the intended
curve: the guarantee is the measured polyline, not the ideal ellipse. The
`vault` and `column` architecture parts make the same construction available
to `architecture-place`, `architecture_place` and recipe steps.

Reactor acceptance measurement at seed 4821: 724 world brushes, 2,321
compiled faces, BSP 2,327,152 bytes (+10.2% over v1), VIS unchanged at 744
clusters, stride 96, length 71,432, 70/70 routes clear, 57 reachable nodes,
zero validation warnings and zero compiler warnings. Explicit v1 still
reproduces the showcase MAP byte-for-byte.

### Phase 4 delivery boundary

The resolved lighting style now sets light colour and intensity and adds a
visible 64u ceiling fixture as a flat world `patchDef2`, not a solid brush:
patches render but never narrow a section or collide. Wall utilities occupy
the side reserve in the central bay for low/medium/high detail, split around
ribs and pilasters; they stay out of the clear strip and above water. Cargo
is placed after fixed architecture in the same deterministic stream order.
Preset identity remains the documented combination of profile, support,
rib, utility and lighting defaults. No new preset may silently fall back to
another preset's full tuple: tests cover all ten.

Reactor acceptance after Phase 4: 784 world brushes, 2,553 compiled faces,
BSP 2,452,524 bytes (+16.2% over v1, inside the +20% review threshold), VIS
unchanged at 744 clusters, stride 96, length 71,432, 70/70 routes clear,
57 reachable nodes, zero validation warnings and zero compiler warnings.
The face count is +39.6% over v1, above the +30% review trigger: the added
faces are the requested vault, rib, pilaster, utility and fixture geometry,
and structural splits remain the profiling priority before any budget change.

### Phase 6 delivery boundary

Reservations now carry `details`, one entry per run: habitable spans,
emitted source brushes by feature (fill, rib, pilaster, utility), skipped
placements with a reason code, and a brush budget. Caps are 16 for
`standard`, 28 for `decorated` and 56 for `ornate`. Source-brush counts are
planning evidence; compiled faces, BSP size, VIS, lightmaps and package size
remain authoritative through verify-compile and packing. A budget overrun is
reported, not silently trimmed: requested explicit detail keeps priority and
the reviewer sees the cost.

The v1.1 showcase retained 70/70 route edges, 57 reachable nodes, 32 safe
spawns, zero mover-travel overlaps, zero validator/compiler warnings and the
verified water/trigger contents. Its final VIS is 744 clusters, stride 96,
length 71,432. The decorated showcase measured 774 world brushes, 2,593
compiled faces, 2,466,308 BSP bytes (+16.8%), 8.58s generate+verify (+4.3%)
and 1,123,019 PK3 bytes (+4.4%) against v1. Faces are +41.8%, the documented
review item; BSP, time and package size stay inside their thresholds.

V2 wing pitch is 544u: maximum 384u strip plus two 72u cargo reserves
and a 16u divider. Use a minimum 16u outside divider too. The graph stores
hub-relative section limits for `layout-scan` after edits. Phase 2 checks
continuous projected box spans on straight wings and the existing sampled
player volume through the rest of the graph; non-box edits use conservative
bounds. Replace the projection for curved sections before Phase 3 emission.
Do not treat spatial diagnostics as proof of engine movement.

Compiler probe on the v2 reactor: setting the MAP detail bit `0x08000000`
on the 60 non-sealing cargo brushes and 36 spawn trim brushes retained
579 compiled brushes and 1,887 faces, solid trim/cargo contents `0x8001`,
and reduced VIS clusters 978 → 744. Apply only to those two v2 categories.
No shell, structural partition or gameplay volume relies on the detail flag.
