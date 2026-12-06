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
skybox-place --project F --min x,y,z --max x,y,z --lid N [--sky S]
brush-box --project F --min x,y,z --max x,y,z --texture T [--face AXIS=T ...] [--yaw N] [--entity C] [--set k=v ...] [--targetname N]
worldspawn-set --project F --key K [--value V | --delete]
overlap-resolve --project F [--max-rounds N] [--strict]
paint-faces --project F --to TEX [--from TEX] [--unpainted] [--at x,y,z [--radius R] | --index N] [--face N | --normal x,y,z] [--region x0,y0,z0,x1,y1,z1] [--dry-run]
faces-query --project F [--from TEX] [--unpainted] [--at x,y,z [--radius R] | --index N] [--normal x,y,z] [--region x0,y0,z0,x1,y1,z1] [--group-by brush] [--limit N]
brush-query --project F [--at x,y,z [--radius R] | --index N] [--region x0,y0,z0,x1,y1,z1] [--texture TEX] [--origin BRICK] [--unpainted] [--min-size dx,dy,dz] [--max-size dx,dy,dz] [--limit N]
entity-query --project F [--classname C] [--targetname T] [--id ID] [--side 1|2] [--region x0,y0,z0,x1,y1,z1] [--search Q] [--xref NAME] [--limit N]
support-scan --project F [--drop N] [--region x0,y0,z0,x1,y1,z1] [--limit N]
enclosure-scan --project F [--region x0,y0,z0,x1,y1,z1] [--depth N] [--min-area N] [--limit N]
light-scan --project F [--spacing N] [--eye N] [--dark N] [--min-area N] [--region x0,y0,z0,x1,y1,z1] [--limit N]
pack-readiness --project F [--limit N]
project-diff --project NEW --against OLD [--limit N]
capture-zone --project F --at x,y,z [--side 1|2] [--stem NAME] [--size N] [--height N] [--radius N] [--usetime N] [--spawnflags N] [--texture T] [--light N] [--allow-overlaps] [--dry-run] (--out F | --in-place | --stdout)
dressing-follow --project F --brick ID [--anchor SUBSTR] [--region x0,y0,z0,x1,y1,z1] [--offset dx,dy,dz] [--texture T] [--yaw N] [--allow-overlaps] [--limit N] [--dry-run] (--out F | --in-place | --stdout)
align-brushes --project F --axis x|y --edge min|max|center [--to N] [--region x0,y0,z0,x1,y1,z1 | --texture T | --origin BRICK | --at x,y,z] [--dry-run] (--out F | --in-place | --stdout)
distribute-brushes --project F --axis x|y --mode center|edge [--region x0,y0,z0,x1,y1,z1 | --texture T | --origin BRICK] [--dry-run] (--out F | --in-place | --stdout)
array-place --project F --brick ID --at x,y,z --along dx,dy,dz --count N [--rows R --row-step dx,dy,dz] [--texture T] [--yaw N] [--allow-overlaps] [--limit N] [--dry-run] (--out F | --in-place | --stdout)
pack-project --project F --out F.pk3 [--bsp F.bsp] [--long-name T] [--fraglimit N]
help [command] | version
```

Every write op ends with `--out <file>` (new file), `--in-place` (explicit
overwrite), or `--stdout`. Choose exactly one. Add `--allow-overlaps` to
brick/glass drops to bypass the default snap/no-overlap rule. Brush targets
are resolved per call from `--at x,y,z` (+ optional `--radius`) — there are
no durable brush indices. Entity targets use stable `--id` or `--targetname`.

Exit codes: `0` ok (warnings allowed) · `1` validation errors **or refusals** · `2` usage/IO errors.
`--json` prints one envelope object: `{ok, data, error, code, validation:{errors[], warnings[]}}`
(except `--stdout`, which emits the artifact/project text; with `--json` the
envelope carries that text in `data.text`).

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

## MCP tools (44)

Read: `project_validate`, `project_inspect`, `project_read`, `map_export`,
`siege_export`, `palette_list`, `registry_list`, `sky_list`, `faces_query`,
`brush_query`, `entity_query`, `support_scan`, `enclosure_scan`, `light_scan`,
`pack_readiness`, `project_diff`, `capture_zone`.
Write (all auto-validating, copies-first): `brick_place`, `glass_place`,
`kit_place`, `entity_place`, `brush_cut`, `field_set`, `brush_move`,
`brush_delete`, `entity_delete`, `siege_objective_add`, `sky_set`,
`sky_generate`, `siege_block_set`, `teamconfig_set`, `teamconfig_seed`,
`teamconfig_class_add`, `teamconfig_class_remove`, `project_pack`, `skybox_place`,
`brush_box`, `worldspawn_set`, `overlap_resolve`, `paint_faces`, `dressing_follow`,
`align_brushes`, `distribute_brushes`, `array_place`.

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

## Tests

```sh
npx vitest run mcp/__tests__/cli.test.ts   # from EmBeeMap/ (builds the bundle inline, runs it headless)
```

Covers: op contracts + golden fixtures (`mcp/testdata/`), the import boundary,
and an end-to-end spawn of the bundled CLI under plain Node (proves no
Vite/DOM/Tauri dependency leaks in).
