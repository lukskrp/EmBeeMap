# Ice surface spec (S1 spike evidence, passed)

Slippery faces for JKA/MB2. The engine chain is verified in-tree, and the
q3map2 round-trip is verified empirically with the repo's own build
(`src-tauri/target/debug/q3map2.exe`, 2.5.17n line). Throwaway probe:
`C:\blz\tmp\opencode\ice-spike\spike.mjs` (not in repo).

## Engine chain (source, not folklore)

- `surfaceparm slick` -> `SURF_SLICK` in the shader surfaceparm table, all
  three renderers (`codemp/rd-vulkan`, `rd-dedicated`, `rd-vanilla`
  `tr_shader.cpp`): `{ "slick", CONTENTS_ALL, SURF_SLICK, CONTENTS_NONE }`.
- `SURF_SLICK = 0x00004000` (`codemp/game/surfaceflags.h`).
- Physics honors it in base JKA and MB2 (`codemp/game/bg_pmove.c`,
  `source/game/bg_pmove.c` — MB2 adds oil-slick knockdown on top).
- The game loads shader files from **`shaders/*.shader`**
  (`ScanAndLoadServerShader`/`ScanAndLoadShaderFiles`: `FS_ListFiles("shaders",
  ".shader")`). `scripts/` is NOT scanned by the game or by q3map2.

## q3map2 findings (this build, `-game ja`)

- Compiled `.bsp` shaders lump carries `surfaceFlags: 16384` (`0x4000` =
  SURF_SLICK) for the test shader, `contentFlags: 32769`. Slick applies
  **with and without** the staged image; the image only silences the
  "Couldn't find image" warning — still always staged (zero-warning rule).
- q3map2 loads `EmBeeMap/shaders/*.shader` ("entering shaders/..." in the
  log); `EmBeeMap/scripts/*.shader` is ignored (no "entering" line).
- The `-game ja` build prepends `textures/` to every brush token, so staged
  compile input must be **prefix-less** (`embeemap/ice`), yielding the
  single-prefix BSP name `textures/embeemap/ice`. Same adaptation as
  `serializeMapForCompiler` (see mapParser docs).
- Brush winding must match the app's `boxBrush` plane order (a hand-derived
  mirrored order compiles to zero surfaces).

## Consequences for the editor

- Ice = faces carrying `textures/embeemap/ice` + a generated shader
  (`shaders/embeemap_ice.shader`: `qer_editorimage` + `surfaceparm slick` +
  one `map` stage) + generated pixels (`textures/embeemap/ice.tga`).
- Staged for compile into the `EmBeeMap/` VFS game dir; packed into the
  `.pk3` at the same GameData-relative paths (engine-proven `shaders/`).
- `func_breakable` (registry: health default 10, "shootable/breakable
  brush") is the breakable wrapper — already the app's crate pattern, so no
  engine probe was needed for that half.
