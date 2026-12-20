# Agentic import spec (v1 — headless BSP/.map → project loop)

Orchestrator-approved spec amendment, 2026-12-20. This spec comes BEFORE the
Phase C implementation (`spec change first`). Additive to the existing MCP/CLI
surface: `mcp/src/cli.ts`, `mcp/src/tools.ts`, `mcp/src/ops/*`, `mcp/README.md`,
`skills/embeemap/SKILL.md`. No rewrites of existing command structure, no
frontend/Rust changes, no CI wiring (parked), no binary committed.

## 1. Purpose & boundary

The editor's Import .bsp UI (`src/App.tsx doImportBsp`, palette `bsp:import`)
stays Tauri/native-dialog-side. This spec adds the **agentic equivalent**: a
headless CLI command + MCP tool that runs the same logical chain and produces an
`.embeemap.json` project a machine can edit with the existing ops. The intended
agent loop:

`bsp-scan` → `bsp-import` / `run --source-bsp` → `validate` → edit ops →
`export-map` / `export-siege` → `--verify-compile` → `pack-project`.

## 2. Chain (headless equivalent of doImportBsp)

1. `--bsp` only: hash-verified locked q3map2 `-convert -format map -game ja`
   (output `<stem>_converted.map` next to the input; harness copies inputs
   first). `--map` skips this leg.
2. `parseMap` (warnings captured).
3. `--bsp` only: `parseBsp(bytes, {includeSurfaces:true})` →
   `applyUvRestore(doc, surfaces, texSizeMap)` with the pure sync resolver;
   UV failures are notes, never import blockers (mirrors
   `App.tsx` try/catch). `--map` records `uvRestore.skipped:
   "no-bsp-surfaces"` — no fake zero report, no W110.
4. `normalizeDecodedOrigins` (notes captured).
5. `canonicalizeImportedDoc` (notes captured).
6. Project assembly: `createEmptySiege`, `createDefaultTeamConfig`,
   `tutorialScaleScript`, `kashyyykPresets`/`embeemapPresets`,
   `serializeProject`. `savedAt` is stamped (goldens normalize it).
7. `validateProject` → full `validation` report in the envelope via
   `reportFromIssues` (preserves `confirm` severity).
8. Optional `--verify-compile`: `serializeMapForCompiler` → locked 3-stage
   chain → parse → census compare.

All pure libs in the chain are SAFE under the `mcp/__tests__/cli.test.ts`
import-boundary grep (Phase A audit: 17 libs, no blocked transitive imports).
`assets.ts` (Vite PNG imports) and `tga.ts` remain BLOCKED; `imageSize.ts`
sniffs TGA headers without the decoder. New op/helper files may import only
`node:*`, pure `src/lib/*` and `src/types/*`. Boundary regexes may be
strengthened (superset only), never weakened.

## 3. Locked q3map2

- SHA256 pin `C38475D0E691DCF6E2CA2C69145E6C3DFFF953192BB99145E0B578271D77C88B`;
  hash-gate (`createHash`) before the first spawn; mismatch/missing ⇒
  `CodedError("IO", …)` exit 2, no spawn. Binary NEVER committed; no absolute
  repo paths in committed files.
- Path resolution (runtime only): `--q3map2 <path>` flag > `EMBEE_Q3MAP2` env >
  `<cwd>/src-tauri/target/debug/q3map2.exe` > PATH. Fail closed with expected
  path + hash prefix in the error.
- Convert argv (matches `src-tauri/src/main.rs convert_bsp`):
  `[exe, "-convert", "-format", "map", "-game", "ja", <bspPath>]` via
  `spawnSync`, capture `logTail`; nonzero/missing output ⇒ IO exit 2.
- `--verify-compile` uses the **lab 3-stage locked chain** (NOT Rust's 2-stage
  UI profile): `cwd = baseDir`, `TZ=UTC`, `-threads 1`, `-game ja`,
  `-fs_basepath <baseDir>`, `-fs_game EmBeeMap`; stages
  `-bsp -meta maps/<name>.map`, `-vis maps/<name>.bsp`,
  `-light -fast maps/<name>.bsp`. Abort on first failure; per-stage
  argv/exit/warnings in the envelope. Staging: copy **verbatim** `.shader`
  bytes + texture bytes for textures the doc references from the resolver index
  into `baseDir/EmBeeMap/{shaders,textures}` (lossy ShaderDef re-serialization
  is forbidden). Missing assets surface as compile warnings, not a hard
  pre-check. Artifacts live in an ephemeral scratch dir (or
  `--verify-workdir`); no BSP bytes/hashes in goldens (ctime/lightmap
  nondeterminism). Census compare only: patch face-type 2 survived, bounds
  within 0.5u of the source BSP when supplied, no `textures/textures/…` shaders (prefix-strip proof via
  `bsp-scan`).
  For `.map` input the document's plane points include hidden exterior faces:
  check containment with 0.5u tolerance, reporting raw `maxDelta` separately.
  The mixed regression checks the 16u shell and exact drawvert bounds against
  its original BSP snapshot.

## 4. Pure UV resolver (`--assets` / `--pk3`)

Synchronous, deterministic (sorted walk), built from `assetIndex.ts`
(`normalizeTexKey`), `imageSize.ts` (`sniffImageSize`), `shader.ts`
(`parseShaderFile`), `zipList.ts` (`listZipCentralDirectory`,
`extractZipEntry`) — a line-for-line port of `assets.ts resolveTextureSize`
semantics: precedence generated ice `{128,128}` → shader `stages[0].map` →
`editorImage` → direct `canon` / `textures/<canon>` forms; >1 distinct size
within the winning candidate ⇒ `null` (ambiguity, no fallthrough); sniff-null
refs skipped. `--pk3` archives indexed via their central directory; `--assets`
dirs walked recursively (loose images + `.pk3` + `shaders/*.shader` and
`scripts/*.shader`). Verbatim shader-file bytes retained for staging (§3).
Fidelity delta to document: builtin starter/kenney textures are NOT reachable
by the pure resolver; the `assetIndex` singleton stays empty for validation
(consistent with existing headless `validate`). No async wrapper: the sync
`applyUvRestore` core keeps `callTool`/`server.ts` synchronous (no ripple).

