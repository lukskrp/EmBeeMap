# EmBeeMap (scaffold v0.1)

All-in-one MB2 (JKA Siege) map editor. Tauri + React + TS. Windows-only v1, new maps only.

## Quick start (Windows)
1. Install Node 20+, Rust stable, WebView2 (preinstalled on Win10/11), `cargo install tauri-cli` or use `npx tauri`.
2. `npm install`
3. `npm run tauri:dev` — runs Vite (port 1420) inside Tauri window.
4. `npm run typecheck` / `npm test` (vitest: 30+ assertions over map/shader/mbtc/q3map2/pack/tga/icarus/siege) / `npm run validate:schemas`.
5. q3map2: drop `q3map2.exe` beside the built app (or anywhere on PATH) — resolved at runtime, intentionally not bundled (see `src-tauri/bin/README.md`).
6. Icons: `src-tauri/icons/icon.ico` is a scaffold placeholder (from `scripts/gen_placeholder_icon.py`). Before release packaging, run `npx tauri icon icon.png` with real art, then `npm run tauri:build`.

## Layout
- `specs/` — `entity-registry.json`, `siege-schema.json`, `siege.example.siege`, `map-parser-spec.md`, `REVIEW.md`.
- `src/types/` — `siege.ts`, `entities.ts` (hand-kept in sync with schemas).
- `src/lib/` — `mapParser.ts` (.map subset), `siegeExport.ts`, `validation.ts` (E1–E12 subset).
- `src-tauri/` — `main.rs` (`compile_map` sidecar + log events `q3map2-log`), `tauri.conf.json` (msi/nsis, Windows-only), `capabilities/default.json`.

## Next steps
- Viewport (Three.js brush/entity rendering) + event graph (React Flow) + inspector bound to registry.
- `q3map2` log parser (clickable errors), `devmap` launcher, `.pk3` packer, teamconfig (`.mbtc`) editor.
