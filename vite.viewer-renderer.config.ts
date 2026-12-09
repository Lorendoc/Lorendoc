/* eslint-disable @typescript-eslint/no-deprecated */
import { resolve } from "node:path";

import { defineConfig } from "vite";

export default defineConfig({
  publicDir: false,
  build: {
    outDir: "dist/viewer-renderer",
    emptyOutDir: true,
    ssr: resolve("src/web/viewer/renderStaticDocument.tsx"),
    rollupOptions: {
      input: resolve("src/web/viewer/renderStaticDocument.tsx"),
      output: {
        entryFileNames: "renderStaticDocument.js",
        format: "es",
      },
      external: ["react", "react-dom", "react-dom/server", "react/jsx-runtime"],
    },
    minify: false,
    target: "es2022",
  },
  ssr: {
    external: ["react", "react-dom", "react-dom/server"],
  },
});
