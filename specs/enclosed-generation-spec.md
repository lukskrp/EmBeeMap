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
