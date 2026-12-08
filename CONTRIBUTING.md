# Contributing to EmBeeMap

Thanks for helping out. Small, focused PRs beat big ones.

## Gates (must all pass)

```sh
npx tsc --noEmit
npm test            # npx vitest run
npm run build
node scripts/smoke.mjs
```

Commit per change with a clear message. The desktop shortcut runs
`src-tauri/target/debug/embeemap.exe` — rebuild it with
`npx tauri build --debug` after frontend changes so the shortcut stays fresh.

## Hard rules

- **Never redistribute base-JKA assets or q3map2.** Link, index, and scan only; users supply their own. q3map2 stays user-provided (beside the app or on `PATH`) — never commit the binary.
- **No `.map`/`.siege` format changes**, no hardcoded Rebels/Imperials (generic Team1/Team2), NPCs are spawn markers only.
- **World paint stays world-only**; entity brush textures are excluded from paint/unpainted logic.
- **MCP operates on `MapDoc` JSON via pure `lib/`** — shared `{ok,data,error,code,validation}` envelope, exits 0/1/2. Keep `node:fs` out of the browser bundle.
- New validation codes need tests; new UI needs the smoke suite to stay green.

## License

Contributions are accepted under the Apache License 2.0 (see LICENSE) —
no CLA. By submitting a PR you agree your work lands under those terms.
