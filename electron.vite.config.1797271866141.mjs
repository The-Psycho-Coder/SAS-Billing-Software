// electron.vite.config.ts
import { resolve } from "node:path";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import react from "@vitejs/plugin-react";
var electron_vite_config_default = defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: { rollupOptions: { input: resolve("src/main/index.ts") } }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: { rollupOptions: { input: resolve("src/preload/index.ts") } }
  },
  renderer: {
    root: resolve("src/renderer"),
    plugins: [react()],
    build: { outDir: resolve("out/renderer"), emptyOutDir: true }
  }
});
export {
  electron_vite_config_default as default
};
