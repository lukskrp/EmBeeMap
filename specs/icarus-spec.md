# ICARUS-lite Spec (EmBeeMap v0.5)

## Why lite
Real `.ibi` binaries are compiled by Raven's `IBIze.exe` from BehavEd script flows.
EmBeeMap does not reimplement that compiler. Instead it owns the parts BehavEd never validates:
the **script inventory** and the **entity↔script wiring**.

## Model (src/types/icarus.ts, src/lib/icarus.ts)
- `IcarusScript { name, description, actions[] }`, `IcarusAction { command, target, value }`.
- `name` is the exact `usescript` value (may contain subfolders, e.g. `tutorial/FirstScript`).
- Command presets from the JKHub ICARUS tutorial + BehavEd `SET_*` excerpt
  (`affect/set/wait/use/kill/sound/print/centerprint/teleport/flush`); free text always allowed.
- Seeded sample: `UniSSUnus` (the tutorial's unusable+scale spawnscript) so new projects validate clean.

## Outputs (packed automatically, src/lib/pack.ts)
- `scripts/<name>.eib` — machine blueprint JSON (round-trippable, future BehavEd importer input).
- `scripts/<name>.txt` — human BehavEd recreation guide (action checklist + wiring snippet).
- Compiled `.ibi` files are attached by the mapper as Pack extras with proper paths (`scripts/<name>.ibi`).

## Validation — E14 (warn)
Every `usescript`/`spawnscript`/`deathscript` value must resolve to a defined blueprint
(subfolder references resolve by base name). Unresolved refs warn (the mapper may be
packing a hand-compiled `.ibi`), never error. The Inspector offers defined names as a datalist.

## Non-goals v1
No `.ibi` compilation, no BehavEd file-format import (blueprints are the forward path),
no in-viewport script debugging.
