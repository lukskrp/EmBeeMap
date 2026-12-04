// ICARUS-lite script model — task-list scripts wired to target_scriptrunner/spawnscript/deathscript.
// EmBeeMap does NOT compile .ibi (that needs Raven's IBIze/BehavEd); it keeps a reviewable
// blueprint (scripts/<name>.eib JSON) + a BehavEd recreation guide (scripts/<name>.txt),
// validates that every usescript reference resolves, and packs both. See specs/icarus-spec.md.

export interface IcarusAction {
  id: string;
  /** ICARUS command, e.g. affect / set / wait / use. Free text; presets offered in UI. */
  command: string;
  /** Entity script_targetname, or targetname for use/kill/teleport. */
  target: string;
  /** Command payload, e.g. SET_SCALE + value, or milliseconds for wait. */
  value: string;
}

export interface IcarusScript {
  /** Blueprint file base name -> scripts/<name>.eib. Must be a valid usescript value. */
  name: string;
  description: string;
  actions: IcarusAction[];
}

/** Curated from the JKHub ICARUS tutorial + BehavEd callback list (SET_* excerpt). */
export const ICARUS_COMMAND_PRESETS: { command: string; hint: string }[] = [
  { command: "affect", hint: "Run following commands on script_targetname until free/flush" },
  { command: "set", hint: "SET_* callback, e.g. SET_PLAYER_USABLE false | SET_SCALE $get(parm1)" },
  { command: "wait", hint: "Milliseconds, e.g. 2000" },
  { command: "use", hint: "Fire targetname" },
  { command: "kill", hint: "Remove targetname" },
  { command: "sound", hint: "Play sound/channel on target" },
  { command: "print", hint: "Server-print text" },
  { command: "centerprint", hint: "Center-print to activator/team" },
  { command: "teleport", hint: "Move target to destination targetname" },
  { command: "flush", hint: "End affect block" }
];

let n = 0;

export function createScript(name: string, description = ""): IcarusScript {
  return { name, description, actions: [] };
}

export function createAction(command = "set", target = "", value = ""): IcarusAction {
  return { id: `a${Date.now().toString(36)}${(n++).toString(36)}`, command, target, value };
}

/** The canonical tutorial script: unusable + scaled decor (spawnscript pattern). */
export function tutorialScaleScript(): IcarusScript {
  return {
    name: "UniSSUnus",
    description: "Universal unusable + scale via parm1 (spawnscript on decor models). From the JKHub ICARUS tutorial.",
    actions: [
      { id: "a_tut1", command: "set", target: "", value: "SET_PLAYER_USABLE false" },
      { id: "a_tut2", command: "set", target: "", value: "SET_SCALE $get(FLOAT, SET_PARM1)" }
    ]
  };
}
