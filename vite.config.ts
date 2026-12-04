import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Tauri dev server must run on a fixed port (see src-tauri/tauri.conf.json devUrl).
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    // Never watch the Rust side: cargo rewrites target/ artifacts (locked .exes)
    // and Node's fs.watch throws EBUSY, killing the dev server mid-compile.
    watch: { ignored: ["**/src-tauri/**"] }
  },
  build: {
    target: "chrome105",
    outDir: "dist",
    // Tauri serves from disk: the lazy 3D chunk (~130 KB gzip) needs no web-style budget warning.
    chunkSizeWarningLimit: 600
  }
});
