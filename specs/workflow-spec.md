# New-Map Workflow Spec (EmBeeMap v0.6)

## Project file (.embeemap.json)
The file is the source of truth: `{ app: "EmBeeMap", version: 1, savedAt, mapDoc, siege, teamConfigs, icarusScripts }`.
`.map` / `.siege` / `.pk3` are derived artifacts (header buttons + Pack tab).
`parseProjectFile` shape-checks on open (app marker, version match, required sections, mapName present)
and throws human-readable errors. Version bumps must keep a forward-migration path.

## New map (header → New)
- Name sanitized to `[A-Za-z0-9_-]` (BSP/`.siege` base-name rules).
- Empty: bare worldspawn. Validators E1/E2 immediately guide the next steps.
- Starter room: 1024×1024×256 hollow box + light + intermission camera + look target.
  Deliberately NO spawns/objectives — placing those is the tutorial path (Pack checklist gates 2–4).

## Workflow checklist (Pack tab, src/components/WorkflowChecklist.tsx)
Ten gates, recomputed live: geometry → spawns → intermission → objective links (E3/E5) →
siege clean → team configs valid → textures resolved (pending until an asset root is scanned) →
scripts wired (E14) → .bsp attached → pack errors empty. Statuses: ok ● / warn ◐ / missing ● / pending ○.
The checklist reads the SAME `buildPack` result as the manifest, so it can never disagree with Save.

## Game loop (Send to game)
Loose files in GameData override pk3s: install text assets after every siege/team edit,
recompile + install `.bsp` only when geometry changes, then `devmap <map>` in-console.

## Workflow test (src/lib/__tests__/workflow.test.ts)
Headless full pipeline: empty project asserts E1/E2 guidance, starter room asserts geometry,
a filled project asserts zero errors, `.map` text round-trip, and a complete `.pk3` manifest
(bsp + map source + blueprint + mbtc). This is the regression gate for the new-map path.
