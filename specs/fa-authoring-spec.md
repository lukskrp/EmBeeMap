# EmBeeMap FA and Game-Data Authoring Specification

Status: Phase 0 design contract. Implementation has not started.
Baseline: EmBeeMap `main` at `1d56726`.
Related plan: `C:\Users\jackert\.opencode\plan\embeemap-fa-game-data-authoring.md`.

## 1. Purpose and scope

EmBeeMap will edit the Movie Battles II / Jedi Academy text game assets that a
map depends on, without leaving its Tauri + React + TypeScript stack and
without changing its Apache-2.0 license.

Target capability:

- Open loose text files or entries inside `.pk3` archives.
- Parse and edit `.mbch`, `.mbtc`, `.siege`, `.team`, `.scl`, `.npc`, `.sab`,
  `.veh`, `.vwp`, `.jkb`, `.shader`, `.dat`, `.wpn`, `.itm`, `.efx`, `.ent`,
  `.cfg` and `.txt` through a shared, byte-exact FA document model.
- Fill a typed form from JSON templates and synchronize it with a raw text tab.
- Validate values, required fields, engine byte limits, point-buy budgets,
  resource regeneration and class-special bindings.
- Follow references across map → siege → team → class and report “Used by maps”.
- Persist authored game files inside the EmBeeMap project file and pack them
  into a new `.pk3` without silently overwriting generated or authored files.
- Expose the same operations through the desktop UI, CLI and MCP server.

Approved sequencing decisions (2026-12-24):

1. All supported formats are implemented before UI workspace work.
2. MD3 first-frame, class-icon and shader-stage previews are in scope.
3. `.embeemap.json` is authoritative for authored game files; loose files on
   disk are import/export only.
4. CLI and MCP names follow existing EmBeeMap conventions (kebab-case CLI,
   snake_case MCP).

## 2. Clean-room and licensing rules

- EmBeeMap remains Apache-2.0.
- No GPL-3.0 code, templates or enum files from JediEdit may be copied into
  EmBeeMap, translated, or mechanically ported.
- Behavior is derived from the Movie Battles III source under
  `F:\MB2_Development\Moviebattles-III-main`, EmBeeMap’s existing specs, and
  direct file-format experiments.
- Any material derived from `mbii-foundry` (Apache-2.0) must preserve its
  attribution in `NOTICE` and file-level provenance.
- Compatibility is defined by file bytes, parser behavior and user-visible
  capabilities, not source similarity.
- Every template and enum file records its `source` string.

## 3. Test locations and fixture corpus

Local optional sources (read-only):

- Game install root:
  `D:\Programfiles\StarWarsJediKnight-JediAcademy\GameData`
  - `base\`: stock JA paks (`assets0.pk3`–`assets3.pk3`).
  - `MBII\`: MB2 paks (`mb2_*.pk3`, `FAMBModels*.pk3`, map packs, etc.).
- Small real fixture PK3:
  `F:\MB2_Development\Example_PK3\zzzzz_MOO_Clone_Wars_v1-1.pk3`
  - SHA-256:
    `597F9AF42AAFE3A562CB1AC332C66FC383E9D2DCACF0EB5B6739DD91FC079BD1`
  - Contains 38 `.mbch`, 4 `.mbtc`, 2 `.siege`, 2 `.npc`, 2 `.sab`, 1 `.jkb`,
    shaders and PK3 assets.

Checked-in fixtures:

- Directory: `mcp/testdata/gamedata/fixtures/`
- Manifest: `mcp/testdata/gamedata/MANIFEST.json`
- 26 synthetic, redistributable fixtures, total 3,631 bytes, covering every
  text format in scope plus non-canonical edge cases (including an unclosed
  quoted key at EOF, observed in stock JA `.scl` files).
- Each manifest entry records `path`, `format`, `encoding`, `bom`, `bytes`,
  `sha256` and expected behavior.
- Expected `diagnostics` in the manifest are syntax/template/limit diagnostics.
  Missing cross-file references are added only when an asset index is supplied.

Optional corpus tests are opt-in through environment variables, for example
`EMBEE_FA_CORPUS=...pk3` and `EMBEE_FA_GAME_ROOT=...`. Default test runs use
only the committed synthetic fixtures. Tests must never write into the game
install or the Example_PK3 archive.

The real Example_PK3 is used for manual/opt-in parity checks: every recognized
text entry must parse and serialize byte-identically before editing.

## 4. Token and document model

### 4.1 Token kinds

- `KeyValue` — key, optional value, quoting on both key and value, separator
  whitespace, trailing whitespace, trailing comment, line ending.
- `Block` — optional header key/header value, quoting, brace placement and
  whitespace, ordered children, closing brace and line ending.
- `Comment` — full-line comment text including leading whitespace.
- `Blank` — empty or whitespace-only line.
- `Unknown` — any raw token the grammar does not assign meaning to.

Every token exposes its exact `raw` text. Concatenating `raw` for all tokens
in a document reproduces the original text exactly.

### 4.2 Grammar rules

- Keys and values are case-insensitive for template matching but preserve the
  authored casing in the document.
- Values are either quoted with `"` or a bare token terminated by whitespace,
  comment start or brace.
- Quoted values have no escape sequences, matching the game parser.
- A missing closing quote consumes the remainder of the file as the value and
  reports `FA002`; the bytes are preserved.
- A quoted value may span lines (commonly `description`).
- `//` starts a comment at the start of a token/after whitespace; inside a
  bare token it is part of the value unless the parser rules say otherwise.
- `{` and `}` open and close blocks; unbalanced braces report `FA001`.
- Unknown keys, unknown blocks, stray text and comments are preserved and are
  never dropped on load or save.

### 4.3 Edit semantics

- `setValue` changes only the targeted token’s value and quoting metadata.
- `addBlock` clones the formatting style of the nearest sibling or uses
  explicit defaults.
- `removeBlock` removes only the targeted block and its own whitespace.
- No operation runs on focus, selection or tab switch; a clean document never
  changes.
- Edits are journaled through EmBeeMap’s existing undo/redo state and never
  mutate the original game file on disk.

## 5. Encoding and byte accounting

- Detect BOM: UTF-8, UTF-16LE, UTF-16BE.
- Without a BOM, decode UTF-8 when valid, otherwise Windows-1252.
- Preserve original BOM and line endings.
- Byte counts for engine limits use the encoded byte length of the serialized
  document, not JavaScript string length.
- Saving to `.embeemap.json` stores text plus encoding/BOM metadata; saving back
  to a file or PK3 re-encodes with that metadata.

## 6. Project persistence

`ProjectFile` keeps all existing fields and gains an optional map:

```ts
interface AuthoredGameFile {
  path: string;                 // normalized, forward slashes, game-relative
  format: string;               // e.g. "mbch", "mbtc", "siege"
  encoding: "utf-8" | "utf-16le" | "utf-16be" | "windows-1252";
  bom: boolean;
  text: string;
  origin: "authored" | "imported";
  source?: string;              // descriptive only; never used to load at runtime
  originalSha256?: string;
  originalText?: string;       // baseline before edits (diff/revert); optional
}

interface ProjectFile {
  // existing fields unchanged
  gameFiles?: Record<string, AuthoredGameFile>;
}
```

Rules:

- The project file version stays `1`; the new field is optional and old
  projects load unchanged.
- Keys are virtual game paths such as
  `ext_data/mb2/character/MyClass.mbch` or
  `ext_data/mb2/teamconfig/MyTeam.mbtc`.
- Reject paths with drive prefixes, leading slashes, `..`, backslashes after
  normalization, empty segments or case-insensitive collisions.
- `gameFiles` is the single source of authored bytes. Loose files are imported
  into it or exported from it; the project never depends on an external path.

## 7. Templates and enums

### 7.1 Template schema

Each format is described by a JSON template with:

- `format`, `source`, `games`, `extensions`
- `entryType`: `file` or `block`
- `header`: `{ "topLevel": true }` or `{ "block": "ClassInfo" }`
- `entryNameField`
- `fields`: scalar and compound field definitions
- `sections`/tabs, `grid.columns`, `computed`, `dynamicFields`

