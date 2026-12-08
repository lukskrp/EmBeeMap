# EmBeeMap

All-in-one map editor for the **Movie Battles II** (JKA Siege) mod — Tauri + React + TypeScript, Windows-only v1. Paint bricks, place entities and NPCs, sculpt terrain, wire objectives, compile with q3map2, and pack a GameData-ready `.pk3`, all from one window.

![EmBeeMap viewport with the Scen. config tab open](docs/screenshot-main.png)

## Showcase

Hand-drawn in the editor in about 40 minutes — compiles, runs in-game, and its objective completes:

![Hand-built map with NPC spawns, mid-edit in EmBeeMap](docs/showcase-draft-map.png)

## Features

- **17-layer viewport** — world brushes, entities, imported `.pk3` models (md3/ase/obj mesh, glm/mdr proxies), ghosts, plan inset, RTS view, environment sky/grass
- **Toolbox palettes** — bricks, glass & breakables, objective kits, NPC roster with sides/behavior, session-imported models, saved stamps + mirror-copy
- **Face painting** — per-face texture paint with drag sweep, whole-brush paint, unpainted-face census
- **Terrain tools** — raise/lower/smooth/flatten/slope stitching, tall-solids toggle, terraform patch builder
- **Scen. config tab** — round titles (`wonround`/`lostround`), background music (`worldspawn.music`), victory/defeat stingers, drag-and-drop audio ingest, per-track `.pk3` packing
- **Validation + one-click fixes** — live Issues list (E1–E20, W-codes) with previewed fixes
- **Headless CLI + MCP server** (`mcp/`) — 50+ tools operating on `MapDoc` JSON: validate, inspect, place, paint, recipes, snapshots, pack
- **Full loop proven** — build → compile → pack → install → dedicated-server play

## Install (mappers)

Requirements: **Windows 10/11 64-bit** (WebView2 ships with Windows), a **Jedi Academy + Movie Battles II** install (for play-testing), and a **`q3map2.exe`** for Compile (see below).

1. Download `EmBeeMap_*_x64-setup.exe` (or the `.msi`) from [Releases](../../releases).
2. Install and launch. The app starts with a sample map and the *First room in 3 steps* coach card.
3. **Folder…** → pick your `GameData` dir, then scan it as an asset root (Textures tab).
4. **q3map2** — EmBeeMap does *not* bundle a compiler (q3map2 is GPL-2.0; see [its project](https://github.com/Garux/netradiant-custom/releases)). Grab `q3map2.exe` from the [NetRadiant-custom releases](https://github.com/Garux/netradiant-custom/releases) (any recent `windows-x86_64` build; validated against the NetRadiant-custom 2.5.17-line builds) and drop it **next to `EmBeeMap.exe` or anywhere on `PATH`** (devs: `src-tauri/bin/` also works — see `src-tauri/bin/README.md`) — or hit **Get q3map2…** in the header to open the download page. Compile will tell you exactly where it looked if it can't find it.
5. New map → build → **Compile (q3map2)** → **Pack** tab → **Send to game** (or install the `.pk3` into `GameData/MBII` by hand) → `devmap <name>` / `map <name>` in-game.

No account, no network needed after install — everything runs locally.

## Quick start workflow

New → drop Floor slabs (stay armed for multi-drops) → add Team 1/2 spawns + a light → open the **Scen. config** tab for round titles/music → **Compile (q3map2)** → Pack → Send to game. The bottom-drawer **checklist** tracks all ten gates from layout to packed `.pk3`.

## Development setup

Requirements: **Node 20+**, **Rust stable** (via rustup), Git. (Tauri prerequisites: WebView2 SDK resolves via the system WebView2.)

```sh
git clone https://github.com/lukskrp/EmBeeMap.git
cd EmBeeMap
npm install
npm run tauri:dev     # desktop app with hot reload
```

Standing gates (run before every commit):

```sh
npx tsc --noEmit      # types
npm test              # full vitest suite (npx vitest run)
npm run build         # production frontend
node scripts/smoke.mjs  # headless Edge smoke (shell + canvas + flows)
npx tauri build --debug  # fresh debug exe (what the desktop shortcut runs)
```

## Project layout

| Path | What's there |
|---|---|
| `src/` | React + Three.js editor (`components/`, `lib/` pure map logic, `hooks/`, `store.ts`) |
| `src-tauri/` | Minimal Tauri v2 shell: window + `compile_map`/`scan_asset_root`/`read_asset_file` commands |
| `mcp/` | Headless CLI (`embee`) + MCP server: validate/inspect/place/paint/recipes/snapshots/pack |
| `scripts/` | `smoke.mjs`, texture fetchers, icon generators, schema validation |
| `src/assets/` | Bundled CC0 textures (Kenney, ambientCG — see `CREDITS.md` + fetch scripts) |

Conventions that matter: MCP operates on `MapDoc` JSON via pure `lib/` (shared `{ok,data,error,code,validation}` envelope, exits 0/1/2); world geometry paint stays world-only; NPCs are spawn markers only; no `.map`/`.siege` format changes; **base-JKA assets are never redistributed** (link/index/scan only — user-loaded).

## License

Apache-2.0 — see [LICENSE](LICENSE) and [NOTICE](NOTICE). Third-party texture provenance lives in [CREDITS.md](CREDITS.md).