## 5. Command / tool contracts

- CLI: `bsp-import (--bsp F.bsp | --map F.map) [--assets DIR ...] [--pk3
  F.pk3 ...] [--q3map2 PATH] [--verify-compile] [--verify-workdir DIR]
  (--out F | --in-place | --stdout)`; `--json` envelope
  `{ok, data, error, code, validation}`; exit `0` ok (warnings allowed), `1`
  validation errors/refusals, `2` usage/IO. `--in-place` writes the derived
  `<mapName>.embeemap.json` next to the source (mapName sanitized as UI).
- MCP tool: `bsp_import` (snake_case), with `bsp`/`map` xor, `out`/`inPlace`
  xor (`writeTarget`), `assets`/`pk3` arrays (string or comma-string),
  `verifyCompile`. `TOOLS` count 63→64. `completion` command names auto-derive
  from `HELP`; flag literals get cosmetic additions.
- Envelope `data`: `{kind:"bsp-import", source, converted, census,
  parseWarnings, doc, uvRestore, originNotes, canonicalNotes, assets,
  validationCounts, out, compile}` — stage notes/report shapes pinned by
  `uvRestore.ts`, `importNormalize.ts`, `mapCanonical.ts`; `compile` carries
  per-stage argv/exit/warnings, bspPath, and `compare` census diffs.
- **No-baseline gate deviation** (ratified): standalone import has no input
  project to delta against, so it ALWAYS writes and reports errors via
  `validation` with `ok:false` / exit 1 (precedents `validateOp`,
  `export-map`). `--verify-compile` failure is the exception: refusal, no
  write (compile/compare errors → exit 1 `VALIDATION`; binary/hash/spawn IO →
  exit 2). Domain outcomes return Envelopes, never escaped `VALIDATION`
  CodedErrors (top-level catch maps escapes to exit 2).
- **Recipes**: `run (--source-bsp F.bsp | --source-map F.map) --recipe R.json
  [--assets …] [--pk3 …] [--verify-compile] [--dry-run] --out F`. Seed xor
  (exactly one of `--project` / `--source-bsp` / `--source-map`); source mode
  requires `--out`, forbids `--in-place`/`--stdout`/`--dry-run` with
  `--verify-compile`. `before` = imported doc's validation errors (single
  validate-delta gate tolerates pre-existing import errors). `bsp-import` is
  NOT a recipe step (`RECIPE_OPS` unchanged); `--verify-compile` is run-level
  only. `run_recipe` tool gains `sourceBsp`/`sourceMap`/`assets`/`pk3`/
  `verifyCompile` properties, `required: []` + code-level xor.

## 6. Headless regression (`mcp/__tests__/importLoop.test.ts`)

- Fixtures committed ONCE under `mcp/testdata/import/`: four self-authored
  r1-probe stems (`.bsp` stage snapshot + `.dec.map` + `.src.map`, ~86 KB
  total) + shared `staging/` shader/TGA + `PROVENANCE.md` (generation
  commands, locked-binary SHA, per-file SHA256, rights statement: no
  third-party content). Reference existing `uv-synth` golden in place. Do NOT
  commit swgeek/grievous/mymap (rights/size; R4 stands — mymap is a known-red
  lab witness). Env-gated `EMBEE_REAL_CORPUS_DIR` block for local real-map
  code tallies only.
- Harness: unique tmp `cli.js` bundle (avoids `cli.test.ts` worker collision),
  copy-first fixtures, tmpdirs with `finally` cleanup, no retries. Normalize
  `savedAt` + entity ids + absolute tmp paths before golden comparison; never
  golden raw q3map2 logs or BSP bytes. Goldens generated deliberately then
  reviewed (never blind `-u`).
- Coverage: `--map` leg per stem (census/origin notes/patch verts at authored
  coords, no `system/origin` in compiler.map), re-serialize chain
  (`validate`, `export-map`, prefix-strip proof), fixed point, `run
  --source-bsp` composability, `--bsp` leg (hash-gated) with UV golden
  (`uv-synth`: rot-30 scales/offsets mod IMG), no-resolver negative (W110),
  usage/IO negatives (exit 2), `--verify-compile` double opt-in
  (`EMBEE_VERIFY_COMPILE=1` + hash-gated binary).
- Boundary regexes strengthened additively; existing contracts
  (`cli.test.ts` spawn, goldens, tool count, `RECIPE_OPS` exclusions) stay
  green. No lab `check.mjs`/`compare.mjs` at runtime (F2 burst isolation).

## 7. Out of scope / decisions settled

| # | Decision |
|---|---|
| 1 | Both `--bsp` (hash-verified convert) and `--map` (pre-converted input). |
| 2 | Both standalone `bsp-import --out` AND `run --source-bsp` recipe composability. |
| 3 | `--verify-compile` is an optional op flag (also run-level in recipes). |
| 4 | Pure `--assets`/`--pk3` resolver; sync `applyUvRestore` core. |
| 5 | CI remains parked (NOT done); the colleague pilot remains pending. |

Discipline: spec amendment first; additive only; never commit binaries or
`.bsp` outputs (intentionally committed tiny test fixtures excepted with
provenance); work on `main`; full app gate set after implementation; commit
local + report, push only on explicit confirmation.
