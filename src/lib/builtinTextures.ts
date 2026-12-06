// Pure list of bundled CC0 texture paths (GameData-relative, with extension).
// No DOM/Vite imports: usable from the app, the headless CLI, and the MCP server.
export const BUILTIN_TEXTURE_PATHS = [
  "textures/embeemap_starter/bark.png",
  "textures/embeemap_starter/console.png",
  "textures/embeemap_starter/dirt.png",
  "textures/embeemap_starter/grass.png",
  "textures/embeemap_starter/leaf.png",
  "textures/embeemap_starter/metal.png",
  "textures/embeemap_starter/rock.png",
  "textures/embeemap_starter/sand.png",
  "textures/embeemap_starter/sand_wet.png",
  "textures/embeemap_starter/water.png",
  "textures/kenney/green_wall.png",
  "textures/kenney/green_floor.png",
  "textures/kenney/green_ceil.png",
  "textures/kenney/green_door.png",
  "textures/kenney/green_window.png",
  "textures/kenney/orange_wall.png",
  "textures/kenney/orange_floor.png",
  "textures/kenney/orange_ceil.png",
  "textures/kenney/orange_door.png",
  "textures/kenney/orange_window.png",
  "textures/kenney/light_wall.png",
  "textures/kenney/light_floor.png",
  "textures/kenney/light_ceil.png",
  "textures/kenney/light_door.png",
  "textures/kenney/light_window.png",
] as const;

/** Every bundled texture is auto-packable, even if a project's presets predate it. */
export const BUILTIN_PACK_TEXTURES: string[] = [...BUILTIN_TEXTURE_PATHS];
