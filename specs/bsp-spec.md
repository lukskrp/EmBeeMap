# .bsp Format Notes (EmBeeMap F1 spike, verified Dec 2026)

Source of truth: `Moviebattles-III-main/source/qcommon/qfiles.h`
(`BSP_IDENT` = little-endian `"RBSP"`, `BSP_VERSION` = 1, 18-lump
`dheader_t`) and the engine loader (`codemp/rd-vulkan/tr_bsp.cpp`,
`shared/rd-rend2/tr_bsp.cpp`).

Verified against the real thing: `Test_Make_Maps/mymap.pk3` →
`maps/mymap.bsp` (1,225,628 bytes, compiled by this repo's own q3map2
2.5.17n line), parsed with a throwaway script
(`C:\blz\tmp\opencode\bsp-spike\parse.mjs` — NOT shipped).

## Header

- Magic `"RBSP"` (NOT `"IBSP"`), version `1`. q3map2's `-convert` without
  `-game ja` rejects this file (`not a IBSP file`); with `-game ja` it
  converts fine. **The exact F3 invocation is therefore:**
  `q3map2 -convert -format map -game ja <file.bsp>`.
- 18 lumps × (fileofs, filelen int32 LE); all 18 pairs in-bounds on the
  sample. Lump order = `qfiles.h` `LUMP_*` table (ENTITIES 0 … LIGHTARRAY 17).

## Compiled struct sizes (JKA ≠ stock Q3 — verify, don't assume)

| Lump | Size | Count on sample | Note |
|---|---|---|---|
| DRAWVERTS | **80** (`%44` fails) | 3,769 | `xyz + st + lightmap[4][2] + normal + color[4][4]` |
| SURFACES | **148** (`%104` fails) | 580 | `dsurface_t` per qfiles.h |
| SHADERS | 72 | 13 | `char[64] + 2×int32` |
| DRAWINDEXES | 4 | 3,978 | all in `[0, 3769)` |
| PLANES | 16 | 1,334 | |
| NODES | 36 | 931 | |
| LEAFS | 48 | 935 | |
| MODELS | 40 | 3 | |
| BRUSHES / BRUSHSIDES | 12 / 12 | 234 / 1,436 | |
| FOGS | 72 | 0 | empty on sample |
| LIGHTMAPS | 49,152 | 8 | 128×128×3 |
| LIGHTGRID | 30 | 5,432 | `dgrid_t` 12+12+4+2 |
| ENTITIES | text | 79 blocks | starts `{`, contains worldspawn |

## Faces

- All 580 surfaces on the sample are type 1 (planar). Triangulation check:
  first planar surface (4 verts, 6 indexes) — all coords finite, indexes
  local to its vert window, bbox sane
  (`-1520,-1632,0 … -1520,3216,1024`).
- Shader names parse clean (`textures/kenney/light_floor`, `noshader`,
  `textures/system/caulk`, …).

## Convert round-trip (q3map2 2.5.17n, `-convert -format map -game ja`)

- `mymap.bsp` (1,197 KB) → `work_converted.map` (244 KB), zero errors;
  only benign `Couldn't find image for shader ...` warnings (no textures
  staged in the probe dir — names are preserved regardless).
- Output is a clean standard `.map`: `// brush N` blocks, 6-plane
  brushes, worldspawn keys intact (`ambient`, `message`, `sky`).
- Entity fidelity: **79/79** — every entity-lump block survives, all key
  classes present (siege spawns, objectives, decomplete, capture/hurt
  triggers, counter, NPCs, hologram).
- Brush fidelity (documented loss): 234 brushes out of the face soup vs
  ~90 authored solids — split faces don't re-merge. Texture refs come back
  without the leading `textures/` prefix (`kenney/light_floor`), which the
  app's own staging convention already tolerates.
- Verdict: convert is a faithful *decompile for editing*, not a
  round-trip. The loss is visible and quantifiable, which is exactly why
  F3 routes it through normal validation on load.
