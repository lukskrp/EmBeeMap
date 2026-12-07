# Free Textures for EmBeeMap

## Which texture/site libraries are explicitly CC0/public-domain or similarly permissive for redistribution, including inside a game mod .pk3?

### Takeaway
ambientCG, Poly Haven, TextureCan, cgbookcase, ShareTextures, and Kenney all publish their libraries under CC0, and ambientCG/Poly Haven/TextureCan explicitly state redistribution inside commercial projects is allowed — making them the safest pool for EmBeeMap bundled defaults or pk3 packing.

### Cited Findings
- All ambientCG assets are "provided under the Creative Commons CC0 1.0 Universal License", covering downloadable files and preview renders, and users "can include the raw files in your project, for example a video game" — [Source](https://docs.ambientcg.com/license/)
- ambientCG's CC0 grant covers copy, modify, distribute and perform "even for commercial purposes, all without asking permission" — [Source](https://docs.ambientcg.com/license/)
- All Poly Haven assets (HDRIs, textures, 3D models) "are all licensed as CC0, which is effectively Public Domain even in jurisdictions that do not support the Public Domain" — [Source](https://polyhaven.com/license)
- Poly Haven states "You can redistribute them, share them around, include them when sharing your own work, or even in a product you sell" with no attribution required — [Source](https://polyhaven.com/license)
- Poly Haven assets are original staff work or work artists "willingly and directly donate/sell" to Poly Haven, which reduces (but does not eliminate) third-party provenance risk — [Source](https://polyhaven.com/license)
- All TextureCan PBR textures, graphics and photos "are under the Creative Commons CC0 1.0 Universe License", are royalty-free for any purpose including commercial use, require no credit, and "are allowed to be redistributed together with your projects and 3D assets" — [Source](https://www.texturecan.com/terms/)
- TextureCan's disclaimer places responsibility on the user where "brand names, logos and copyrighted graphics appear in the materials" not to infringe those rights — [Source](https://www.texturecan.com/terms/)
- cgbookcase offers "PBR Textures, free for any purpose" with "100% free, no restrictions" — [Source](https://www.cgbookcase.com/)
- cgbookcase textures "are published under the CC0 1.0 license" — [Source](https://www.cgbookcase.com/textures)
- The cgbookcase creator states "All the textures are licensed as CC0, which means you can do anything with them... commercial as well as non-commercial projects" — [Source](https://www.patreon.com/cw/cgbookcase)
- ShareTextures publishes high-quality seamless PBR textures "under CC0 license" for commercial and personal use — [Source](https://www.sharetextures.com/textures/fabric/fabric_120)
- All Kenney game assets on the asset pages are "public domain licensed (CC0)" and "free to use them, even in commercial projects"; full details are in the per-pack license file — [Source](https://kenney.nl/support)
- Kenney requires no attribution ("mention 'Kenney'" is optional support) and reserves only the Kenney logo itself — [Source](https://kenney.nl/support)
- A 2026 roundup notes "Poly Haven, AmbientCG, and TextureCan lead the CC0 texture space in 2026 with 8K PBR maps free for commercial design and 3D rendering work" — [Source](https://texturex.com/best-free-texture-websites-2026)

### Inferences
- Poly Haven's explicit "redistribute... in a product you sell" language and TextureCan's "redistributed together with your projects" language are the strongest direct evidence for packing textures inside a redistributed GameData .pk3, since a .pk3 is a zip redistributed to players — grounded in [Source](https://polyhaven.com/license) and [Source](https://www.texturecan.com/terms/)
- Kenney is the lowest-friction bundled default because EmBeeMap already ships it and each pack carries its own license file, simplifying provenance tracking — grounded in [Source](https://kenney.nl/support)
- TextureCan's trademark disclaimer means a curation pass should exclude textures with visible brand names/logos before bundling — grounded in [Source](https://www.texturecan.com/terms/)

### Gaps
- I could not verify exact texture counts or current per-texture resolution ceilings (e.g., 8K claims) from primary pages during this pass; counts should be confirmed at download time.
- I found no primary-page statement from ShareTextures or cgbookcase explicitly using the word "redistribute" the way Poly Haven/TextureCan do; CC0 permits it, but the explicit confirmation is missing.

## Which popular free texture licenses are NOT safe to bundle by default?

### Takeaway
Anything labeled noncommercial (CC BY-NC variants), no-derivatives (CC BY-ND), share-alike/copyleft without a compliance plan (CC BY-SA, OGA-BY, GPL), or "free download" with no license statement must stay user-loaded/scanned only — OpenGameArt's per-file mixed licensing and ModDB's per-file variability are the two biggest bundling traps.

### Cited Findings
- OpenGameArt submissions carry per-submission licenses and its FAQ warns to use GPL-family licenses "only if it is already part of a project that uses a GPL license and/or you have read the full license" — [Source](https://opengameart.org/content/faq)
- OpenGameArt hosts CC0, CC-BY, CC-BY-SA, OGA-BY, and GPL options with "different obligations even though commercial use can be permitted", so the site as a whole cannot be treated as CC0 — [Source](https://app.cinevva.com/guides/game-asset-licenses)
- Under CC BY, commercial game use is permitted but requires attribution, a license link, identification of changes, and preservation of notices — [Source](https://app.cinevva.com/guides/game-asset-licenses)
- CC0 imposes no attribution duty ("credit is optional") while CC-BY-family licenses do, which is why only CC0 is zero-overhead for default bundling — [Source](https://app.cinevva.com/guides/game-asset-licenses)
- OpenGameArt maintains a dedicated CC0 collection with an auto-generated credits file, implying non-CC0 items on the same site need individual handling — [Source](https://opengameart.org/content/cc0-resources)
- ModDB distribution licensing is per-mod/per-file (its news section treats "mod's distribution license" as something declared per release with a LICENSE file kept in the release), so no site-wide grant can be assumed — [Source](https://www.moddb.com/news/license1)
- ModDB's own guidance frames reuse as a "Credits and Permission" question, i.e., permission must be checked per asset rather than assumed — [Source](https://www.moddb.com/news/credits-and-permission)

### Inferences
- CC BY-SA / OGA-BY / GPL textures are unsafe as silent bundled defaults because share-alike/copyleft terms can attach conditions to the .pk3 or the map that EmBeeMap cannot satisfy automatically; they are acceptable only as user-loaded references where the mapper accepts the license — grounded in [Source](https://opengameart.org/content/faq) and [Source](https://app.cinevva.com/guides/game-asset-licenses)
- CC BY-NC and CC BY-ND labeled packs (common on portfolio/marketplace "free" pages) must be excluded from defaults entirely: NC bars distribution inside a released mod and ND bars the resizing/format conversion JKA work requires — stated as inference because no single primary page was verified for these variants in this pass.
- JKA/MB2 community packs on ModDB and NexusMods (including AI-upscaled base-texture packs) must be treated as user-loaded only unless the file page plus bundled readme jointly show a permissive grant, since many reuse LucasArts-derived content — see Gaps.

### Gaps
- I did not verify any single ModDB file page's license field or readme during this pass, so I cannot name a ModDB pack as bundle-safe; per-file verification is still required.
- I found no reliable primary source in this pass stating the exact copyright status of AI-upscaled Jedi Academy base textures (e.g., the 11GB "2019 Edition" style packs); bundling those risks redistributing LucasArts-derived content.
- CC BY-NC / CC BY-ND specifics were not re-verified against current Creative Commons deed pages in this pass; the report writer should cite the current CC deeds directly if those variants are named.

## What Star Wars/Jedi Academy-specific texture constraints matter?

### Takeaway
JKA only reliably loads power-of-two JPG/TGA images through .pk3-referenced paths with .shader scripts, so every CC0 source above needs downscaling, tiling checks, and JPG/TGA-plus-shader conversion before it is GameData-ready — and Poly Haven HDRIs additionally need conversion to JKA skybox images.

### Cited Findings
- JKA/JK2 "only support textures with dimensions (width/height) which are powers of two such as 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, etc." — [Source](https://jkhub.org/wiki/Texture)
- Textures in mapping "are usually in the .jpg format, which is used for a majority of textures like metal, bricks, dirt, sand and other solid and non-solid materials" — [Source](https://jkhub.org/wiki/.jpg)
- "jpg and tga both work fine" in JKA, but resolution/setup mistakes cause most in-game texture failures — [Source](https://jkhub.org/forums/topic/3006-textures-shaders-not-rendering/)
- Community mapping guidance states "all textures must be sized in powers of 2 ie: 16x16 1024x1024 and any combo" with ".tga form and notepad" sufficient for basics — [Source](https://forums.massassi.net/Editing_Forums/Jedi_Outcast_and_Jedi_Academy_Editing_Forum/thread_21933_page_1.html)
- Poly Haven's texture library is described as "photoscanned seamless PBR materials, at least 8k", i.e., far above JKA-friendly sizes and requiring downsampling — [Source](https://polyhaven.com/)
- Poly Haven's HDRI library offers "16k+ resolution" environments — a format JKA-era engines consume only after conversion to skybox image sets — [Source](https://polyhaven.com/hdris)

### Inferences
- EmBeeMap's bundling pipeline should standardize on 512 or 1024px power-of-two JPGs (TGA only where alpha/shader effects need it) even though sources offer 4K–16K, to respect JKA limits and .pk3 size — grounded in [Source](https://jkhub.org/wiki/Texture) and [Source](https://polyhaven.com/)
- Only seamless/tiling textures should be bundled as wall/ground defaults; non-tiling CC0 photos need cropping/tile-processing first — grounded in the seamlessness emphasis at [Source](https://www.sharetextures.com/textures/fabric/fabric_120) and [Source](https://polyhaven.com/)
- Normal/roughness/AO maps from PBR sets have no direct JKA consumer; the diffuse/albedo plus a hand-written .shader (surfaceparms, sky, blend, glow) is the shippable unit — stated as inference; see Gaps for the missing shader-manual citation.

### Gaps
- The JKHub wiki fetch returned HTTP 403 in this pass, so power-of-two/JPG claims rest on search-result snippets from [Source](https://jkhub.org/wiki/Texture); the report writer should re-verify against the live wiki or the Raven shader manual.
- I found no citable primary source in this pass for JKA skybox conventions (six-sided sky images referenced by a sky shader) or q3map2 shader keywords; that section needs the shader manual or a JKHub sky tutorial.
- Exact JKA engine上限 (max texture dimension, JPG quality pitfalls, TGA alpha conventions) was not verified against a primary manual in this pass.

## Which 3-6 specific texture/sky packs are strongest candidates for bundled defaults vs user-loaded only?

### Takeaway
Bundle Kenney Prototype, a small curated ambientCG set, a small Poly Haven diffuse set, and optionally TextureCan/cgbookcase starters (all CC0 with redistribution evidence); keep OpenGameArt mixed-license files and all ModDB/Nexus JKA community packs as user-loaded/scanned only.

### Cited Findings
- Kenney's full asset library sits behind browsable asset pages with per-pack downloads and an "All-in-1" bundle option — [Source](https://kenney.nl/assets)
- Kenney assets on those pages are CC0 with no attribution duty, matching EmBeeMap's existing prototype-texture default — [Source](https://kenney.nl/support)
- ambientCG offers "2000+ PBR Materials, HDRIs and more for free under the Public Domain license" with short stable per-asset URLs (e.g., https://ambientcg.com/a/PavingStones036 pattern) suitable for a provenance list — [Source](https://ambientcg.com/)
- Poly Haven hosts hundreds of free HDRI environments "ready to use for any purpose" with "No login required" — [Source](https://polyhaven.com/hdris)
- Poly Haven textures are "photoscanned seamless PBR materials, at least 8k", i.e., good tiling sources once downsampled to JKA sizes — [Source](https://polyhaven.com/)
- TextureCan's library is organized by game-ready categories (Bricks, Concrete, Metal, Rock, Tiles, Wood, Ground) with "650+ Free PBR Textures (CC0 Textures)" — [Source](https://www.texturecan.com/)
- OpenGameArt's safely bundlable subset is its CC0 collection page, not the site at large — [Source](https://opengameart.org/content/cc0-resources)
- An 11GB AI-upscaled "True HD"/4K JKA texture set exists in the community but is explicitly derived from the game's original textures, making it a redistribution risk rather than a default — [Source](https://www.nexusmods.com/starwarsjediknightjediacademy/mods/6?tab=files&file_id=437)

### Inferences
- Bundled-default shortlist (ship converted JPG + .shader + license/provenance file): (1) Kenney Prototype Textures (already bundled, keep); (2) ~10–20 ambientCG PavingStones/Rock/Metal/Concrete diffuse picks; (3) ~10 Poly Haven seamless tiling diffuses (concrete, rock, metal, wood); (4) optional ~10 TextureCan or cgbookcase gap-fillers (fabric/ground/tiles) — grounded in [Source](https://kenney.nl/support), [Source](https://docs.ambientcg.com/license/), [Source](https://polyhaven.com/license), [Source](https://www.texturecan.com/terms/)
- Sky handling: bundle at most 1–2 hand-converted JKA skybox sets derived from a named CC0 HDRI/photo source with provenance recorded; offer remaining Poly Haven HDRIs as user-loaded conversion inputs, not raw bundled HDR/EXR files — grounded in [Source](https://polyhaven.com/hdris) and the JKA constraints in [Source](https://jkhub.org/wiki/Texture)
- User-loaded/scanned only: (5) OpenGameArt non-CC0 picks (CC-BY and above only, never NC/ND; record author + license per file); (6) ModDB/Nexus JKA skies and texture packs only with per-file license + readme evidence and no LucasArts-derived pixels — grounded in [Source](https://opengameart.org/content/faq), [Source](https://www.moddb.com/news/credits-and-permission), [Source](https://www.nexusmods.com/starwarsjediknightjediacademy/mods/6?tab=files&file_id=437)

### Gaps
- No specific per-pack download URLs (individual ambientCG/Poly Haven/TextureCan asset IDs) were vetted in this pass; final selection needs a pass that records each asset's page URL, e.g. the [Source](https://ambientcg.com/) short-URL pattern, into a provenance manifest.
- No JKA-native CC0 skybox .pk3 was identified in this pass; if one is wanted as a default sky, it requires either converting a named CC0 HDRI or finding a community skybox with an explicit permissive readme.
- Quaternius-style stylized CC0 sets were not evaluated in this pass and could matter for prototype defaults alongside Kenney.
