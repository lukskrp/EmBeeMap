# EmBeeMap changelog

## v0.2.0 — bot routes, sketch view, music, reference overlay, snapshot playtest

Agent-usable map editor milestone: everything below is reachable headlessly
through the `embee` CLI / MCP server (62 tools), and every number below is
covered by the standing gate (`tsc`, full `vitest`, `npm run build`, headless
`smoke.mjs`).

### Bot-route waypointing (D1–D4)
- JKA-native `.wnt` export (`botroutes/<map>.wnt` pack sidecar, 512 KB game
  cap enforced), verified byte-compatible against stock `assets0.pk3`.
- In-editor graph: W tool drop/drag/link, ≤400u auto-link, forceJump toggles,
  flag checkboxes, orphan highlighting, journaled undo.
- Walkability validation E21–E24 (capsule-walk edges, node placement) with
  one-click fixes; forceJump arcs exempt.
- MCP: `waypoint-add/list/link/delete/validate` + recipe steps.

### Sketch / architect diagram view (B1–B4)
- Texture-less sketch viewport mode; 2D room detection (rooms/corridors/
  alcoves, door plugs); name tags + door diamonds; SVG/PNG diagram export.

### Music player (A1–A3)
- Now-playing strip for the 5 scenario tracks, repeat/shuffle/next,
  per-project memory, seek bar, single-voice coordination with previews.

### Reference image overlay (C1–C4)
- Floating reference panel (Tauri copy-in, web session-only), opacity +
  always-on-top; pin-to-viewport overlay with scale/offset; named camera
  bookmarks (B save, Shift+B cycle, stored in MapDoc); side-by-side pane
  with difference heatmap.
- Closeness heuristic 0–100 (Sobel edge alignment + edge IoU) via
  `overlay-score --bookmark` for agent iteration.

### Snapshot playtest (E1–E4)
- EmBeeSim walk mode + objective link + patrol/wander dummies; path +
  screenshot recording to `playtest/<run>/`; one-click cordon-clipped
  playtest copies (no compile); in-app "Score run" vs the overlay.
- First-class MCP: `playtest-copy` + `playtest-score` (62 tools total).

## v0.1.0 — first public release
- All-in-one MB2 map editor (Tauri + React + Three.js, Windows x64):
  fresh viewport, bricks/glass/kits, validation + one-click fixes, recipes,
  cordon/region compile, q3map2 + pack + install + dedicated-server loop.
- Apache-2.0, CC0-only bundled assets, user-provided q3map2.
