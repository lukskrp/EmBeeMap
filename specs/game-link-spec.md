# Game Link Spec (EmBeeMap v0.5)

Fast iteration without repacking: loose files under `GameData/` override same-path `.pk3` content.

## Settings (persisted localStorage)
- `emmeemap.gameDir` — the `GameData` folder (Tauri dir picker; free-text in web preview, used only for display).
- `emmeemap.gameExe` — `jamp.exe` for one-click launch (Tauri only).

## Actions (Pack tab → "Send to game", src/lib/gamedir.ts)
- **Install text assets**: writes `maps/<map>.siege`, `scripts/<map>.arena`, referenced `ext_data/.../*.mbtc`
  (and optionally `maps/<map>.map`) straight into GameData. Re-run after every siege/team edit — no compile needed.
- **Install .bsp**: copies the attached compile output to `maps/`. Re-run after geometry changes.
- **Copy devmap cmd**: `devmap <map>` to clipboard (paste in the JKA console, Shift+~).
- **Launch game**: opens the configured exe (Tauri `open`). No args are passed — the engine quirk
  (Tauri shell scoping forbids arbitrary binary args) is sidestepped: paste the copied command in-console.

## Non-goals v1
No auto-watch/copy on save, no log tailing from the game, no mod-profile switching.
