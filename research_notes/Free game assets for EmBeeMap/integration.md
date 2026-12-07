# Asset-integration guardrails for EmBeeMap: bundling vs user-loading

## What license classes are safe to bundle by default, and what must stay user-supplied?

### Takeaway
Bundle by default only CC0/public-domain and own-work assets, plus permissive software-style licenses (MIT/Apache-2.0/BSD) for code-like assets; CC-BY is bundlable only with working attribution mechanics, and everything else (NC/ND/SA ambiguity, ripped base-game content, unclear ModDB terms) stays user-loaded/scanned.

### Cited Findings
- CC0 is a worldwide waiver of copyright and related rights "for any purpose whatsoever, including without limitation commercial, advertising or promotional purposes," with a fallback license if the waiver is judged ineffective — [CC0 1.0 Legal Code](https://creativecommons.org/publicdomain/zero/1.0/legalcode.en).
- CC0's deed states "You can copy, modify, distribute and perform the work, even for commercial purposes, all without asking permission" — [CC0 1.0 Deed](https://creativecommons.org/publicdomain/zero/1.0/deed.en).
- CC0 does NOT waive trademark or patent rights, and the affirmer disclaims responsibility for clearing third-party rights in the work — [CC0 1.0 Legal Code §4](https://creativecommons.org/publicdomain/zero/1.0/legalcode.en).
- CC BY 4.0 allows sharing and adaptation "for any purpose, even commercially" provided attribution is given, a license link is supplied, and changes are indicated — [CC BY 4.0 Deed](https://creativecommons.org/licenses/by/4.0/deed.en).
- CC BY 4.0 attribution legally requires retaining creator identification, copyright notice, license notice, warranty disclaimer, and a URI/hyperlink to the material where reasonably practicable, plus indicating modifications — [CC BY 4.0 Legal Code §3(a)](https://creativecommons.org/licenses/by/4.0/legalcode.en).
- CC's TASL (Title/Author/Source/License) is a mnemonic, not the full legal condition; 4.0 additionally requires the warranty disclaimer and modification notices — [Attribution reference](https://creativecommons.qa/attribution/).
- NC licenses prohibit uses "primarily intended for or directed toward commercial advantage or monetary compensation," where the test turns on the use, not the user type — [CC license types (NC definition)](https://creativecommons.org/course/cc-cert-edu/unit-3-anatomy-of-a-cc-license/3-3-license-types/).
- ND licenses prohibit sharing adaptations publicly (personal-use adaptation only); SA licenses require adaptations be shared under the same or a compatible license — [CC license types (adaptations)](https://creativecommons.org/course/cc-cert-edu/unit-3-anatomy-of-a-cc-license/3-3-license-types/).
- CC BY-NC allows noncommercial use and adaptation with credit; CC BY-NC-SA adds same-license sharing; CC BY-NC-ND is the most restrictive (no adaptations shared, noncommercial only) — [CC licenses overview](https://creativecommons.org/cc-licenses/).
- Combining CC materials: NC material can never go into a commercial-purpose remix; ShareAlike remixes must carry the same/compatible license; ND material cannot be remixed for distribution at all — [CC FAQ (combining/adaptation compatibility)](https://wiki.creativecommons.org/index.php/Frequently_Asked_Questions).
- MIT permits commercial use, modification, redistribution, and incorporation into closed-source products provided the copyright notice and license text travel with the code — [MIT license guide](https://sbomify.com/2026/01/22/mit-license-guide); [MIT vs BSD comparison](https://rightshold.com/answers/mit-vs-bsd-3-clause).
- BSD 2-Clause requires retaining the copyright notice (and bars implying endorsement in 3-Clause); commercial use and modification are permitted — [Releasing Open Source Software / BSD terms](https://opensource.org/education/releasing-open-source-software); [BSD licensing explainer](https://www.linkedin.com/pulse/open-source-licensing-exploring-mit-apache-bsd-licenses-tefera-8wvif).
- Kenney's packs including "Prototype Textures" are CC0 1.0, "free to use in any project, personal or commercial" — [Kenney Prototype Textures on itch.io](https://kenney-assets.itch.io/prototype-textures); mirrored license text "Creation date: 08-04-2020 … License: (Creative Commons Zero, CC0)" — [kenney-prototype-textures LICENSE.txt](https://github.com/Calinou/kenney-prototype-textures/blob/master/LICENSE.txt).
- ModDB's Terms of Use grant the platform a broad license to posted content but state "All Content is the sole responsibility of the person who originated such Content," that downloadables come from "third-party and unofficial providers," and that uploaders merely warrant they own or have rights to the content — [ModDB Terms of Use](https://www.moddb.com/terms-of-use).
- EmBeeMap's current policy already reflects this: "EmBeeMap ships no base-JKA assets. Everything bundled below is CC0 and redistributable" with per-pack provenance (author, page, license, mirror, file list, reproduce script) — repo file `CREDITS.md` in `D:\EmBeeMap\EmBeeMap`.
- EmBeeMap agent guardrails already forbid vendoring base-JKA assets ("Never vendor base-JKA assets; CC0/generated or user-scanned only") and the pack-readiness model classifies face textures as "bundled CC0 (ships), base-game (install-only), sky, system, or unknown" — repo file `skills/embeemap/SKILL.md` in `D:\EmBeeMap\EmBeeMap`.

### Inferences
- Safe-to-bundle tier: (1) CC0 / public-domain dedications, (2) original generated content released as CC0, (3) MIT/Apache-2.0/BSD-licensed code-like assets (shaders as text, scripts, tools) with license text preserved. CC-BY is a conditional second tier: bundlable only once the editor/packer carries attribution (credits file + in-pack license text + source URL) through to distributed .pk3s.
- Must-stay-user-loaded tier: any NC, ND, or SA-licensed content (commercial-use ambiguity, no-remix rule, and copyleft contagion into .pk3s respectively); base-JKA/MBII install content (proprietary, reference-only); anything sourced from ModDB/forum/unofficial mirrors unless the individual upload states a clear permissive license (platform ToS do not grant one); assets with unknown authorship or "free for personal use" style blurbs.
- SA deserves special caution: bundling a BY-SA texture into a map .pk3 arguably creates an adaptation whose distribution would carry ShareAlike obligations to recipients — incompatible with EmBeeMap's "ships with nothing unknown, no strings attached" pack model. Conservative default (per assignment): user-load, never bundle.
- NC is ambiguous even for free editors: a map .pk3 distributed to a server community or bundled with a paid product could be read as commercial advantage; since the test is use-based, not user-based, EmBeeMap cannot clear it on users' behalf.

### Gaps
- No citable ruling was found on whether a compiled game .pk3 containing CC BY-SA textures constitutes an "Adapted Material" triggering ShareAlike on the whole pack; treat as unresolved and conservative.
- Whether Apache-2.0's patent grant/termination language matters for art assets (vs code) was not researched; bundling recommendation above limits Apache/BSD/MIT to code-like assets (shaders, scripts) partly for this reason.

## What provenance record should each bundled asset have?

### Takeaway
Every bundled asset needs a CREDITS.md entry plus a deterministic reproduce script: author, source URL, retrieved version/date, license text, file hashes, and the transform applied — mirroring the existing Kenney entry and fetch script.

### Cited Findings
- CC BY 4.0 compliance hinges on retaining creator ID, copyright notice, license notice, warranty disclaimer, source URI, and modification history — [CC BY 4.0 Legal Code §3(a)](https://creativecommons.org/licenses/by/4.0/legalcode.en); best practice is the TASL checklist (Title, Author, Source, License) with links — [CC attribution practices](https://wiki.creativecommons.org/Recommended_practices_for_attribution).
- EmBeeMap's Kenney entry records: author (Kenney), pack page URL, license name + URL, retrieval mirror + archive name/size, in-archive license confirmation, exact file mapping with pixel-integrity note ("pixels unmodified, filenames changed to map roles"), and a reproduce command — repo file `CREDITS.md` in `D:\EmBeeMap\EmBeeMap`.
- EmBeeMap's fetch script pins the upstream layout (`PNG/<Color>/texture_<NN>.png`), the color/role subset, byte-exact copy semantics, and fails loudly on missing members — repo file `scripts/fetch_kenney.py` in `D:\EmBeeMap\EmBeeMap`.
- The starter pack entry records generator script, Pillow version, output paths, and its own CC0 release — repo file `CREDITS.md` in `D:\EmBeeMap\EmBeeMap`; the generator seeds its RNG (`random.Random(1234 + i)`) for determinism — repo file `scripts/gen_starter_textures.py` in `D:\EmBeeMap\EmBeeMap`.
- ModDB places provenance burden on the uploader ("You agree to keep all records necessary to establish that your Content does not violate any requirements") and disclaims accuracy guarantees for hosted content — [ModDB Terms of Use](https://www.moddb.com/terms-of-use); therefore a mirror URL alone is not provenance.

### Inferences
- Minimum provenance record per bundled addition (extend the existing CREDITS.md pattern): author + source page URL; retrieved version/date (pack version, archive filename, byte size); license name + version + URL plus where the license text lives (in-archive `License.txt` or vendored copy); SHA-256 of the upstream archive and of each vendored file; explicit transform log (rename/resize/reformat/convert, "pixels unmodified" where true); reproduce script + tool versions (e.g. Pillow 12.0.0); resulting in-repo paths and index keys (`textures/kenney/*` style).
- For generated assets: seed, generator version, and output spec (dimensions, format, quality) so outputs are byte-reproducible; release statement (CC0) in the same entry.
- For CC-BY additions (if ever accepted): additionally store the TASL+ block (title, author, source link, license link, modification note) in a machine-readable form so the packer can inject attribution into distributed .pk3s (e.g. `credits.txt` + license copy), since the editor currently has no attribution-carry mechanism.

### Gaps
- No repo-side hash manifest exists yet (sizes are recorded, hashes are not); the hash-field recommendation is inferred best practice, not an observed EmBeeMap requirement.
- I found no reliable source on a standard machine-readable game-asset provenance schema (SPDX covers software bills of materials, not texture packs); a small local convention (CREDITS.md + script) remains the pragmatic choice.

## What technical gates matter before bundling?

### Takeaway
Engine-legibility gates dominate: JPG-or-TGA format (never PNG for the shipped bytes), power-of-two dimensions, seamless tiling, map-namespaced paths, shader/editorImage needs, model scale/material paths, file size, and collision-free naming.

### Cited Findings
- The Q3/id-Tech-3 toolchain consumes "24 bit MS Windows compatible Targa (.tga) or JPEG (.jpg)"; JPEG saves memory but loses detail and "cannot be used for textures requiring an alpha channel," which must be 32-bit TGA — [Q3Map2 Shader Manual: Texture Creation](https://q3map2.robotrenegade.com/docs/shader_manual/texture-creation.html).
- Stage shaders reference "a 24 or 32-bit TGA or JPG file" per stage (`$lightmap`, `$whiteimage` excepted) — [Q3Map2 Shader Manual: Stage Directives](https://q3map2.robotrenegade.com/docs/shader_manual/stage-directives.html).
- EmBeeMap implements exactly this split: PNGs are editor preview/paint sources while the packer ships JPG siblings ("JKA resolves shader -> .tga/.jpg, never .png") — repo files `src/lib/assets.ts`, `src/lib/builtinTextures.ts`, `scripts/fetch_kenney.py` in `D:\EmBeeMap\EmBeeMap`.
- Size textures in powers of two (8×8, 16×16, 32×32, …); non-square is acceptable (e.g. 32×256) — [Q3Map2 Shader Manual: Texture Creation](https://q3map2.robotrenegade.com/docs/shader_manual/texture-creation.html); legacy OpenGL/hardware interpolates or resizes non-power-of-two textures at load — [Power-of-2-sized textures note](https://sgq3-mapping.blogspot.com/2008/12/power-of-2-sized-textures.html); [Quake III Arena Shader Manual §9](https://heppler.com/shader/shader/section9.htm).
- Very large textures are possible but "some video cards compress textures larger than 256x256 pixels"; muted mid-value colors and non-busy patterns read better at distance — [Q3Map2 Shader Manual: Texture Creation](https://q3map2.robotrenegade.com/docs/shader_manual/texture-creation.html).
- Map/mod makers should use per-map directory and shader-script names (`textures/[mymap]`, `[mymap].shader`) and avoid id's names to prevent overwrites — [Q3Map2 Shader Manual: Texture Creation](https://q3map2.robotrenegade.com/docs/shader_manual/texture-creation.html); the editor looks for assets along project paths and packs them with paths preserved into the .pk3 — same source.
- The engine/filesystem expects textures under `textures/` (plus `gfx/`, `models/` image prefixes in EmBeeMap's index) in .jpg/.png/.tga, with shaders in `scripts/*.shader` — [JKHub Filesystem wiki](https://jkhub.org/wiki/Filesystem); EmBeeMap indexes `textures/`, `gfx/`, `models/` image prefixes and `scripts/*.shader` — repo file `src/lib/assets.ts`.
- EmBeeMap's starter generator outputs seamless 256×256 tiles (wrapped speckle/blotch drawing so edges tile) with JPG quality 90 — repo file `scripts/gen_starter_textures.py`.
- EmBeeMap's thumbnail/preference logic prefers `.jpg` over `.png` over `.tga`, and decodes TGA in-code since browsers cannot display it — repo file `src/lib/assets.ts` (`preferEntry`, `getThumbnailUrl`).
- Use `qer_editorimage` (editorImage) to conserve memory when multiple shader variants share art — [Q3Map2 Shader Manual: Texture Creation](https://q3map2.robotrenegade.com/docs/shader_manual/texture-creation.html); EmBeeMap's thumbnails resolve `shader.editorImage` first — repo file `src/lib/assets.ts`.

### Inferences
- Bundling checklist (technical), in gate order: (1) format pair — PNG preview + JPG ship copy at quality ~90, or TGA where alpha/shader stages need it; (2) dimensions power-of-two, non-square allowed, prefer ≤512px with 256px default; (3) seamless tiling verified (wrapped-draw or offset test); (4) namespaced paths (`textures/embeemap_<pack>/…`, never colliding with `textures/common/*`, `textures/system/*`, or id/JKA names); (5) index-safe (key normalizes, no case-collisions, thumbnail resolves); (6) shader needs declared (plain texture vs `.shader` + editorImage); (7) models — not yet bundled — would additionally need format/scale/material-path checks (see Gaps); (8) size budget recorded (Kenney subset ~114 KB, starter pack bytes printed by generator); (9) pack-readiness classification confirmed as bundled-CC0, not base-game/unknown.
- JPG-vs-TGA is the highest-impact gate: shipping PNG bytes would silently break in-game resolution, which is why EmBeeMap vendors both and packs only the JPG — keep this dual-artifact rule for every future texture addition.
- Naming collisions are a correctness gate, not cosmetics: same-path assets in different .pk3s overwrite by load order, so the per-pack namespace rule from the Q3 manual should be enforced by review, not convention alone.

### Gaps
- Model-format gates (MD3/GLM scale, skeleton, material/image path conventions for JKA/MBII) were out of scope for the fetched sources; EmBeeMap currently bundles no models, so no repo precedent exists. Any model addition needs a dedicated technical pass.
- No citable current ceiling for total bundled size or per-texture resolution was found; the 256px/quality-90 convention is inherited from repo practice, not an engine mandate.

## What editor UX pattern best supports curated packs plus user-scanned roots without becoming an asset redistributor?

### Takeaway
Keep the current three-layer pattern — always-indexed curated CC0 packs, explicitly user-attached scan roots (.pk3/GameData), and pack-readiness classification with warnings — and extend it with per-texture license badges and a user-supplied "My Assets" lane rather than any in-editor downloading of third-party content.

### Cited Findings
- EmBeeMap always indexes the built-in starter + Kenney packs ("Always indexed — painting works with zero scans") via a `builtin:starter` root, separately from Tauri-scanned GameData dirs and web-picked .pk3s — repo file `src/lib/assets.ts` in `D:\EmBeeMap\EmBeeMap`.
- Pack readiness "runs the real pack assembler dry and classifies every face texture — bundled CC0 (ships), base-game (install-only), sky, system, or unknown (ships with nothing)"; preset gaps and blocking errors surface as validation warnings (E13/E16/E17), never silently dropped — repo files `skills/embeemap/SKILL.md`, `src/lib/assets.ts` (`resolvePresetFiles`) in `D:\EmBeeMap\EmBeeMap`.
- Base-game paths are "reference-only"; custom textures go in Pack Extras (`mymap/*`); generated skies derive at pack time into `scripts/*.shader` + six `env/` faces — repo file `skills/embeemap/SKILL.md`.
- The scan UX is explicit and user-driven: Tauri "user picks a GameData/base dir → Rust scans .pk3 central directories, reads files on demand"; web "user picks .pk3 files" — repo file `src/lib/assets.ts`.
- ModDB-style hosting is disclaimed as third-party/unverified content where "installation of downloadable Content can affect existing games" and all content "is the sole responsibility of the person who originated such Content" — [ModDB Terms of Use](https://www.moddb.com/terms-of-use); an editor that auto-fetches such content would inherit its provenance risk.

### Inferences
- Recommended UX (all consistent with existing architecture): (a) curated lane — versioned CC0 packs, always indexed, visually badged "Bundled CC0 · ships in .pk3"; (b) user lane — "Scan GameData / Attach .pk3 / Pack Extras" roots, badged by classification "Base-game · install-only, never packed" vs "User .pk3 · must redistribute yourself" vs "Unknown · ships with nothing"; (c) readiness gate — `pack-readiness` stays the single pre-publish verdict, with E13/E16/E17 warnings blocking only on errors, and a license column added to its report.
- Do not add in-editor browsing/downloading of third-party packs: it turns EmBeeMap into a redistributor (with attribution and license-compat duties per pack) and repeats the ModDB provenance problem inside the tool. The existing `fetch_kenney.py`-style reproduce scripts (user runs, bytes verified) are the safer distribution pattern for any future curated pack.
- Smallest effective additions: license badge in texture search hits (reuse `assetIndex` refs → rootId → pack license), a "why isn't this packed?" explainer linked from readiness warnings, and a Pack Extras affordance that reminds users they — not EmBeeMap — are the distributor of user-loaded bytes.

### Gaps
- I found no citable UX study on editor asset-license communication specific to modding tools; the recommendation is synthesized from the license constraints and the existing EmBeeMap architecture rather than from external UX evidence.
