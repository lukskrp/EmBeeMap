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
help [command] | version
```

Exit codes: `0` ok (warnings allowed) · `1` validation errors · `2` usage/IO errors.
`--json` prints one envelope object: `{ok, data, error, code, validation:{errors[], warnings[]}}`
(except `--stdout` raw artifacts, which cannot share stdout with JSON).

Examples:

```sh
node mcp/dist/cli.js validate --project mymap.embeemap.json
node mcp/dist/cli.js validate --project mymap.embeemap.json --json
node mcp/dist/cli.js inspect --project mymap.embeemap.json --json
node mcp/dist/cli.js export-map --project mymap.embeemap.json --out mymap.map
node mcp/dist/cli.js export-siege --project mymap.embeemap.json --stdout
```

## Wire into an agent

**OpenCode** (`~/.config/opencode/opencode.json` or project config):

```json
{
  "mcp": {
    "embeemap": {
      "type": "local",
      "command": ["node", "/abs/path/to/EmBeeMap/mcp/dist/cli.js"],
      "enabled": true
    }
  }
}
```

**Claude Code** (`.claude.json` project scope or `claude mcp add`):

```sh
claude mcp add --transport stdio embeemap -- node /abs/path/to/EmBeeMap/mcp/dist/cli.js
```

> Phase 3 will replace/augment this with a true MCP `tools/list` + `tools/call`
> server over the same op functions. The CLI envelope is already the tool
> result shape, so prompts and goldens carry over.

## Rules (enforced by `mcp/__tests__/cli.test.ts`)

- **Bytes in, bytes out.** Ops never mutate the input file. No `--in-place` until Phase 2.
- **Headless-only imports.** `mcp/src` may import app `lib/` pure modules only.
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