Supported field types:

| Type | Meaning |
|---|---|
| `string`, `int`, `float`, `bool` | Scalar values with optional `min`, `max`, `regex` |
| `vector3` | Three finite numbers, written quoted |
| `enum` | One token from an enum list |
| `enumFlags` | Pipe-separated tokens from an enum list |
| `enumLevels` | Pipe-separated `TOKEN,level` values with `minLevel`, `maxLevel` and standalone values |
| `bitmask` | Integer bitmask with bit labels |
| `multilineString` | Quoted multiline text |
| `modelRef`, `skinRef`, `shaderRef`, `soundRef`, `effectRef`, `fileRef` | Text with asset autocomplete of the matching `refKind` |
| `block` | One named block |
| `blockList` | Repeated blocks by prefix (`WeaponInfo0`, `ForceInfo0`, ...) |
| `classList` | Classes plus linked `SubclassesForClassN` blocks |
| `rawBlockList` | Verbatim block content, e.g. bot chat groups |
| `anonymousBlocks` | Numbered anonymous blocks, e.g. shader stages |

Field metadata: `required`, `quoted`, `default`, `min`, `max`, `regex`,
`multi`, `repeated`, `perOccurrence`, `maxLevel`, `minLevel`,
`standaloneValues`, `enumRef`, `refKind`, `repeat`, `visibleWhen`,
`variantGroup`, `hideInForm`, `subclassesField`, `blockNamesFrom`, `marker`.

### 7.2 Enum sets

MB2 enum sets: attributes, classes, class flags, class specials, force powers,
holdables, powerups, resources, time periods, weapon flags, weapons,
weaponsOpenJK.

JA enum sets needed for `.team`/`.scl` and siege forms.

Each enum entry records `source`; unknown tokens are accepted in raw mode and
reported with a nearest-match diagnostic.

## 8. Format coverage

All formats below are in scope before UI work (user decision 1).

### 8.1 Priority 1 — MB2 Full Authentic

- `.mbch` — class definition:
  - `ClassInfo`: `name`, `MBClass`, `model` / `skin` / `uishader`, health,
    armor, speed, attributes, weapons, holdables, powerups, forcepowers,
    classflags, saber fields, resource fields, special fields, custom-build
    fields, `description`.
  - `WeaponInfoN`: `WeaponToReplace`, `WeaponBasedOff`, `NewWorldModel`,
    `NewViewModel`, `Icon` and remaining override fields.
  - `ForceInfoN`: `ForceToReplace`, `Icon` and override fields.
  - `special1`–`special4`, `meleeSpecial1`–`meleeSpecial4`,
    `special1HUD`–`special4HUD`.
  - Custom build: `isCustomBuild`, `mbPoints`, `hasCustomSpec`,
    `isOnlyOneSpec`, `defaultSpec`, `customSpecName_i`, `customSpecIcon_i`,
    `customSpecDesc_i`, `c_att_skill_N`, `c_att_names_N`, `c_att_ranks_N`.
- `.mbtc` — team:
  - `name`, `TimePeriod`, `EUAllowed`, `FriendlyShader`
  - `Classes` with `class1`..`class6`
  - `SubclassesForClassN` with `Subclass1`..`Subclass41`
  - legacy `ClassesAllowed` preserved even though the current team parser does
    not read it
- `.siege` — map metadata, `Teams`, team blocks, `UseTeam`, objectives,
  `MBModeOverride`, `MBModesAllowed`, messages, sounds and icons.
- `.npc`, `.sab`, `.veh`, `.vwp` — block-entry formats.

### 8.2 Priority 2 — JA Siege compatibility

- `.team` — `name`, `FriendlyShader`, `Classes` (`class1`..`class16`)
- `.scl` — `ClassInfo`, weapons, force powers, stats, class flags, description

### 8.3 Priority 3 — general text

- `.shader` (including anonymous stage blocks), `.jkb`, `.dat` (text only),
  `.wpn`, `.itm`, `.efx`, `.ent`, `.cfg`, `.txt`
- Unsupported text such as `.menu` is preserved raw and never rewritten.
- Binary `.dat` is never edited as text.

Engine caps used by templates/validation (source references in parentheses):

- `MAX_SIEGE_CLASSES_PER_TEAM = 6` and `MAX_SIEGE_SUBCLASSES = 42`
  (`Moviebattles-III-main/source/game/bg_saga.h`)
- `MAX_TEAM_FILE_LEN = 4096`
  (`Moviebattles-III-main/source/game/bg_saga.c`)
- `MAX_SIEGE_OBJ_INFO_SIZE = 16384`, `MAX_SIEGE_TEAM_INFO_SIZE = 16384`
  (`bg_saga.h`)

## 9. Validation codes

Diagnostics have the shape:

```ts
interface GameDataDiagnostic {
  code: string;
  severity: "error" | "warning" | "info";
  file: string;
  block?: string;
  blockIndex?: number;
  key?: string;
  valueIndex?: number;
  message: string;
  fix?: { label: string; kind: string; payload?: unknown };
}
```

### 9.1 Syntax codes

| Code | Severity | Meaning |
|---|---|---|
| `FA001` | error | Unbalanced `{` / `}` or missing closing brace |
| `FA002` | warning | Unterminated quoted value (rest of file consumed, bytes preserved) |
| `FA003` | warning | Unrecognized stray text or token (preserved) |
| `FA004` | error | Known key with no value at the end of a block |

### 9.2 Field/type codes

| Code | Severity | Meaning |
|---|---|---|
| `FD001` | error | Invalid integer |
| `FD002` | error | Invalid finite float |
| `FD003` | error | Invalid boolean |
| `FD004` | error | Enum token not allowed |
| `FD005` | error | Enum flag/level invalid, or level outside `minLevel`/`maxLevel` |
| `FD006` | error | Invalid bitmask integer or unknown bit |
| `FD007` | error | Invalid `vector3` |
| `FD008` | warning | Unknown key with optional nearest-match suggestion |
| `FD009` | warning | Duplicate key inside one block |
| `FD010` | warning | Duplicate block instance with the same block name |
| `FD011` | error | Required value is blank or missing |
| `FD012` | error | Value contains a double quote |

### 9.3 File and block limit codes

| Code | Severity | Meaning |
|---|---|---|
| `FL001` | error | Whole-file byte limit exceeded (`.mbch` 16,384; `.mbtc` 4,096; `.scl` 4,096; JA `.team` 2,048; `.siege` 16,384) |
| `FL002` | error | Block byte limit exceeded (`ClassInfo` 8,192; `WeaponInfoN` 4,096; `ForceInfoN` 2,048) |
| `FL003` | error | Single value byte limit exceeded (2,048) |
| `FL004` | warning | Within 256 bytes of a file/block limit |

### 9.4 Gameplay/class codes

| Code | Severity | Meaning |
|---|---|---|
| `FG001` | error | Custom build has `c_att_skill_N` without matching `c_att_names_N` or `c_att_ranks_N` |
| `FG002` | warning | Granted ability has no class-special binding |
| `FG003` | error | Point-buy spending exceeds `mbPoints` |
| `FG004` | warning | Unknown resource type (treated as `RESOURCE_NONE`) |
| `FG005` | warning/error | Referenced class/asset not found in loaded sources (error when required at pack time) |
| `FG006` | warning | Referenced asset is shadowed/overridden by another source |
| `FG007` | error | Authored/imported game-file path collides with a generated pack path |
| `FG008` | error | Referenced custom `.mbch` is missing from both pack and game install |
| `FG009` | warning | Authored `.mbtc` overrides the generated team config for the same `UseTeam` |
| `FG010` | warning | Description differs from the generated description |

Codes are stable API. Adding a code requires updating this table and tests.

### 9.5 Required values and hard limits

- `.mbch`: `name`; each `WeaponInfo` requires `WeaponToReplace`,
  `WeaponBasedOff`, `NewWorldModel`, `NewViewModel`, `Icon`; each
  `ForceInfo` requires `ForceToReplace`, `Icon`; custom build requires
  `c_att_names_N` and `c_att_ranks_N` for every `c_att_skill_N`.
