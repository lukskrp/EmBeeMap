# Real-Asset Validation (zzzzz_MOO_Clone_Wars_v1-1.pk3, 1163 entries)

One-off stress run (scripts/stress-real.cjs, since removed along with `tmp-real/` extracts —
nothing third-party is vendored into this repo). Results stand as regression rationale:

## Parser results
- **129 shaders / 245 stages, 0 crashes** across all 16 `shaders/cw_*.shader` + `grievous.shader`
  (player-model shaders: skins, `surfaceparm trans`, multi-stage blends — all parsed).
- **4/4 `.mbtc` files parse with zero errors**: correct `name`, 6 classes each, bitmask
  `TimePeriod` (10, 8), `EUAllowed`, quoted `Subclass1 "log_clone3"`, hyphenated class names
  (`log_R6-H5` — matches our unusual-character regex, no false warning).

## Format findings applied to EmBeeMap
1. **Generic sides confirmed in the wild**: `team1 Republic / team2 CIS`, `team1 Clones / team2 Droids`.
   Backend labels are scenario text, never hardcoded Rebels/Imperials.
2. **`RequiredObjectives 2` + `final 0` then `final 1`** (grievous) — exactly the pattern our
   RequiredObjectives/final coherence warning was built for.
3. **Multiline `objdesc` inside quotes** — tolerated by our readers (quote scanning spans lines);
   exporter keeps single-line output (canonical form).
4. **Empty-string values** (`message_team1 ""`, `objgfx ""`, `mapgraphic ""`) — exporter writes
   defined-but-empty strings verbatim; skips only undefined ones.
5. **Unknown keys** (`ClassesAllowed 8`) — ignored on parse (forward-compat), documented as
   dropped on re-export (no silent data model for them yet).
6. **Arena uses `type "MB"` + `fraglimit 10`** — `arenaText` now takes type (default `"MB"`) and
   optional fraglimit; Pack panel exposes both. Previous hardcoded `type "siege"` did not match reality.
7. **No `textures/` in this pack** — map packs reuse base textures; all images here are
   `models/` + `gfx/` (+ `levelshots/`). Index now covers `textures/`, `gfx/`, `models/` so
   `objgfx`/`mapgraphic`/`editorImage` references resolve; `levelshots/` deliberately excluded
   (menu art, never referenced by maps).

## E2E check still open
Needs the *base* game assets (real `textures/` tree) for a full brush-texture scan — rerun
`scan asset dir` against a GameData install when available and confirm E13 goes quiet.
