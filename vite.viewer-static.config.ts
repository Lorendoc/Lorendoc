/* eslint-disable @typescript-eslint/no-deprecated */
import { resolve } from "node:path";

import { defineConfig } from "vite";

export default defineConfig({
  publicDir: false,
  build: {
    outDir: "dist/viewer-static",
    emptyOutDir: true,
    lib: {
      entry: resolve("src/web/viewer/static-runtime.ts"),
      name: "LorendocViewerRuntime",
      formats: ["iife"],
      fileName: () => "viewer.js",
    },
    rollupOptions: {
      output: {
        assetFileNames: "viewer[extname]",
      },
    },
    cssCodeSplit: false,
    minify: true,
    target: "es2022",
  },
});