- `.mbtc` / `.team`: `name`, `class1` and every present class/subclass slot.
- `.scl`: `name`, `weapons`, `uishader`.
- `.mbch` < 16,384 bytes; `ClassInfo` < 8,192; `WeaponInfoN` < 4,096;
  `ForceInfoN` < 2,048; individual value < 2,048.
- `.mbtc` < 4,096; `.scl` < 4,096; JA `.team` < 2,048; `.siege` < 16,384.

## 10. Calculations

- **Point-buy budget:** when `isCustomBuild > 0`, budget is `mbPoints`;
  spend is the sum of `c_att_ranks_N` costs over present `c_att_skill_N` slots,
  honoring `hasCustomSpec` archetype count and the default 15 slots per
  archetype / 3 archetypes, with tunable settings. Report points total, spent,
  remaining, slots used and over-budget.
- **Heuristic power estimate:** weighted sum of capped stat fields, loadout
  token counts, Force/attribute levels and multipliers. It is explicitly
  labeled an estimate and its weights are configurable; defaults are versioned
  and documented.
- **Resource regeneration:** compute points-per-second for resting/walking,
  firing while resting, firing while running, low power, meditating and out
  of combat from the class’s resource, attributes and `forceregen` /
  `resourceRegen*` fields, following `WP_ForcePowersUpdate` in the game
  source.
- **Class special bindings:** granted attributes with a required special are
  satisfied by `special1`–`special4`, `meleeSpecial1`–`meleeSpecial4`, or the
  default specials of the selected `MBClass`.
- **Description generation:** deterministic human-readable summary from class
  fields; existing lore text is preserved when regenerating.

## 11. Links, duplicates and PK3 resolution

- `.siege Teams.team1/team2` → named team blocks → `UseTeam` → `.mbtc`/`.team`.
- `.mbtc` / `.team` `Classes` → `.mbch` / `.scl`.
- `SubclassesForClassN` → `.mbch`.
- `.mbch` references → models, skins, shaders, sounds, effects, weapons,
  icons through `AssetIndex`.

PK3 priority follows OpenJK `files.cpp`:

