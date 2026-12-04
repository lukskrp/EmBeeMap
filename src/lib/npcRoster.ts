// NPC roster, generated from the fork's spawn table (source/game/g_spawn.c, "NPC_*" entries).
// Grouped for the Actors palette. CIS-era droids as a faction = the fork's combat droids
// (Probe/Seeker/Interrogator/Sentry/Mark1+2/ATST/Assassin); Wookiees = Chewbacca;
// SWTOR-era Republic troopers have NO fork classname — use npc_type free text with a
// custom .mbch (documented per entry). Joke aliases from the fork are included, marked.
export interface NpcEntry {
  classname: string;
  group: "CIS Droids" | "Republic Troops" | "Imperial Troops" | "Heroes" | "Fauna" | "Cultists" | "Utility Droids" | "Civilians" | "Aliases";
  hint: string;
}

function n(classname: string, group: NpcEntry["group"], hint: string): NpcEntry {
  return { classname, group, hint };
}

export const NPC_ROSTER: NpcEntry[] = [
  // ---- CIS-era droids (what the fork actually spawns) ----
  n("NPC_Droid_Probe", "CIS Droids", "probe droid"),
  n("NPC_Droid_Seeker", "CIS Droids", "seeker"),
  n("NPC_Droid_Interrogator", "CIS Droids", "interrogation unit"),
  n("NPC_Droid_Sentry", "CIS Droids", "sentry gun droid"),
  n("NPC_Droid_Mark1", "CIS Droids", "heavy assault droid"),
  n("NPC_Droid_Mark2", "CIS Droids", "assault droid"),
  n("NPC_Droid_ATST", "CIS Droids", "walker (needs room)"),
  n("NPC_Droid_Assassin", "CIS Droids", "assassin droid"),
  n("NPC_Droid_Saber", "CIS Droids", "saber training droid"),
  // ---- Republic troops (SWTOR-era = custom .mbch via npc_type free text) ----
  n("NPC_Rebel", "Republic Troops", "base rebel — closest stock analogue for SWTOR troopers"),
  n("NPC_Human_Merc", "Republic Troops", "mercenary (bowcaster/repeater variants)"),
  n("NPC_Prisoner", "Republic Troops", "unarmed ally"),
  // ---- Imperial troops ----
  n("NPC_Stormtrooper", "Imperial Troops", "incl. officer/commander variants"),
  n("NPC_StormtrooperOfficer", "Imperial Troops", "officer variant"),
  n("NPC_Snowtrooper", "Imperial Troops", ""),
  n("NPC_RocketTrooper", "Imperial Troops", ""),
  n("NPC_HazardTrooper", "Imperial Troops", ""),
  n("NPC_SwampTrooper", "Imperial Troops", ""),
  n("NPC_Tie_Pilot", "Imperial Troops", ""),
  n("NPC_Imperial", "Imperial Troops", "officer/commander"),
  n("NPC_ImpWorker", "Imperial Troops", "worker"),
  n("NPC_BespinCop", "Imperial Troops", "security"),
  n("NPC_ShadowTrooper", "Imperial Troops", "stealth trooper"),
  n("NPC_Saboteur", "Imperial Troops", "sniper/pistol"),
  // ---- Heroes (Chewbacca = the fork's Wookiee; other Wookiees = custom .mbch) ----
  n("NPC_Chewbacca", "Heroes", "Wookiee — use for Wookiee defenders, custom skins via .mbch"),
  n("NPC_Kyle", "Heroes", ""),
  n("NPC_Luke", "Heroes", ""),
  n("NPC_Lando", "Heroes", ""),
  n("NPC_Jan", "Heroes", ""),
  n("NPC_MonMothma", "Heroes", ""),
  n("NPC_Rosh_Penin", "Heroes", ""),
  n("NPC_MorganKatarn", "Heroes", ""),
  n("NPC_Jedi", "Heroes", "trainer jedi"),
  n("NPC_BobaFett", "Heroes", ""),
  n("NPC_Tavion", "Heroes", ""),
  n("NPC_Tavion_New", "Heroes", "scepter variant"),
  n("NPC_Alora", "Heroes", "dual-saber"),
  n("NPC_Desann", "Heroes", ""),
  n("NPC_Ragnos", "Heroes", ""),
  n("NPC_Reelo", "Heroes", ""),
  n("NPC_Galak", "Heroes", "mech variant"),
  n("NPC_Rax", "Heroes", ""),
  n("NPC_Lannik_Racto", "Heroes", ""),
  n("NPC_Kothos", "Heroes", ""),
  // ---- Fauna ----
  n("NPC_Monster_Rancor", "Fauna", "classic gate-guard objective"),
  n("NPC_Monster_Mutant_Rancor", "Fauna", "oversized variant"),
  n("NPC_Monster_Wampa", "Fauna", ""),
  n("NPC_Monster_Howler", "Fauna", ""),
  n("NPC_MineMonster", "Fauna", ""),
  n("NPC_Monster_Murjj", "Fauna", ""),
  n("NPC_Monster_Swamp", "Fauna", ""),
  n("NPC_Monster_Claw", "Fauna", ""),
  n("NPC_Monster_Glider", "Fauna", ""),
  n("NPC_Monster_Flier2", "Fauna", ""),
  n("NPC_Monster_Fish", "Fauna", ""),
  n("NPC_Monster_Sand_Creature", "Fauna", ""),
  // ---- Cultists / Reborn ----
  n("NPC_Reborn", "Cultists", ""),
  n("NPC_Reborn_New", "Cultists", "dual/staff variants"),
  n("NPC_Cultist", "Cultists", ""),
  n("NPC_Cultist_Saber", "Cultists", ""),
  n("NPC_Cultist_Saber_Powers", "Cultists", ""),
  n("NPC_Cultist_Commando", "Cultists", ""),
  n("NPC_Cultist_Destroyer", "Cultists", ""),
  // ---- Utility droids ----
  n("NPC_Droid_Gonk", "Utility Droids", ""),
  n("NPC_Droid_Mouse", "Utility Droids", ""),
  n("NPC_Droid_R2D2", "Utility Droids", ""),
  n("NPC_Droid_R5D2", "Utility Droids", ""),
  n("NPC_Droid_Protocol", "Utility Droids", ""),
  n("NPC_Droid_Remote", "Utility Droids", "training remote"),
  // ---- Civilians ----
  n("NPC_Bartender", "Civilians", ""),
  n("NPC_Ugnaught", "Civilians", ""),
  n("NPC_Jawa", "Civilians", "armed variant"),
  n("NPC_Gran", "Civilians", "shooter/boxer variants"),
  n("NPC_Rodian", "Civilians", ""),
  n("NPC_Weequay", "Civilians", ""),
  n("NPC_Trandoshan", "Civilians", ""),
  n("NPC_Tusken", "Civilians", "sniper variant"),
  n("NPC_Noghri", "Civilians", ""),
  n("NPC_Vehicle", "Civilians", "drivable vehicle NPC"),
  // ---- Fork joke aliases (map to stock SP functions) ----
  n("NPC_Colombian_Soldier", "Aliases", "fork alias → Reborn behavior"),
  n("NPC_Colombian_Rebel", "Aliases", "fork alias → Reborn behavior"),
  n("NPC_Colombian_EmplacedGunner", "Aliases", "fork alias → ShadowTrooper behavior"),
  n("NPC_Manuel_Vergara_RMG", "Aliases", "fork alias → Desann behavior"),
];

export const NPC_GROUPS: NpcEntry["group"][] = [
  "CIS Droids", "Republic Troops", "Imperial Troops", "Heroes",
  "Fauna", "Cultists", "Utility Droids", "Civilians", "Aliases"
];
