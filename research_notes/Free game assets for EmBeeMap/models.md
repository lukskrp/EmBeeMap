# Free-to-Use 3D Model and Prop Sources for EmBeeMap

## Which model libraries are explicitly CC0/public-domain or similarly permissive for redistribution inside a game mod .pk3?

### Takeaway
Quaternius, Kenney 3D packs, Poly Haven models, and cgbookcase textures are all explicitly CC0 1.0 and allow redistribution inside a .pk3 without attribution; these are the only safe sources for bundled-by-default content.

### Cited Findings
- Quaternius library is described as "hundreds of free Low Poly 3D Models, using the CC0 License" — [Source](https://quaternius.com/)
- Quaternius packs state "Free to use in personal, educational and commercial projects (CC0 License)" — [Source](https://quaternius.com/packs/universalanimationlibrary.html)
- Kenney support page states "all game assets on the asset pages are public domain licensed (CC0). You're free to use them, even in commercial projects" — [Source](https://kenney.nl/support)
- Kenney itch.io pages state "License: CC0 1.0 Universal. You're allowed to use these game assets in any project including commercial ones. There's no need to ask" — [Source](https://kenney-assets.itch.io/1-bit-platformer-pack)
- Poly Haven states "We release all our assets under the CC0 license (essentially copyright-free in jurisdictions that support it) which allows you to do whatever you" want — [Source](https://docs.polyhaven.com/en/faq)
- Poly Haven license page states "Our assets are all licensed as CC0" and "You can use our assets for any purpose, including commercial work", "You do not need to give credit", and "You can redistribute them, share them around, include them when sharing your own work, or even in a product you sell" — [Source](https://polyhaven.com/license)
- Poly Haven front page states "Browse Models 100% Free Not just free, but CC0, meaning you can use them for absolutely any purpose without restrictions. No paywalls or signup required" — [Source](https://polyhaven.com/)
- Poly Haven requires contributed assets be "100% your own original work" and by sending it "you will be releasing it under the CC0 license, forfeiting your copyright" — [Source](https://polyhaven.com/contribute)
- cgbookcase license page states "You can use them commercially as well as non-commercially. The textures are licensed as CC0, which means you can use them for any purpose" — [Source](https://cgbookcase.com/license)
- cgbookcase textures page states "The textures are published under the CC0 1.0 license, which means you can use them for free without giving credit" — [Source](https://cgbookcase.com/textures)
- Kenney Nature Kit is documented as "330 CC0 nature props" with "License Creative Commons CC0" re-verified at source on 2026-11-18 — [Source](https://github.com/TMHSDigital/Free-Game-Dev-Assets/blob/main/catalog/3d/kenney-nature-kit.md)
- Kenney Nature Kit contains "329 low poly 3D models for outdoor scenes, from trees with autumn and dark variants, rocks, cliffs, paths and rivers to crops, fences, bridges, tents and campfires" — [Source](https://tyrbo.ai/free-game-assets/kenney-nature-kit)
- Full Kenney 3D library mirrored for tooling contains "4,812 glTF-binary models across 49 kits" under CC0 — [Source](https://github.com/shorepine/kenney)

### Inferences
- Only CC0 sources should be bundled by default in EmBeeMap .pk3s, because CC0 explicitly permits redistribution and commercial use with no attribution or share-alike encumbrance.
- Quaternius (stylized low-poly, game-ready counts) and Kenney (modular kits, glTF source) are the most practical bundled defaults; Poly Haven models are higher-fidelity and fewer are game-budget, so selective low-poly picks are better; cgbookcase is textures-only and complements models rather than supplying props.

### Gaps
- I found no reliable source confirming that every file inside the Kenney All-in-1 bundle carries an included per-file license text; the site-level CC0 statement is clear but per-pack license.txt verification for the exact packs chosen still needs a download check.
- I found no reliable source on Poly Haven's per-model triangle counts from the license pages; polygon suitability must be checked per-model download.

## Which popular free model licenses are NOT safe to bundle by default?

### Takeaway
Sketchfab Standard, TurboSquid royalty-free, and common OpenGameArt CC-BY-NC / CC-BY-SA / GPL variants are not safe to bundle by default because they forbid standalone redistribution, forbid commercial use, or impose copyleft/attribution chains; Star Wars-derived JKHub/ModDB models add third-party IP risk.

### Cited Findings
- Sketchfab Standard License prohibits users from "sell, license, distribute or otherwise make available the Licensed Material as a stand-alone file (or group of files)" — [Source](https://sketchfab.com/licenses)
- Sketchfab Standard License prohibits distributing "the Licensee Work if (i) it is so similar to the original Licensed Material incorporated therein that the Licensee Work cannot qualify as an original work of authorship or (ii) the primary value of the Licensed Work lies with the Licensed Material itself" — [Source](https://sketchfab.com/licenses)
- Sketchfab distinguishes Editorial assets which "cannot be used for any commercial or promotional use" and "can be used in only works that comment on or criticize the subject matter" — [Source](https://sketchfab.com/licenses)
- Sketchfab free models vary by license including "CC Attribution-NonCommercial: Author must be credited. No commercial use" and Standard license variants — [Source](https://tmhsdigital.github.io/Free-Game-Dev-Assets/entry/sketchfab)
- TurboSquid free models "use TurboSquid's royalty-free model licence (no credit needed, no redistribution), but items labelled Editorial can't be used commercially" — [Source](https://designblocs.com/resources/source/turbosquid)
- TurboSquid Royalty Free License FAQ notes users must clear third-party IP: "To use another party's IP for other uses, you must establish whether you need to clear rights with the party outside of TurboSquid" — [Source](https://turbosquid.com/help/en/articles/9937423-royalty-free-license-faq)
- OpenGameArt hosts "game art under Creative Commons and GPL/LGPL licenses" not only CC0 — [Source](https://wiki.creativecommons.org/OpenGameArt)
- OpenGameArt FAQ notes GPL licenses "were written with source code in mind, and are included on OGA for compatibility with projects that use GPL licenses" — [Source](https://opengameart.org/content/faq)
- OpenGameArt forum discussion notes "both CC-BY-SA and GPL licenses are problematic to use in a close-sourced commercial game" — [Source](https://opengameart.org/forumtopic/cc-by-sa-for-commercial-games)
- OpenGameArt forum notes "Using GPL licensed artwork requires you to release your game under GPL too, which is a problem if it's supposed to be commercial" — [Source](https://opengameart.org/forumtopic/opengameart-in-paid-game)

### Inferences
- Sketchfab Standard and TurboSquid royalty-free are designed for incorporation into a rendered game, not for re-shipping raw .md3/.glm in an editable .pk3 where users can extract standalone files; bundling them by default risks violating the no-standalone-file clause.
- CC-BY-NC / CC-BY-ND must never be bundled; CC-BY and CC-BY-SA / OGA-BY / GPL require per-file attribution tracking and, for SA/GPL, copyleft analysis of the .pk3 as a derivative — acceptable only as user-loaded opt-in, never as silent defaults.
- JKHub/ModDB Star Wars models frequently reuse LucasArts/restricted likenesses (characters, ships, sabers); even when a readme claims "free," the underlying IP is not the author's to license, so treat as user-loaded/scanned only with license-warning UI.

### Gaps
- I could not directly fetch OpenGameArt's current license filter definitions (403 on fetch); reliance is on search-indexed FAQ/forum snippets and the CC wiki summary, so exact OGA-BY 3.0/4.0 text should be re-verified in-app before quoting to users.
- I found no reliable single source quantifying AI-generated or scan-derived rights risk for Sketchfab/TurboSquid free models; the risk is inferred from marketplace terms placing IP clearance on the licensee.

## What JKA-specific model constraints matter (polygon budget, MD3 vs GLM vs ASE, skins and shader paths, scale)?

### Takeaway
For JKA mapping, misc_model-style decor should be MD3 (or ASE for static geometry only), low-poly with .jpg/.tga skins on base-relative paths, real-world scale in the modelling tool, and brush-based collision — GLM is for Ghoul2 characters, not props.

### Cited Findings
- JKA wiki entity definition: "misc_model Allows placement of a md3 (or .ase) model. Is converted into bsp" — [Source](https://jkhub.org/wiki/Entity)
- Tutorial guidance: "Misc_model is the ONLY entity that can use ASE models. Everything else requires an MD3 model. This includes the model2 key on func_ entities" — [Source](https://jkhub.org/tutorials/modeling/making-ase-models-with-gtkradiant-r173)
- MD3 format limits are "MD3_MAX_SURFACES 32 per model" and per-surface "MD3_MAX_VERTS 4096 and MD3_MAX_TRIANGLES 8192", with "Quake III's own renderer is stricter" — [Source](https://fileformats.org/3d/game-model/md3/header)
- Per-surface table states "Vertices in each frame, at most 4096 (1000 in Quake III's renderer)" and "Triangles, at most 8192 (2000 in Quake III's renderer)" — [Source](https://fileformats.org/3d/game-model/md3/surfaces)
- ioquake3 header defines "MD3_MAX_TRIANGLES 8192 // per surface", "MD3_MAX_VERTS 4096 // per surface", "MD3_MAX_SHADERS 256 // per surface", "MD3_MAX_FRAMES 1024" — [Source](https://github.com/ioquake/ioq3/blob/8d2c2b42/code/qcommon/qfiles.h)
- JKA loads "Compiled GLM and MD3 models ... through the Ghoul2 subsystem. Models are referenced by path within PK3 archives or the base directory" — [Source](https://deepwiki.com/ps1337/jka-multihack/3.1-3d-model-pipeline)
- Blender JKA tooling supports "import and export 3D models from Jedi Academy and Jedi Outcast (Ghoul2 GLM, MD3, etc.)" — [Source](https://jkhub.org/files/category/75-utilities?sortby=file_updated&sortdirection=desc)
- Mapping advice notes to add "a physics_clip brush at the place where the model is (depending on the complexity of the model, it'll take more/less brushes)" because models are visual — [Source](https://forums.massassi.net/Editing_Forums/Jedi_Outcast_and_Jedi_Academy_Editing_Forum/thread_22779_page_1.html)

### Inferences
- Practical budget is well below format maximums: aim ~300–1500 tris per small prop, ~2000–5000 for hero pieces, matching Quaternius/Kenney low-poly counts; Poly Haven photogrammetry models usually need decimation before MD3 export.
- Pipeline implication for EmBeeMap: ingest modern CC0 glTF/FBX/PNG, then convert on export to MD3 + TGA/JPG with JKA base-relative shader paths; ASE is useful only for static non-animated misc_model geometry; GLM should be reserved for skeletal characters, not decor.
- Scale handling matters: model at real JKA units in Blender and avoid rescaling in the editor where possible, since advice notes to "scale the model using the misc_model entity, rather than scaling it in modelling software" is contested and rescaling affects lighting/clip alignment.

### Gaps
- I found no single authoritative JKA-era polycount guideline from Raven/RTM docs via search; budgets above are inferred from MD3 limits and low-poly pack practice, not an official spec.
- Exact JKA skin-path resolution (models/map_objects/... + .shader _remap behavior) was visible only in snippets (e.g. _remap examples) and needs in-engine verification; JKHub wiki fetch returned 403.

## Which 3-6 specific prop packs are strongest candidates for bundled defaults vs user-loaded only, with URLs and license evidence?

### Takeaway
Bundle Kenney Nature Kit, Kenney Sci-Fi/space kits, and Quaternius Stylized Nature + Sci-Fi kits as defaults (all CC0, low-poly, JKA-friendly); keep Poly Haven individual models and any OpenGameArt/Sketchfab/JKHub finds as user-loaded only with per-file license checks.

### Cited Findings
- Kenney Nature Kit: 329–330 CC0 low-poly outdoor models (trees, rocks, cliffs, fences, bridges, tents, campfires), CC0 1.0 — [Source](https://github.com/TMHSDigital/Free-Game-Dev-Assets/blob/main/catalog/3d/kenney-nature-kit.md); pack contents described — [Source](https://tyrbo.ai/free-game-assets/kenney-nature-kit)
- Kenney asset terms covering all asset pages including Nature Kit: "public domain licensed (CC0). You're free to use them, even in commercial projects" — [Source](https://kenney.nl/support)
- Quaternius Ultimate Stylized Nature Pack: "Nature, Textured" low-poly nature set, part of CC0 library — [Source](https://quaternius.com/); library CC0 statement — [Source](https://quaternius.com/packs/universalanimationlibrary.html)
- Quaternius Modular Sci-Fi Megakit / Sci-Fi Essentials Kit / Ultimate Spaceships Pack: "Alien, Environment", "Guns, Enemies", "Sci-Fi, Futuristic, Spaceships" sets relevant to JKA sci-fi maps — [Source](https://quaternius.com/)
- Quaternius Fantasy Props MegaKit / Medieval Village MegaKit: "Furniture, Weapons" and "Modular, Environment" sets useful for generic decor but stylistically less Star Wars — [Source](https://quaternius.com/)
- Poly Haven models: individually CC0 with redistribution allowed ("You can redistribute them ... even in a product you sell") but high-poly/photogrammetry and must be vetted per model — [Source](https://polyhaven.com/license)
- cgbookcase textures: CC0 PBR sets that pair with low-poly MD3s for JKA skins/shaders — [Source](https://cgbookcase.com/textures); commercial + non-commercial allowed — [Source](https://cgbookcase.com/license)

### Inferences
- Bundled-by-default shortlist (3–4): (1) Kenney Nature Kit for rocks/trees/fences; (2) Kenney Modular Sci-Fi / space-kit equivalent for crates/panels; (3) Quaternius Stylized Nature MegaKit as alternate organic set; (4) Quaternius Sci-Fi Essentials / Modular Sci-Fi Megakit for JKA-appropriate tech props. All are CC0, low-poly, and convert cleanly glTF→MD3.
- User-loaded only: (5) curated Poly Haven low-poly models (per-model decimation + shader-path fixup required); (6) any OpenGameArt CC-BY/CC-BY-SA, Sketchfab CC0-only filtered, or JKHub/ModDB Star Wars props — require per-file author/readme/license-field verification and a user-accepts-risk prompt, never silent bundling.
- EmBeeMap should store license SPDX + source URL per bundled model and surface non-CC0 warnings in the models/ scanner, since ModDB/JKHub per-file licenses vary.

### Gaps
- Exact Kenney pack URLs for the sci-fi sets were not re-fetched (kenney.nl asset subpages returned no-content on fetch); pack names are confirmed via the CC0 library but final bundled file list needs a direct download audit.
- I found no pre-converted JKA-ready (.md3 + .shader) versions of these CC0 packs from an authoritative source; conversion (glTF→MD3, PNG→TGA/JPG, shader authoring) is still required work.
