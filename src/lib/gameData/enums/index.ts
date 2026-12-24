import attributes from "./attributes.json";
import classFlags from "./class_flags.json";
import classSpecials from "./class_specials.json";
import classes from "./classes.json";
import forcePowers from "./force_powers.json";
import holdables from "./holdables.json";
import powerups from "./powerups.json";
import resources from "./resources.json";
import saberColors from "./saber_colors.json";
import saberStyles from "./saber_styles.json";
import timePeriods from "./time_periods.json";
import weaponFlags from "./weapon_flags.json";
import weapons from "./weapons.json";

export const BUILTIN_ENUM_DATA: unknown[] = [
  classes,
  attributes,
  forcePowers,
  weapons,
  holdables,
  powerups,
  classFlags,
  classSpecials,
  resources,
  weaponFlags,
  timePeriods,
  saberColors,
  saberStyles,
];
