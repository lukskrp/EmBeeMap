# Texture/Shader Browser Spec (EmBeeMap v0.4)

## Asset roots
- **Tauri**: user picks a `GameData/base`-style dir → Rust `scan_asset_root` walks `.pk3`s, reads **central directories only**
  (no decompression), returns texture paths (`textures/*.jpg|png|tga`) + `scripts/*.shader` paths. `read_asset_file` extracts one file
  (base64), path-contained to the root (rejects `..`, absolute paths, pk3 names with separators).
- **Web fallback**: user picks `.pk3` files → `zipList.ts` parses EOCD + central directory in-page, `extractZipEntry` inflates
  single files on demand with fflate. No ZIP64 (JKA-era pk3s don't need it; throws a clear error otherwise).

## Shader index (`shader.ts`)
- Tokenizer strips `//` comments; grammar: `name { global cmds { stage cmds } }`. Stray blocks (tables) skipped.
- Per shader: `qer_editorimage`, `surfaceparm`s, stage `map`/`clampmap`s. `tool` = under `system/`|`common/` or `nodraw`.
- Thumbnails prefer the shader's `editorImage` (usually a jpg preview of a multi-stage effect).

## Thumbnails
- jpg/png → blob URLs; **.tga** → `tga.ts` (type 2/10, 24/32-bit) → canvas → data URL (browsers can't show TGA).
- `thumbCache` keyed by normalized key; cheapest file preferred (jpg → png → tga).

## Editor wiring
- **Paint mode**: click a Texture card → `paintTexture`; viewport clicks apply to all faces of the hit brush
  (world brushes are pickable in this mode via `userData.brushRef`). Banner shows active texture + stop button.
- **Per-face**: Inspector lists every plane of the selected brush entity with a texture field + "pick" arming;
  the browser's "use for face" button writes `updatePlaneTexture` and reselects the entity.
- **Used/missing**: computed from all map planes. Missing (not in textures nor shaders) → validator **E13** (warn, skipped
  until the first root is scanned so fresh projects aren't red). Trigger brushes without `system/trigger` faces → **W107**.
- **Pack**: missing-texture hint points at Pack extras; extra in-pack paths are now editable
  (e.g. `textures/mymap/wall01.jpg`), validated against `..` escapes and case-insensitive duplicates.

## Non-goals v1
No GPU texture rendering in the viewport (flat colors + trigger-green volumes stay), no `.pk3` write-back to asset roots,
no shader *authoring* (browser reads; authoring lands with a material editor later).
