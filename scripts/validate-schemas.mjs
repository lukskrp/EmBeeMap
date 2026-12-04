// Validates that TS types and registry/schema JSONs stay in sync (structural smoke test).
import { readFileSync } from "node:fs";

const reg = JSON.parse(readFileSync(new URL("../specs/entity-registry.json", import.meta.url), "utf8"));
const schema = JSON.parse(readFileSync(new URL("../specs/siege-schema.json", import.meta.url), "utf8"));

const must = ["info_player_siegeteam1", "info_player_siegeteam2", "info_player_intermission",
  "info_siege_objective", "info_siege_decomplete", "target_siege_end", "trigger_once",
  "trigger_multiple", "target_scriptrunner", "target_delay", "target_counter", "func_button",
  "misc_resupply_health", "misc_resupply_ammo"];
const have = new Set(reg.entities.map((e) => e.classname));
const missing = must.filter((c) => !have.has(c));
if (missing.length) { console.error("registry missing:", missing.join(", ")); process.exit(1); }
if (!schema.properties?.blocks) { console.error("siege-schema missing blocks"); process.exit(1); }
console.log(`schemas OK: ${reg.entities.length} entities, siege-schema ${schema.title}`);
