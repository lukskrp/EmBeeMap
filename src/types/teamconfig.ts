// Team config (.mbtc) model — ext_data/mb2/teamconfig/<UseTeam>.mbtc
// Source truth: source/game/bg_saga.c BG_SiegeParseTeamFile (MAX_TEAM_FILE_LEN 4096).
// Referenced from .siege blocks via UseTeam "<fileName>" (no extension in the field).

export interface TeamClassEntry {
  /** Character file base name -> ext_data/mb2/character/<className>.mbch */
  className: string;
  subclasses: string[];
}

export interface TeamConfig {
  /** File base name, must equal the .siege UseTeam value. Pattern [A-Za-z0-9_-]+ */
  fileName: string;
  /** Display name; engine hard-errors if missing. */
  name: string;
  /** Era bitmask. 0 (NOTIMESET) = all classes allowed. See TIME_PERIODS in lib/mbtc.ts. */
  timePeriod: number;
  /** 0/1 — Extended Universe classes allowed. */
  euAllowed: 0 | 1;
  /** Optional shader shown for friendlies. */
  friendlyShader?: string;
  /** At least 1 required by the engine ("Team defined with no allowable classes"). */
  classes: TeamClassEntry[];
}

/** Engine cap for the whole .mbtc file. */
export const MAX_TEAM_FILE_LEN = 4096;
