# Jedi Academy and Movie Battles II Community Asset Realities

## How do ModDB file pages expose licenses and authorship, and how often are terms unclear, restrictive, or do-not-redistribute?

### Takeaway
ModDB exposes a Licence field plus uploader/credits on every addon page, but values are uploader-declared, coarse, and frequently "Proprietary" or over-claimed ("Public Domain"), so the field alone is not reliable license evidence for EmBeeMap bundling.

### Cited Findings
- Every ModDB JKA addon page shows structured metadata fields including Filename, Category, Licence, Uploader, Credits, Added date, Size, Downloads, and MD5 hash — [Source](https://www.moddb.com/games/star-wars-jedi-academy/addons/moviebattles-ii-replacement-pack)
- The Movie Battles II replacement pack page lists Licence as "Public Domain" while its own description thanks LucasArts/Raven and lists many third-party mappers, illustrating over-broad license labeling — [Source](https://www.moddb.com/games/star-wars-jedi-academy/addons/moviebattles-ii-replacement-pack)
- The Universe RP addon page lists Licence "Public Domain" with uploader pra_viilon and credits to GalaxyRP, ZOF, JOF, TaystJK, OpenJK — [Source](https://www.moddb.com/games/star-wars-jedi-academy/addons/universe-rp)
- The Ultimate Expanded Universe V3 page lists Licence "Proprietary" with uploader theunbeholden but credits Hollywood (Eric Joseph Garza) and embedded permission emails from other authors, showing mixed authorship inside one pack — [Source](https://www.moddb.com/addons/ultimate-expanded-universe-v3)
- The Kotorpack v8 Complete Edition page lists Licence "Proprietary," explicitly states "none of the models/skins are not by me" and credits BioWare, Obsidian, Raven plus many individual authors, and carries a LucasArts disclaimer — [Source](https://www.moddb.com/games/star-wars-jedi-academy/addons/kotorpack)
- The NPC models compilation page lists Licence "Proprietary" with credits to Hapslash, Toshi, Psyk0Sith, KSKH20, Scerendo, compiled for JKXR availability — [Source](https://www.moddb.com/games/star-wars-jedi-academy/addons/npc-models)
- ModDB's JKA addon index shows large volumes of content (e.g., 203 multiplayer maps, 70 singleplayer maps, plus model/skin/audio categories), implying per-file license review does not scale for bundling — [Source](https://www.moddb.com/games/star-wars-jedi-academy/addons)
- JKHub community members report ModDB hosts re-uploads of JKHub work by non-authors, including a TFU pack and other files uploaded without permission, and note the problem is widespread — [Source](https://jkhub.org/forums/topic/8852-stolen-content-on-moddb-tfu-pack/)
- The same JKHub thread notes at least one re-uploaded file's original JKHub license forbade sharing/modification without permission, yet it was mirrored on ModDB anyway — [Source](https://jkhub.org/forums/topic/8852-stolen-content-on-moddb-tfu-pack/)
- JKHub staff in that thread describe ModDB members collecting files from JKHub and re-uploading them "like a conveyor belt," sometimes claiming authorship and gaining ModDB activity points — [Source](https://jkhub.org/forums/topic/8852-stolen-content-on-moddb-tfu-pack/)

### Inferences
- For EmBeeMap, ModDB "Public Domain" and "Proprietary" labels should be treated as unverified uploader assertions, not grants; "Proprietary" is common on compilations and signals do-not-bundle without readme-level permission.
- Authorship on ModDB is split between "Uploader" and "Credits," so the uploader is often not the rights holder — license clearance must trace to credited authors/readmes.

### Gaps
- No reliable statistic found on what share of JKA ModDB files are "unclear/restrictive"; only qualitative evidence (frequent Proprietary labels, compilation packs, documented re-uploads) was available.
- ModDB's own definition of its Licence field values was not located; "Public Domain" vs "Proprietary" semantics on ModDB remain unverified.

## What is the practical risk of base LucasArts/Raven/Disney assets or ripped Star Wars content hiding in community packs?

### Takeaway
Risk is high and concrete: community packs routinely mix original work with base-game, other-game (KOTOR, Battlefront), film-derived, and other-authors' content, often without clean separation.

### Cited Findings
- KOTOR pack description credits BioWare and Obsidian alongside Raven and individual modders, confirming cross-game commercial IP inside a community JKA pack — [Source](https://www.moddb.com/games/star-wars-jedi-academy/addons/kotorpack)
- A current ModDB listing advertises a Theed palace map "ported from Star Wars Battlefront II (2017) to Jedi Academy," i.e., assets from a modern commercial EA/DICE title repackaged for JKA — [Source](https://www.moddb.com/games/star-wars-jedi-academy/addons)
- Movie Battles II is described as a mod that "needs the original game to run" and "uses a couple of the original assets from the base game as well" — [Source](https://moviebattles.fandom.com/wiki/FAQ)
- JKHub's ported-content policy defines "ported content" as any material from outside Jedi Outcast/Jedi Academy and states it "remains the legal property of the original copyright holder" — [Source](https://jkhub.org/rules/)
- JKHub allows ported content only with "meaningful, original work" beyond bare import, e.g., full weighting to the JKA skeleton, testing, NPC/MP/SP support — [Source](https://jkhub.org/rules/)
- JKHub staff state they "simply cannot check every single file for copyright infringement" and place responsibility on uploaders; takedown is reactive on genuine reports — [Source](https://jkhub.org/news/sitenews/files-area-changes-r92/)
- JKHub upload guidance warns that replacing game content with new copyrighted material (e.g., Star Wars soundtrack music, music from other games) "is not allowed" as a mod in its entirety, with a narrow exception for JK2/JKA cross-ports per Raven — [Source](https://jkhub.org/forums/topic/7817-a-quick-refresher-on-the-file-uploading-rules/)
- The standard JKHub readme template requires the disclaimer "THIS FILE IS NOT MADE, DISTRIBUTED, OR SUPPORTED BY ACTIVISION, RAVEN SOFTWARE, OR LUCASARTS" plus LucasArts trademark notice, showing community awareness that base IP remains with those holders — [Source](https://jkhub.org/rules/)

### Inferences
- Any community .pk3 (maps, models, texture packs) must be presumed potentially contaminated with base-JKA, other-LucasArts, or Disney-era Star Wars IP unless its readme affirmatively documents clean/original sources.
- Filename/path stability (e.g., textures/..., models/...) does not imply license cleanliness; paths often mirror base-game conventions.

### Gaps
- No authoritative Disney/Lucasfilm statement on community-asset reuse tolerance was found during this research; JKHub's "legal note" explicitly says staff are not lawyers and act on DMCA complaints — [Source](https://jkhub.org/rules/)

## Which community workflows are safest: user scans their own legally owned GameData, user downloads a clearly licensed pack themselves, vs EmBeeMap bundling files?

### Takeaway
Safest order is: (1) user-supplied scan of their own GameData, (2) user-side download of a clearly licensed pack, (3) EmBeeMap bundling only as a last resort with primary-source permission — because bundling shifts infringement and redistribution risk onto EmBeeMap.

### Cited Findings
- OpenJK's install model requires the user to own Jedi Academy (Steam/Amazon/GOG) and extracts OpenJK into the user's GameData folder rather than shipping game assets — [Source](https://github.com/JACoders/OpenJK)
- OpenJK is GPLv2 code only; players must supply their own .pk3 game files, confirming the engine/assets split is the community-accepted clean pattern — [Source](https://github.com/JACoders/OpenJK)
- JKHub permits uploading others' files only with prior permission evidenced by screenshot, or after 30 days of no response with original readme/files untouched plus a new explanatory readme; denied permission means no upload — [Source](https://jkhub.org/rules/)
- Even with the 30-day rule, a JKHub administrator notes it is "still a grey area" because an old email attempt does not technically grant hosting rights, and authors can later demand removal — [Source](https://jkhub.org/forums/topic/11466-about-mod-uploading/)
- JKHub honors author "do not re-mirror" readme terms over the 30-day window, and re-hosting without permission can draw penalties — [Source](https://jkhub.org/forums/topic/7817-a-quick-refresher-on-the-file-uploading-rules/)
- JKHub takedown policy hides disputed files on author complaint and gives the uploader 14 days to counter; the author retains full rights and can demand removal even if permission was once given — [Source](https://jkhub.org/rules/)
- JKHub requires uploaders (not staff) to verify outsourced content permissions and attribution; claiming others' or copyrighted content can result in a ban — [Source](https://jkhub.org/rules/)

### Inferences
- Editor-loading from user-selected GameData/.pk3 keeps EmBeeMap in the "user supplies their own licensed copy" posture matching OpenJK; no redistribution occurs.
- User-side download of a third-party pack keeps the redistribution act with the user and the host site, leaving EmBeeMap to only reference stable shader/texture/model names at map-compile time.
- EmBeeMap bundling any community or base asset converts unclear upstream terms into EmBeeMap's own distribution liability, so it should require readme-level permission from every credited author, not just ModDB/JKHub page labels.

### Gaps
- No primary-source legal opinion was found quantifying liability differences between these workflows; the ranking above is an inference from community policies and the OpenJK precedent, not a legal conclusion.

## Are there specific JKHub/ModDB resources, tutorials, or asset packs with unusually clear licensing and JKA-ready formats?

### Takeaway
Code/tools licensing is unusually clear (GPLv2 for engine, SDK tools, and some mods); art/texture/model licensing is fragmented and readme-dependent, with only isolated packs stating reuse terms on their file pages.

### Cited Findings
- OpenJK engine source is licensed GPLv2 and redistributable per LICENSE.txt — [Source](https://github.com/JACoders/OpenJK)
- Community SDK tools for Jedi Academy/Jedi Outcast released by Raven are maintained as OpenJK-Tools under GPLv2 — [Source](https://github.com/JACoders/OpenJK-Tools)
- The Jedi Academy SDK file entry on JKHub is the Raven-released SDK containing documents, tutorials, and tools for modders — [Source](https://www.massassi.net/tutorials/jk2_prep_for_release/)
- JK2MV is listed on JKHub as "Opensource (GPLv2)" with a license field of "Other players may modify the work, as long as they adhere to the GNU GPL" — [Source](https://jkhub.org/files/file/3858-jk2mv/)
- JKHub added explicit license options including GPL for full-source projects, "Other (see readme)" for custom terms, and "Unknown" for files without stated terms, with a caution to exercise care on "Unknown" files — [Source](https://jkhub.org/forums/topic/4571-new-licensing-options/)
- JKHub discussion notes GPL suits code while Creative Commons suits maps/skins/models art, but the file system historically offered limited license granularity — [Source](https://jkhub.org/forums/topic/4571-new-licensing-options/)
- One JKHub cosmetics entry (Jedi Academy PBR Retexture) states on its indexed description that "all modders are allowed to modify these files and/or use them 'as is' in noncommercial projects without additional permission," an unusually explicit art-reuse grant — [Source](https://jkhub.org/files/file/4240-jedi-academy-pbr-retexture/)
- For JKA-ready mapping formats, JKHub hosts the Q3Map2 shader manual covering shader/model/texture conventions, qer_editorimage, surfaceparm, and q3map directives used by Radiant, q3map2, and the engine — [Source](https://jkhub.org/mapping/q3map2/shader-concepts.html)
- JKHub mapping tutorials index plus a basic shader-writing tutorial document the JKA .shader-in-shaders/-pk3 layout, base/spec/glow map patterns, and bracket syntax for models and maps — [Source](https://jkhub.org/tutorials/general-modding/basic-shader-file-writing-tutorial-r65/)
- Q3Map2 itself is described as open source under GPL, not officially supported by id Software — [Source](https://q3map2.robotrenegade.com/)
- NetRadiant/JKA gamepack utilities on JKHub provide JKA-compatible map entity data and q3map2 GUI support for compiling maps — [Source](https://jkhub.org/files/category/75-utilities/page/4/)

### Inferences
- EmBeeMap can rely confidently on GPLv2 code/tools (OpenJK, OpenJK-Tools/SDK tools, Q3Map2, JK2MV-style mods) for editor/compile pipeline references, but should treat art packs as guilty-until-proven-innocent except where a file page plus bundled readme both grant reuse.
- The PBR Retexture-style explicit noncommercial reuse note is the rare positive pattern to look for; most packs lack this and fall into "Proprietary"/"Unknown"/readme-only territory.

### Gaps
- JKHub file pages could not be fetched directly (HTTP 403 on file URLs during this session), so per-file license-field verification beyond search-index snippets was not possible.
- No verified fully-clean, JKA-ready, commercially-unencumbered texture/model starter pack (e.g., CC0/CC-BY original-content pack in .pk3 layout) was located; if one exists it was not surfaced by the queries used.
- Movie Battles II code/asset repository licensing was not verified: the MBII GitHub org exists — [Source](https://github.com/MBII) — but its per-repo license terms were not retrieved.
