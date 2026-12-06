// Pure list of engine-safe bundled texture paths (GameData-relative, .jpg).
// JKA resolves shader -> .tga/.jpg, never .png, so the packer ships these JPG
// bytes. Editor previews keep using the PNG sources (see assets.ts).
// No DOM/Vite imports: usable from the app, the headless CLI, and the MCP server.
export const BUILTIN_TEXTURE_PATHS = [
  "textures/embeemap_starter/bark.jpg",
  "textures/embeemap_starter/console.jpg",
  "textures/embeemap_starter/dirt.jpg",
  "textures/embeemap_starter/grass.jpg",
  "textures/embeemap_starter/leaf.jpg",
  "textures/embeemap_starter/metal.jpg",
  "textures/embeemap_starter/rock.jpg",
  "textures/embeemap_starter/sand.jpg",
  "textures/embeemap_starter/sand_wet.jpg",
  "textures/embeemap_starter/water.jpg",
  "textures/embeemap_starter/gold.jpg",
  "textures/embeemap_starter/teal.jpg",
  "textures/kenney/green_wall.jpg",
  "textures/kenney/green_floor.jpg",
  "textures/kenney/green_ceil.jpg",
  "textures/kenney/green_door.jpg",
  "textures/kenney/green_window.jpg",
  "textures/kenney/orange_wall.jpg",
  "textures/kenney/orange_floor.jpg",
  "textures/kenney/orange_ceil.jpg",
  "textures/kenney/orange_door.jpg",
  "textures/kenney/orange_window.jpg",
  "textures/kenney/light_wall.jpg",
  "textures/kenney/light_floor.jpg",
  "textures/kenney/light_ceil.jpg",
  "textures/kenney/light_door.jpg",
  "textures/kenney/light_window.jpg",
] as const;

/** Every bundled CC0 texture is auto-packable, even if a project's presets predate it. */
export const BUILTIN_PACK_TEXTURES: string[] = [...BUILTIN_TEXTURE_PATHS];