- `dl_` archives sort after normal archives and win.
- `FS_PathCmp` compares case-insensitively and treats `\` and `:` as `/`.
- `FS_AddGameDirectory` sorts ascending and pushes each pack to the head of
  the search path, so the last-sorted pack is searched first.
- Loose files versus packs follow the configured `fs_dirbeforepak` behavior.
- Duplicate report includes exact copies, shadowed files, winning source and
  load-order tie-breaks. Ties use the recorded loose-file load order.

## 12. Save, import, export and packing

- Import loose file → detect encoding → store under normalized virtual path in
  `gameFiles`; original path is descriptive metadata only.
- Export loose file → write a copy; overwrite requires explicit confirmation.
- Write new PK3 → create a fresh archive with edited entries; never modify the
  source PK3 in place.
- Packing rules:
  - Generated `.mbtc` at `ext_data/mb2/teamconfig/<UseTeam>.mbtc` unless an
    authored document exists at that path; authored wins and the override is
    reported (`FG009`).
  - Authored `.mbch` at `ext_data/mb2/character/<name>.mbch` is included
    exactly once.
  - Any authored/imported path that collides with another generated path is an
    error (`FG007`), never a silent overwrite.
  - Missing required custom class (`FG008`) blocks packing unless explicitly
    waived or present in the configured game install.
- Atomic writes: write a temporary file in the destination directory, then
  move/replace only after success.

## 13. Rust/Tauri command boundary

Rust/Tauri owns only native operations (new module or extension of
`src-tauri/src/main.rs`):

- Scan a profile root / selected PK3s for recognized text and asset entries.
- Read one loose file or one archive entry with path containment and bounded
  size; return bytes/base64 or decoded text plus encoding metadata.
- Read a directory (top-level recognized files).
- Hash files/archives for change detection.
- Write a loose file atomically.
- Existing `compile_map`, `convert_bsp`, `scan_asset_root`, `read_asset_file`
  stay unchanged unless extended for recognized text types.

All parsing, validation, template resolution, linking and serialization live
in TypeScript so the app, CLI and MCP share one implementation.

## 14. CLI and MCP surface

Proposed CLI commands (kebab-case; MCP names use snake_case):

```text
game-data-list --project F
game-data-read --project F --path V [--raw]
game-data-import --project F --path V --in F [--force]
game-data-set --project F --path V --field K --value V [--block B] [--delete]
game-data-remove --project F --path V
game-data-validate --project F [--path V]
game-data-diff --project F --path V
template-list
enum-list
```

MCP tools mirror these as `game_data_list`, `game_data_read`,
`game_data_import`, `game_data_set`, `game_data_remove`,
`game_data_validate`, `game_data_diff`, `template_list`, `enum_list`.
Existing `teamconfig-set`, `teamconfig-seed`, `teamconfig-class-add` and
`teamconfig-class-remove` remain and gain `.mbch` reference awareness.

Error semantics follow existing EmBeeMap CLI rules: exit 0 success (warnings
allowed), 1 validation/refusal, 2 usage/IO; `--json` prints the standard
envelope. Mutations are copies-first and no partial write occurs on failure.

## 15. UI flows (after all formats)

1. Open a game profile and load loose files/PK3/folder.
2. See entry rows grouped by format with diagnostics and duplicate badges.
3. Open a `.mbch` row, edit fields in tabs or raw text, add/remove WeaponInfo
   and ForceInfo blocks.
4. Open a `.mbtc` row, assign classes and subclasses, preview class icons, and
   click through to referenced `.mbch` files.
5. Inspect diagnostics and byte counters; jump to the offending field.
6. Import an existing PK3 character; save into project; pack a new PK3.
7. Previews: class icon grid, MD3 first-frame preview with surface-limit
   warnings, shader stage preview.

UI never runs before the format core, validation, persistence and CLI/MCP
parity are done.

## 16. Phase 0 acceptance

Phase 0 is complete when:

- [x] Specification written as `specs/fa-authoring-spec.md`.
- [x] Decisions recorded in the plan.
- [x] Synthetic fixture corpus created under `mcp/testdata/gamedata/fixtures/`.
- [x] `MANIFEST.json` records byte length, SHA-256, encoding, BOM and expected
      behavior for all 26 fixtures.
- [x] Local corpus and game-install paths recorded as optional read-only test
      sources.
- [x] No GPL code or third-party fixture content included.

## 17. Phase 1 delivery record

Implemented in `src/lib/fa/`:

- `token.ts` — token unions, raw-text getters and exact serialization.
  Key/value and block tokens record `keyHasClosingQuote`, so a stray
  unterminated quote line at EOF (present in stock JA `.scl` assets)
  round-trips without gaining a closing quote.
- `parser.ts` — tolerant recursive parser with `FA001`/`FA002`/`FA003`
  syntax diagnostics, anonymous blocks, multiline quoted values, comments,
  blank lines, mixed line endings and raw unknown tokens.
- `serializer.ts` / `token.ts` — exact token and document serialization.
- `document.ts` — case-insensitive block/key lookup, `setValue`, `addBlock`,
  `removeBlock`, `clone`, raw-token listing and independent document copies.
- `encoding.ts` — UTF-8, UTF-16LE/BE and Windows-1252 detection,
  decode/encode, BOM handling and encoded byte length.
- `limits.ts` — engine limit constants and strict `< limit` status helper.
- `index.ts` — public module exports.

Acceptance evidence:

- 26 new tests passed across `faParser.test.ts`, `faDocument.test.ts` and
  `faEncoding.test.ts`.
- Every committed fixture round-tripped byte-for-byte through decode →
  parse → serialize → encode, with BOM, CRLF, mixed endings, comments,
  unknown keys, unterminated blocks and unterminated quotes preserved.
- Optional real-package test passed against
  `Example_PK3\zzzzz_MOO_Clone_Wars_v1-1.pk3`.
- Additional local read-only scan of 10,052 recognized text entries
  (25,847,638 bytes) extracted from the MBII and `base` PK3s in
  `D:\Programfiles\StarWarsJediKnight-JediAcademy\GameData` reported
  **0 round-trip failures**. No file in the game install was modified.

## 18. Phase 2 delivery record

Implemented in `src/lib/gameData/`:

- `enums.ts` + `enums/*.json` — case-insensitive `EnumRegistry`,
  validation, label lookup and nearest-token suggestions. 13 enum files
  generated from the local Movie Battles III source: classes, attributes,
  force powers, weapons, holdables, powerups, class flags, class specials,
  resources, weapon flags, time periods, saber colours and saber styles.
  Every enum records its source. Attributes and specials are extracted from
  the game's string tables (`bgSiegeClassAttributes`,
  `gEntityActionSkillTable`); classes come from `classes_t`; weapons from
  `bg_weapons.h`; force powers from `q_shared.h`; class flags from
  `bg_saga.h`.
- `template.ts` — template schema validation and repeat expansion:
  - `FIELD_TYPES` includes all scalar, enum, asset-ref, block, block-list,
    class-list, raw-block-list and anonymous-block types.
  - Unknown template options, invalid regex patterns, missing sources,
    invalid extensions, unresolved enum refs, duplicate expanded field names,
    and repeat spans over 10,000 slots are reported.
  - Repeat expansion substitutes `{i}` through field names, labels,
    descriptions, defaults and nested block fields.
  - Malformed templates are skipped without preventing other formats from
    loading.
- `registry.ts` — `buildTemplateRegistry()` and the built-in
  `BUILTIN_TEMPLATE_REGISTRY`, mapping formats and extensions. 18 formats are
  registered, one per in-scope extension: `mbch`, `mbtc`, `siege`, `scl`,
  `team`, `npc`, `sab`, `veh`, `vwp`, `jkb`, `shader`, `wpn`, `itm`, `efx`,
  `ent`, `dat`, `cfg`, `txt`.
- `templates/mbch.json` — 191 top-level field definitions (184 at Phase 2
  plus seven Phase 5 additions) plus expanded numbered families
  (models/skins/colours/sabers 1–20, custom specs 1–3, `c_att_*` 0–44),
  `WeaponInfo` (87 fields), `ForceInfo` (16 fields),
  dynamic `WP_*Flags` / `AB_*Flags` fields, and sections. All 166 literal keys
  read by `BG_SiegeParseClassFile`, all literal `ParseWeaponOverrides` keys and
  all literal `ParseForceOverrides` keys are represented.
- `templates/mbtc.json` — team fields, `Classes` (`class1`..`class6`) and
  `SubclassesForClassN` (`Subclass1`..`Subclass41`), including legacy
  `ClassesAllowed` preservation.
- `templates/siege.json`, `scl.json`, `team.json`, `npc.json`, `sab.json`,
  `veh.json`, `vwp.json`, `jkb.json`, `shader.json`, `wpn.json`, `itm.json`,
  plus raw-preservation templates for `efx`, `ent`, `dat`, `cfg`, `txt`.
- `index.ts` — public exports.

Acceptance evidence:
- 8 new tests passed in `faTemplates.test.ts`: 18 built-in templates load with
  zero registry errors, every enum source is cited, MBCH/MBTC expanded field
  counts are verified, all 21 fixture extensions resolve to the expected
  template and preserve their top-level blocks, malformed templates are
  isolated, and repeat expansion/duplicate detection/enum-ref validation are
  covered.
- The MBCH template has no missing keys compared to direct extraction from
  `BG_SiegeParseClassFile`, `ParseWeaponOverrides` and `ParseForceOverrides`.
- No JediEdit JSON data or C# code was copied; enum values and field names
  come from the local MBII source.

Phase 5 note: `Moviebattles-III-main/source/game/bg_saga.h` defines
`SIEGE_CLASS_DESC_LEN 8192`, while real installed MB2 character files were
observed up to 15,584 bytes and existing EmBeeMap/community contracts use a
16,384-byte cap. Phase 5 must re-verify the `.mbch` limit against the
installed build before enforcing it; current `FA_LIMITS.MBCH_FILE` remains
16,384 per the approved contract.

## 19. Phase 3 delivery record

### Rust / Tauri (`src-tauri/src/gamefiles.rs`, registered in `main.rs`)

- `scan_game_profile(root)` — recursively scans a profile root without
  following symlinks; returns loose recognized text files, PK3 text entries,
  PK3 asset entries and loose asset paths.
- `scan_gametext_pk3(root, pk3)` — scans one selected PK3 under a root.
- `scan_gametext_folder(folder)` — top-level recognized text files in a folder.
- `read_gametext_file(root?, path, maxBytes?)` — canonicalizes and contains the
  path under root when supplied; rejects escapes; bounded to 4 MiB by default;
  returns base64 bytes, SHA-256 and byte count.
- `read_gametext_entry(root, pk3, entry, maxBytes?)` — contains the PK3 under
  root, normalizes the entry path, matches case-insensitively, bounds size and
  returns base64 bytes, SHA-256 and byte count.
- `write_gametext_file(path, dataBase64, overwrite?)` — refuses existing
  destinations unless `overwrite=true`; writes a temporary file in the target
  directory, syncs, and renames atomically.
- `hash_gametext_file(root?, path)` — streaming SHA-256 and byte count.

Recognized text extensions in Rust and TypeScript are identical (18):
`.mbch`, `.mbtc`, `.siege`, `.team`, `.scl`, `.npc`, `.sab`, `.veh`, `.vwp`,
`.jkb`, `.shader`, `.dat`, `.wpn`, `.itm`, `.efx`, `.ent`, `.cfg`, `.txt`.

Asset entries indexed by scans are limited to model/skin files under
`models/`, sound/music files under `sound/` or `music/`, and icon images under
`models/` or `gfx/`.

### TypeScript

- `src/lib/gameData/profile.ts` — `GameProfile`, `GameProfileScan`,
  `GameTextRead/Write/Hash`, normalized game-path validation, extension
  recognition, base64 conversion.
- `src/lib/gameData/native.ts` — Tauri wrappers for the six Rust commands.
- `src/lib/gameData/loader.ts` — open loose file, open one PK3 entry, open all
  text entries in a PK3, open top-level folder text files, refresh a file.
- `src/lib/gameData/gameFile.ts` — `GameFile` with original bytes/text,
  encoding/BOM, lazy `FaDocument`, `setValue`, `replaceText`, `revert`,
  `toBytes()` and `hasPendingEdits`.
- `src/lib/gameData/pk3Order.ts` — OpenJK `FS_PathCmp`, `paksort`, `dl_`
  priority and winner-first sorting.
- `src/lib/gameData/gameAssetIndex.ts` — asset classification and lookup for
  model, skin, shader, sound, effect, class, map, team and icon entries;
  document indexing for shader block names and class/team identities.
- `src/lib/gameData/duplicates.ts` — override/winner/shadow detection and
  exact-copy grouping, with configurable loose-before-paks precedence
  (default false, matching OpenJK `fs_dirbeforepak 0`).
- `src/lib/gameData/mapLink.ts` — map → team → class graph including aliases
  and subclass references.
- `src/lib/gameData/save.ts` — `mergeIntoNewPk3()` and save helpers that
  refuse silent overwrites and never write edits into a source PK3.

### Acceptance evidence

- Rust: 3/3 tests passed via
  `cargo test --manifest-path src-tauri/Cargo.toml gamefiles`:
  scan loose + PK3 text and assets, read/hash loose and PK3 entries, reject
  root escapes and oversized reads, refuse overwrite unless requested, write
  atomically and re-hash.
- TypeScript: 16 tests in `faProfile.test.ts` passed: path normalization,
  base64, BOM/CRLF round-trip and revert, Windows-1252 preservation, native
  read construction, asset classification, duplicate/override ranking,
  exact-copy grouping, new-PK3 merge, and map/team/class linkage.
- Locked q3map2 binary was not touched by Phase 3.

## 20. Phase 4 delivery record

### Implemented modules

- `src/lib/gameData/format.ts`
  - `templateForFile()` resolves an explicit file template or the registry by extension.
  - `listEntries()` projects file formats to one entry and block-entry formats
    (`.npc`, `.sab`, `.veh`, `.vwp`, `.shader`) to one entry per top-level
    named block.
  - `findFieldDescriptor()` resolves concrete fields and regex dynamic fields
    (`WP_*Flags`, `AB_*Flags`).
  - `getScalarValue` / `getScalarValues` read from the entry scope and fall back
    to top-level tokens for header-scoped files (needed for stock `.mbch`/
    `.scl` top-level `description`).
  - `setScalarValue` / `setScalarValues` / `setScalarValueInTokens` update
    existing tokens without rewriting unrelated bytes, create missing fields in
    the entry scope with the template’s quoting, and synchronize repeated
    fields by removing excess occurrences.
  - `getFieldBlocks()` resolves `block`, `blockList`, `classList`,
    `rawBlockList`, `anonymousBlocks` and `blockNamesFrom` (siege team blocks).
  - `getBlockScalarValues` / `setBlockScalarValue` edit raw child block fields
    (e.g. `WeaponInfo0.NewWorldModel`).
  - `formatCoverage()` returns the 18-row coverage matrix.

### Format coverage matrix

| Format | Entry type | Typed fields | Mode |
|---|---|---:|---|
| `.mbch` | file | 191 + expanded | Typed FA class |
| `.mbtc` | file | 7 | Typed team/class roster |
| `.siege` | file | 13 | Typed siege/objectives |
| `.scl` | file | 22 | Typed JA siege class |
| `.team` | file | 3 | Typed JA siege team |
| `.npc` | block | 45 | Typed block entries |
| `.sab` | block | 37 | Typed block entries |
| `.veh` | block | 15 | Typed block entries |
| `.vwp` | block | 13 | Typed block entries |
| `.jkb` | file | 12 | Typed bot personality |
| `.shader` | block | 13 | Typed material + anonymous stages |
| `.wpn` | block | 11 | Typed SWGL weapon |
| `.itm` | block | 5 | Typed SWGL item |
| `.efx` | file | 0 | Raw-preserved |
| `.ent` | file | 0 | Raw-preserved |
| `.dat` | file | 0 | Raw-preserved text (binary never edited) |
| `.cfg` | file | 0 | Raw-preserved |
| `.txt` | file | 0 | Raw-preserved |

### Corpus evidence

- Fixture corpus expanded to 26 synthetic fixtures (3,631 bytes) by adding
  `.wpn`, `.itm`, `.efx`, `.ent` and `.dat` fixtures.
- `faFormats.test.ts`: 13 tests passed, covering:
  - every fixture projects to at least one entry and round-trips bytes;
  - every format appears in the coverage matrix and every recognized extension
    maps to a template;
  - typed `.mbch` reads/writes, creation, dynamic flags, `WeaponInfo`/`ForceInfo`
    blocks, header-to-root `description` fallback, raw/form synchronization and
    revert;
  - `.mbtc` team fields and class/subclass blocks;
  - repeated `.npc` values, anonymous shader stages, shader field creation,
    block entries for `.sab`, `.veh`, `.vwp`, and siege team blocks;
  - JA `.scl`/`.team` bindings;
  - raw-only formats refuse typed writes and preserve bytes;
  - every `FIELD_TYPES` kind is exercised through a synthetic template.
- Optional real-corpus projection against
  `Example_PK3\zzzzz_MOO_Clone_Wars_v1-1.pk3`: **85 recognized text files,
  198 entries, 0 failures** (`.mbch` 38, `.mbtc` 4, `.siege` 2, `.npc` 2,
  `.sab` 2, `.jkb` 1, `.shader` 16, `.cfg` 19, `.txt` 1).
- The earlier raw-corpus scan of 10,052 MBII/base text entries still round-trips
  with 0 failures after the multi-token bare-value parser improvement.

## 21. Phase 5 delivery record

### Implemented modules

- `src/lib/gameData/diagnostics.ts` — `GameDataDiagnostic` shape, severity,
  stable sorting, summary counts, formatting and blocking-error helper.
- `src/lib/gameData/validation.ts` — `validateGameFile()` and
  `validateGameFiles()`:
  - emits parser syntax codes `FA001`, `FA002`, `FA003`, plus `FA004` for a
    known key with no value at the end of a scope;
  - validates every scalar template field for `FD001`–`FD012`: integer, float,
    boolean, enum, enum flags, enum levels, bitmask, vector3, duplicate keys,
    duplicate blocks, required values, double quotes, min/max bounds;
  - validates engine byte limits `FL001`–`FL004` (file, block, value and
    near-limit warnings), required `WeaponInfo`/`ForceInfo` children, required
    team/subclass slots and required JA `.scl` fields;
  - checks `FG001` custom-build name/rank pairs, `FG002` unbound class specials,
    `FG003` over-budget point-buy, `FG004` unknown explicit resource and
    optional `FG010` description comparison;
  - skips template/type diagnostics for `rawOnly` formats while still reporting
    syntax diagnostics and preserving bytes.
- `src/lib/gameData/specials.ts`:
  - `ATTRIBUTE_SPECIAL_BINDINGS`: reverse of `attributeForSpecial[]` from
    `g_client.c` (61 bindings across 58 attributes);
  - `DEFAULT_CLASS_SPECIALS`: the four special slots per `MBClass` from
    `classData[]` in `bg_misc.c`;
  - `grantedAttributeMap()`, `resolveBoundSpecials()`, `findUnboundSpecials()`.
- `src/lib/gameData/power.ts`:
  - `computePointBuy()`: `mbPoints`, 45 custom slots, `hasCustomSpec` archetype
    count, max spend from `c_att_ranks_N`, remaining points, slots used and
    `overBudget`;
  - `computeHeuristicPower()` / `computePowerEstimate()`: twelve weighted
    components with `DEFAULT_POWER_PROFILE` (tunable caps/weights/default levels)
    returning the rounded score and per-component breakdown.
- `src/lib/gameData/resources.ts`:
  - `DEFAULT_CLASS_RESOURCES` from `bg_misc.c classData[]`;
  - `calculateResourceRegeneration()`: resource resolution order (class default
    → attribute overrides → explicit `resource` key), `resourceLevel` from
    recharge/fury/stamina attributes, and state rates for resting,
    firing-resting, firing-running, low power, meditating and out of combat:
    - Force: `1000 / (150 / forceregen)` per second, meditation 3× after 6 s;
    - Energy: 5/s (200 ms interval);
    - Battery: `boost = level + 1`, firing drain 2 at level 3 else 3, running
      drain 3, low-power recharge 2× boost;
    - Rage: 0 resting, −1/s out of combat (raging drain is −8/s in game);
    - Stamina: `2*level+3` resting, `level+2` running;
    - Fuel: `level`/s; Supply: 6/s; Deka Shield/Durability/Agility: 0;
  - extra `resourceRegenAmount / resourceRegenRate` (and ranked variants)
    reported as `customRegenPerSecond`.
- `src/lib/gameData/description.ts`:
  - `extractExistingLore()` reads the text after the last `Details:` line;
  - `generateClassDescription()` deterministically builds name, Weapons,
    Force Attributes, Attributes, Balance, Inventory, Abilities and preserved
    Details sections; replaces double quotes with single quotes.
- Template corrections made against real MB2/JA assets:
  - `.mbch`: `forceregen` float; `sabercolor`/`saber2color` float 0..6;
    `saberstyle` enumFlags; added `skin_` and jetpack fields; `forcepowers`
    accepts standalone `FP_ALL`;
  - `.scl`: `weapons` required; `FP_ALL` accepted; saber fields corrected;
  - `.mbtc`: `TimePeriod` is a bitmask;
  - `.sab`: `saberColor*` strings, extra real fields (`numBlades`, `maxChain`,
    etc.);
  - `.npc`: `saberStyle` string, added sound/speed/dismember/force fields plus
    dynamic `FP_*` fields;
  - `.shader`: added dynamic `q3map_*` / `qer_*` directives;
  - `.jkb`: `turnspeed` / `turnspeed_combat` floats;
  - enum `attributes`: added `MB_RES_ENERGY`, `MB_RES_STAMINA`, `MB_RES_RAGE`,
    `MB_RES_BATTERY` from `bg_public.h MBAttribute_t`.

### Acceptance evidence

- `faValidation.test.ts`: 18 tests passed, including exact manifest diagnostics
  for all 26 fixtures, field-type codes, limits, required children, custom
  build/specials/resource diagnostics, diagnostic summaries.
- `faCalculations.test.ts`: 13 tests passed for point-buy, heuristic power,
  all resource profiles, granted attributes, special bindings and description
  generation.
- Full suite: **110 files, 870 passed, 4 skipped**.
- Optional Example_PK3 validation (read-only, 85 recognized files / 198 entries)
  reports 17 errors and 16 warnings: strictly flagged legacy/current-source
  mismatches (`WP_BLASTER_PISTOL`, `WP_CLONERIFLE`, `WP_PISTOL`, `CFL_MIRALUKA`,
  `CFL_ICETHROWER`, `EAS_HI_MELEE`, `SS_LIGHT`, attribute levels outside 1..5)
  plus `FG002` special binding warnings. This demonstrates validation is active
  on real assets rather than silently accepting them; no files were modified.
- Locked q3map2 SHA-256 unchanged.

## 22. Phase 6 delivery record

Implemented in `src/lib/gameData/links.ts`:

- `DependencyGraph` with `edges`, `nodes`, `infos`, `assetIndex` and
  `duplicates`:
  - `dependenciesOf(fileOrPath)` — outgoing edges;
  - `dependentsOf(fileOrPath)` — incoming edges;
  - `teamsForClass(class)` / `classesForTeam(team)`;
  - `usedByMaps(fileOrName)` — direct map lookup, team → map edges, or
    class → team → map chain;
  - `edgesForTarget(kind, name)`.
- `buildDependencyGraph(files, options)` walks:
  - `.siege` `UseTeam` references → team edges;
  - `.mbtc`/`.team` `Classes.classN` and
    `SubclassesForClassN.SubclassK` → class edges;
  - `.mbch`/`.scl` asset references (template `modelRef`/`skinRef`/
    `shaderRef`/`soundRef`/`effectRef`, plus explicit weapon/force override
    fields such as `NewWorldModel`, `NewViewModel`, `MuzzleEffect`,
    `FlashSound*`, `Icon`, `uishader`, `uioverlay`, `bargeSoundOverride`,
    `rageSoundOverride`) → asset edges.
- Each `DependencyEdge` records source file, source field, target kind/name,
  resolved targets (loaded file and/or asset index), status
  (`resolved`/`missing`/`unverified`), `shadowed` and `caseCollision`.
- `validateDependencyGraph(graph, {mode})` returns `FG005` for missing
  references (warning in validate mode, error in pack mode), `FG008` for
  missing classes in pack mode, and `FG006` for shadowed/overridden targets or
  case-folded path collisions.
- `buildPackReadiness(graph, options)` returns:
  - `ready`, `blockers`, `warnings`, `waived`, `missingClasses`,
    `missingTeams`, `fromGameInstall`;
  - blockers: referenced class missing from both pack and game install (`FG008`)
    or referenced team missing from both (`FG005`);
  - resolved through a loaded pack file → present;
  - resolved through an asset-index/game install entry or listed in
    `gameClasses`/`gameTeams` → marked `fromGameInstall`;
  - explicit `waived: ["class:Name", "team:Name"]` → recorded as waived;
  - missing asset references and shadowing are warnings, not pack blockers.
- Case-fold collisions are detected when resolved targets differ only by path
  casing; duplicate/shadow detection reuses the Phase 3 `DuplicateReport`
  (`dl_`/pak/loose priority rules).

### Acceptance evidence

- `faLinks.test.ts`: **10 tests passed**, covering:
  - map → team → class → model/skin/icon/shader/sound/effect edges;
  - forward and reverse navigation with file-stem and internal-name aliases;
  - JA `.siege` → `.team` → `.scl`;
  - missing class/team references, pack blockers, explicit waivers and
    game-install-provided classes;
  - missing assets indexed versus unverified when an asset kind is not
    indexed;
  - shadowed target copies and case-folded target collisions;
  - opt-in real Example_PK3 chain navigation.
- Opt-in `EMBEE_FA_CORPUS` Example_PK3 run: 85 loaded files, **185 edges**,
  **102 nodes**, 4 teams and 38 classes. Examples:
  - `log_cis.mbtc` → classes `log_droid`, `log_medic`, `log_comdroid` →
    `by_tcw_grievous`;
  - `log_comdroid.mbch` → team `log_cis` → map `by_tcw_grievous`;
  - `cwbf_clone.mbtc` → map `by_tcw_swgeek`;
  - `buildPackReadiness` reported no blockers (`ready: true`) and recorded
    missing asset references as warnings only.

## 23. Phase 7 delivery record

### Persistence

- `src/types/gameData.ts` — `AuthoredGameFile` and `GameFilesMap`.
- `src/lib/projectFile.ts`:
  - `ProjectFile.gameFiles` and `ProjectSnapshot.gameFiles` are optional; version
    stays `1`, so legacy project files load unchanged.
  - `parseProjectFile()` validates and normalizes `gameFiles` through
    `normalizeAuthoredGameFiles()`.
- `src/lib/gameData/persistence.ts`:
  - `normalizeAuthoredGameFile()` / `normalizeAuthoredGameFiles()` validate
    encoding, BOM, text, origin, path safety, key/path agreement and
    case-insensitive duplicates.
  - `authoredToBytes()` encodes with stored encoding/BOM.
  - `authoredToGameFile()` / `authoredMapToGameFiles()` build runtime `GameFile`
    objects with their templates.
  - `gameFileToAuthored()` / `gameFilesToAuthored()` capture the current edited
    text for project saving.
- `src/store.ts`:
  - new `gameFiles: GameFilesMap` slice and actions `setGameFiles`,
    `setGameFile`, `removeGameFile`;
  - `gameFiles` is included in `DocSnapshot`, undo/redo, the journal change
    listener, `loadProject`, snapshots, playtest copies and autosave via
    `projectSnapshot()` in `App.tsx`.

### Pack integration

- `src/lib/pack.ts`:
  - `PackOptions.gameFiles` accepts authored records keyed by virtual path;
    `gameInstallClasses` and `gameInstallTeams` optionally declare classes/teams
    supplied by the game install.
  - Generated paths are tracked. Generated `.mbtc` is emitted unless an authored
    record exists at `ext_data/mb2/teamconfig/<UseTeam>.mbtc`; then the authored
    bytes win and a warning is emitted (`using authored ... instead of the
    generated team config`). A manifest note records
    `authored .mbtc override (generated team config skipped)`.
  - Authored `.mbch`, `.scl`, shader and other game text are included exactly
    once with their exact encoded bytes.
  - An authored path that collides with a generated path is an error; case-only
    authored duplicates are errors; no generated content is silently overwritten.
  - After assembling the pack, authored reference chains are checked with the
    Phase 6 dependency graph. Missing class/team references are errors when
    `gameInstallClasses`/`gameInstallTeams` are supplied; otherwise they are
    warnings. Missing asset references and shadowing remain warnings.
  - `usePackBuild.ts` and MCP `pack-project` pass the project's `gameFiles` into
    `buildPack`.
- `src/lib/gameData/save.ts`:
  - `summarizeGameFileChange()` and `summarizeGameFileChanges()` report
    changed/unchanged counts and original/current encoded byte counts;
    `write_gametext_file` returns the written byte count and SHA-256.
  - Existing `mergeIntoNewPk3()` and `savePk3EditsAsNewPk3()` keep source PK3
    bytes untouched and refuse writing edited files into the source archive.

### Acceptance evidence

- `faPersistence.test.ts` (5 tests): project round-trip, legacy project
  compatibility, malformed/escaping/mismatched/case-duplicate rejection,
  GameFile ↔ record byte-exact conversion and change summaries, plus store
  load/undo/redo/remove behavior.
- `faPack.test.ts` (4 tests): authored team override + authored `.mbch`
  inclusion, authored override without a generated TeamConfig, generated-path
  collision and case-duplicate rejection, and missing-class warning versus
  strict error versus game-install-provided acceptance.
- Full suite: **113 files, 889 passed, 4 skipped**.
- App and MCP TypeScript checks, production build, smoke test and
  `npx tauri build --debug`: passed.
- Locked q3map2 SHA-256 unchanged.

## 24. Phase 8 delivery record

### Editor workspace

- `src/components/GameDataDialog.tsx` — full-screen Game Data workspace opened by the
  header **Game data** button (`App.tsx`):
  - profile root input, `Scan root`, `Browse profile…`, `Open PK3…`,
    `Open folder…`, `Open files…`, `Refresh loaded`;
  - lazy loading of selected entries through the Rust commands;
  - entry grid with search, type filter, changed-only and issues-only filters,
    summary columns (class, HP, armor, force pool, weapon count, power estimate),
    byte size, source count, diagnostic/error badges and changed marker;
  - source selector when a path exists in multiple loaded sources;
  - project-backed files, scan-backed files, add/save to project, per-session
    undo/redo buttons and explicit whole-file **Revert file**;
  - Form / Raw tabs kept in sync;
  - byte counter against format limits (`16384`, `4096`, `4096`, `2048`, etc.);
  - **Export copy…** (atomic loose write), **Save new PK3…** (merges project
    game files into a new archive; refuses to target the source archive);
  - right sidebar with diagnostics, jumpable field keys, used-by-maps, team/class
    links, outgoing/incoming dependencies, and source/duplicate information.
- `src/components/GameDataForm.tsx`:
  - section tabs with concrete numbered fields; dynamic fields such as
    `WP_BlasterFlags` discovered from the document and placed first in **Other**;
  - all template field types rendered: strings, int/float, bool, enum,
    enum flags, enum levels with add/remove, bitmask, vector3, multiline,
    asset refs, repeated values, blocks, block lists, class lists, raw block
    lists and anonymous blocks;
  - per-field dirty highlighting and per-field revert (`↺`) against the
    loaded baseline;
  - editable `WeaponInfo` / `ForceInfo` block lists with add/remove;
  - `ClassRoster` for `.mbtc` / `.team` class slots and subclasses.
- `src/components/ClassRoster.tsx` + pure `src/lib/gameData/classRoster.ts`:
  - reads existing `class1`.. slots and `SubclassesForClassN` blocks;
  - add/remove/rename class slots (max 6 for `.mbtc`, 16 for `.team`);
  - add/remove/rename subclasses (slots 1–41);
  - drag-and-drop subclass chips between classes;
  - `open` selects the referenced `.mbch` when present in the loaded file list.
- `src/components/GameDataDiagnostics.tsx`:
  - `validateGameFile()` results with severity, code, message and jump-to-field;
  - dependency graph and reverse references from Phase 6;
  - map/team/class usage and duplicate/shadow information.
- Pure helpers:
  - `src/lib/gameData/entrySummary.ts` — shared row metrics (`summarizeGameEntry`).
  - `src/lib/gameData/format.ts` — `setScalarValuesInTokens`,
    `findDynamicFieldInstances`, `addFieldBlock`, `removeFieldBlock`.
- Project autosave and snapshots serialize `gameFiles`; the dialog’s edits are
  stored in the project on every form/raw change so undo/redo and project Save
  include them.

### Acceptance evidence

- `faRoster.test.ts`: 6 tests passed for roster read/add/remove/max slots,
  subclass add/rename/move/remove, and entry summaries.
- UI browser check against a project autosave containing a `.mbch` and `.mbtc`:
  workspace opened, both file rows appeared, `FD008` diagnostic appeared,
  dependency/reverse-reference sections appeared, the `.mbtc` class roster showed
  `class1 _Test_Minimal` and `Subclass1 _Test_Sub`, Raw → Form synchronization
  showed the edited class name in the form and grid, and the dialog closed
  cleanly with zero console/page errors.
- Full suite, production build, smoke test and `npx tauri build --debug`
  passed after the UI changes.
- Locked q3map2 SHA-256 unchanged.

## 25. Phase 9 delivery record

### Ops module

`mcp/src/ops/gameData.ts` implements the headless equivalents over the same
templates, FA parser, validator and roster helpers:

- Read-only:
  - `game-data-list` / `game_data_list` — list project `gameFiles` with
    format, encoding/BOM, bytes, origin, entry count, first-entry summary and
    diagnostic counts/codes.
  - `game-data-read` / `game_data_read` — return text, entry list, summary and
    diagnostics for one path.
  - `game-data-validate` / `game_data_validate` — run the shared validator
    across all project game files or one path; envelope errors are game-data
    errors, exit 1 when any exist.
  - `game-data-diff` / `game_data_diff` — LCS line diff against stored
    `originalText` or an explicit `--against` file; returns `added`, `removed`,
    `identical`, structured lines and unified strings.
  - `game-data-roster-list` / `game_data_roster_list`.
  - `template-list` / `template_list`, `enum-list` / `enum_list`.
- Mutating (all use the shared validate-delta + copies-first write pipeline):
  - `game-data-import` / `game_data_import` — reads a loose file, detects
    encoding/BOM, records `originalText` and `originalSha256`, refuses existing
    paths without `--force`.
  - `game-data-set` / `game_data_set` — set/delete a scalar field; supports
    `--block`, `--entry`, `--occurrence`, `--quoted`; validates field against
    the template or dynamic-field patterns; updates the in-memory FA document
    and preserves all untouched bytes.
  - `game-data-remove` / `game_data_remove`.
  - `game-data-roster-class-add/remove/set` and
    `game-data-roster-subclass-add/remove/set/move`.
  - Mutation summaries use `gamePath` for the virtual path so the standard
    envelope `path` remains the written project file path.
- `src/lib/gameData/textDiff.ts` — deterministic LCS line diff and unified
  formatting shared by the CLI operation.

### CLI wiring

New CLI cases in `mcp/src/cli.ts`:

- All new commands are listed in `HELP`, per-command help, and shell completion
  flags/command names.
- `game-data-read --raw` prints exact raw text; normal mode prints metadata,
  diagnostics and text.
- Mutation exit codes use the `runMutating` code (0 ok, 1 validation, 2 usage/IO).
- `--json` returns the standard envelope for every command.

### MCP wiring

17 new tools added to `mcp/src/tools.ts` (67 → 84 total), each with an input
schema and dispatch to the same ops functions. Tool names are the snake_case
equivalents of the CLI commands.

### Recipe wiring

`mcp/src/ops/recipe.ts` adds these mutating steps to `RECIPE_OPS` and
`runRecipeStep`:

- `game-data-import`
- `game-data-set`
- `game-data-remove`
- `game-data-roster-class-add`, `class-remove`, `class-set`
- `game-data-roster-subclass-add`, `subclass-remove`, `subclass-set`,
  `subclass-move`

### Acceptance evidence

- `mcp/__tests__/gameData.test.ts`: 7 integration tests passed, covering:
  - CLI/MCP equality for template-list, enum-list, game-data-list,
    game-data-read, game-data-validate and roster-list;
  - complete CLI lifecycle: import, duplicate refusal/`--force`, list, read,
    raw read, set, create, delete, validate, diff, remove;
  - copies-first MCP writes and block-scoped field editing;
  - diagnostics for malformed fixtures (`FD008`, `FA001`);
  - block-entry `--entry` editing and missing-entry refusal;
  - roster class/subclass add/set/move/remove through the CLI and MCP;
  - recipe execution of game-data and roster steps with one final write,
    original project untouched, and failed-step no-write behavior.
- `mcp/__tests__/mcp.test.ts` updated for 84 tools.
- Full suite, production build, smoke and debug Tauri build pass; locked q3map2
  hash unchanged.

## 26. Phase 10 delivery record

### Pure preview modules

- `src/lib/gameData/md3.ts`
  - MD3 (IDP3 v15) header/frame/surface/shader/triangle/vertex reader for the first frame.
  - Vertex XYZ values are int16 / 64; each XYZNormal record is four int16 values (8 bytes).
  - Reports per-surface limits: >999 vertices and >1999 triangles produce warnings.
  - Rejects short files, bad magic/version, invalid counts, out-of-bounds vertices/triangles and triangles referencing missing vertices.
  - `projectMd3Model()` provides deterministic orthographic projection with yaw/pitch rotation, viewport fitting and per-triangle depth/shade.
- `src/lib/gameData/shaderPreview.ts`
  - Parses shader files over the byte-exact FA document model.
  - Extracts shader name, `qer_editorimage`, `surfaceparm`s, `cull`, `sort` and anonymous stage blocks with `map`/`clampmap`, `blendFunc`, `rgbGen`, `alphaGen`, `tcMod`, `depthWrite`, `depthFunc` plus raw directives.
- `src/lib/gameData/iconPreview.ts`
  - `findClassIcon()` resolves `uishader` names with or without extension against indexed icon entries, falling back to shader entries.
  - `findMd3Model()` resolves a class model folder or explicit `.md3` path to an indexed MD3; `.glm` files are intentionally not matched.
  - `loadPreviewAssetBytes()` reads bounded preview bytes from the scanned profile root (loose asset or PK3 entry); project-only shader/icon refs report a clear error.
  - `mimeTypeForPath()` maps TGA/JPG/PNG previews.

### UI components

- `src/components/ClassIconPreview.tsx`
  - Reads `uishader` from the active entry, resolves it through the scanned `GameAssetIndex`, loads its bytes, decodes TGA with `decodeTga()`/`decodedToDataUrl()` or creates a Blob URL for JPG/PNG, and renders the icon with source/path/error status.
- `src/components/Md3Preview.tsx`
  - Resolves the class `model` field to an indexed `.md3`, offers a manual reference input, loads/parses on demand, shows an SVG first-frame mesh with yaw/pitch sliders, and lists surface counts, shaders and surface-limit warnings.
- `src/components/ShaderPreview.tsx`
  - Shows shader tabs when a file defines multiple shaders, metadata, a schematic layered stage diagram, per-stage directive rows, and Solo / Show all controls.
- `src/components/GameFilePreview.tsx`
  - Format-aware preview router: `.mbch`/`.scl` → class icon (+ MD3 for `.mbch`); `.shader` → shader preview.
- Integrated into `GameDataDialog` above the diagnostics sidebar; `scanRoot` is tracked for profile/PK3/folder/loose opens and passed to preview byte loading.

### Acceptance evidence

- `faPreviews.test.ts`: 9 tests passed covering MD3 parsing, malformed MD3 rejection, surface-limit warnings, deterministic projection and rotation, shader fixture/metadata parsing, stage descriptions, icon/model resolution and MIME mapping.
- Real MD3 smoke: `models/chunks/crate/crate1_1.md3` from `assets1.pk3` parsed as 1 frame, 1 surface, 32 vertices, 20 triangles, shader `models/chunks/crate/crate1_1.tga`, and projected 20 triangles.
- Browser UI checks (zero console/page errors):
  - `.mbch` project workspace opened, preview section rendered with the no-asset hint, diagnostics/links still work;
  - `.shader` project workspace rendered `Shader preview`, shader metadata, both stages (`map=$lightmap` and `textures/test/minimal.tga`), `blendFunc=GL_SRC_ALPHA GL_ONE_MINUS_SRC_ALPHA`, Solo and Show all controls.
- Full suite, type checks, production build and smoke test pass.
- Locked q3map2 SHA-256 unchanged.

## 27. Phase 11 delivery record

Date: 2026-12-25. Baseline `main` before this record: `1f7e44f`
(17 commits ahead of `origin/main`, not pushed).

### Automated gates

| Gate | Command | Result |
|---|---|---|
| Locked compiler hash | `Get-FileHash src-tauri\target\debug\q3map2.exe` | `C38475D0E691DCF6E2CA2C69145E6C3DFFF953192BB99145E0B578271D77C88B` (matches pin) |
| App TypeScript | `npx tsc --noEmit` | pass |
| MCP TypeScript | `npx tsc --noEmit -p mcp/tsconfig.json` | pass |
| Full tests | `EMBEE_FA_CORPUS=Example_PK3 npx vitest run` | 116 files, 911 passed, 4 skipped |
| Production build | `npm run build` | pass |
| Browser smoke | `node scripts/smoke.mjs` | `SMOKE OK` |
| MCP bundle | `node mcp/build.mjs` | `mcp/dist/cli.js + mcp/dist/server.js built` |
| Debug desktop build | `npx tauri build --debug` | pass; MSI 42.13 MiB, NSIS 8.27 MiB |

### Bundled CLI end-to-end

Script: `C:\Users\jackert\AppData\Local\Temp\opencode\e2e_bundled_cli.mjs`
(scratch; executed against `F:\MB2_Development\EmBeeMap\mcp\dist\cli.js`).

Flow:
1. Start from a copy of `mcp/testdata/minimal-valid.embeemap.json`.
2. Extract `ext_data/mb2/character/log_clone.mbch` from
   `F:\MB2_Development\Example_PK3\zzzzz_MOO_Clone_Wars_v1-1.pk3` (read-only)
   and `game-data-import` it into the project.
3. `game-data-import` authored `Alpha_Team.mbtc` and `Beta_Team.mbtc`
   team-config overrides, each with `class1 log_clone`.
4. `game-data-read` → entry name `log_clone`.
5. `game-data-set --field maxhealth --value 120`.
6. `game-data-validate` → 3 files, 0 errors, 0 warnings.
7. `game-data-roster-list` → `class1 = log_clone`.
8. `pack-project --out fixture.pk3` → 703,733-byte PK3.

Observed results:
- `examplePk3Unchanged: true` (source PK3 hash unchanged).
- Edited class in packed PK3 contains `maxhealth 120`.
- Project record `text` contains `120`; stored `originalText` still contains
  `maxhealth 80`.
- Packed entries include `maps/fixture_minimal.siege`,
  `ext_data/mb2/teamconfig/Alpha_Team.mbtc`,
  `ext_data/mb2/teamconfig/Beta_Team.mbtc` and
  `ext_data/mb2/character/log_clone.mbch`.
- Both authored team overrides are used verbatim instead of generated configs.

### Native MBII acceptance candidate

Built at
`F:\MB2_Development\Showcases\Imperial-Reactor-v1.1\native-acceptance\`:

- `imperial_reactor_v11_fa_test.pk3` (1,123,421 bytes, 54 entries):
  - `maps/imperial_reactor_v11.bsp` is byte-identical to the showcase BSP
    (SHA-256 prefix `f8e37c9270f9257e`, source length 2,466,308);
  - `ext_data/mb2/character/log_clone.mbch` is byte-identical to the
    Example_PK3 class (515 bytes);
  - `imperial_reactor_v11_1.mbtc` and `imperial_reactor_v11_2.mbtc` each list
    `class1 log_clone`;
  - generated `maps/imperial_reactor_v11.siege`, arena, shaders and bundled
    textures are included.
- `imperial_reactor_v11_fa_test.embeemap.json` is the editable project with
  the three authored game-file records.
- `README.md` in that folder lists the manual in-game steps.

The candidate was produced with the bundled CLI:
- `game-data-import` × 3 (`ok`)
- `game-data-validate` → 3 files, 0 errors, 0 warnings
- `pack-project --bsp ...\imperial_reactor_v11.bsp` → `ok`
- The candidate PK3 has 54 entries; the BSP and `.mbch` entries match their
  sources byte-for-byte.

### Manual native acceptance — PENDING

Not executed by the agent (requires launching and playing MBII with a visible
game window). Steps are recorded in the native-acceptance README:

1. Copy `imperial_reactor_v11_fa_test.pk3` to `GameData\MBII\`.
2. Launch MBII, select Full Authentic, select Imperial Reactor.
3. Confirm both team configs load without team/class load errors.
4. Confirm `log_clone` appears in the class picker for both sides.
5. Spawn as each side and confirm the model/skin, weapons, Force powers and
   stats load with no missing-asset or missing-class console errors.
6. Remove the test PK3 from `GameData\MBII\`.
