# .mbtc Team Config Spec (EmBeeMap v0.3)

Source truth: `source/game/bg_saga.c` `BG_SiegeParseTeamFile`, `MAX_TEAM_FILE_LEN 4096`.
Referenced from `.siege` blocks: `UseTeam "<fileName>"` → `ext_data/mb2/teamconfig/<fileName>.mbtc`.

## Format (tolerant reader: values bare or "quoted", `//` comments)
```
name "My Team"              // required — engine ERR_DROP without it
TimePeriod 0                // era bitmask; 0 (NOTIMESET) = all eras
EUAllowed 0                 // 0/1
FriendlyShader "gfx/..."   // optional
Classes
{
    class1 some_soldier     // -> ext_data/mb2/character/some_soldier.mbch
    class2 some_other
}
SubclassesForClass1
{
    Subclass1 some_variant
}
```
- `classN` numbered from 1, contiguous; parsing stops at first missing number.
- `SubclassesForClassN` optional per class; `SubclassK` numbered from 1.
- Unknown keys: paired value skipped, unknown group skipped (forward-compat).
- Engine rejects: missing `name`, zero classes, file ≥ 4096 bytes.

## TimePeriod bitmask (source/game/bg_public.h)
`ANCIENT=1 PRE_PT=2 TPM=4 AOTC=8 EPIII=16 ANH=32 ESB=64 ESB_PC=128 ROTJ=256 POST_OT=512`.
Combos are ORed (e.g. OT = 32|64|128|256). EmBeeMap offers single-era presets + raw number field; 0 = all.

## EmBeeMap behavior
- One `TeamConfig` per side, keyed by `UseTeam`. Renaming `UseTeam` in siege panel auto-creates the config.
- Class rows: free text (must match a `.mbch` base name — verified only when the asset browser lands; until then a character-shape warning).
- Export: `ext_data/mb2/teamconfig/<UseTeam>.mbtc`, CRLF-tolerant LF, byte counter vs 4096 in the panel.
- Pack validation: every `UseTeam` in the `.siege` must have a config; every config must serialize with zero errors.
