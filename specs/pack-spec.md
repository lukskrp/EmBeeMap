# .pk3 Pack Spec (EmBeeMap v0.3)

`.pk3` = plain ZIP (fflate `zipSync`, level 6). File name: `<map>.pk3`.

## Manifest (built by src/lib/pack.ts `buildPack`, pure/testable)
| Path | Source | Notes |
|---|---|---|
| `maps/<map>.siege` | generated | `exportSiege`; errors block the pack |
| `scripts/<map>.arena` | generated | `{\n\tmap "<map>"\n\tlongname "<long>"\n\ttype "siege"\n}` (ui_gameinfo.c reads `scripts/*.arena`) |
| `ext_data/mb2/teamconfig/<UseTeam>.mbtc` | generated × sides | one per distinct UseTeam; `serializeMbtc` errors block |
| `maps/<map>.map` | generated, opt-in | source, off by default (not needed by clients) |
| `maps/<map>.bsp` | attached | compile output; warning (not error) when missing so layout can be packed/tested text-only |
| `botroutes/<map>.wnt` | generated, when waypoints exist | JKA bot-route text sidecar (`index flags weight (x y z) { neighbors } disttonext`, dense 0..N-1, `-999` force-jump suffixes, 512KB game read cap); inert in MB2, live in base JKA |
| extras (`scripts/*.ibi`, `gfx/...`) | attached | user files; rejected if path escapes (`..`) or duplicates (case-insensitive) |

## IO (PackPanel)
- Attach: web `<input type=file>` (name used as in-pack path; subfolder rename lands with the texture browser phase).
- Save: Tauri `save` dialog + `writeFile` bytes; web fallback downloads the `.pk3`.
- Sizes shown per file + total; errors block `Save`, warnings don't.

## Tests (to add with vitest)
1. Sample project packs with zero errors once placeholder class renamed + `.bsp` attached.
2. Duplicate/escaping extras rejected.
3. `listZip(packZip(entries))` round-trips all paths.
