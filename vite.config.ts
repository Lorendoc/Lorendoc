import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const apiPort = process.env.PORT ?? "3000";
const webPort = Number(process.env.VITE_DEV_PORT ?? "5173");

export default defineConfig({
  root: "src/web",
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: webPort,
    strictPort: true,
    proxy: {
      "/api/v1": {
        target: `http://127.0.0.1:${apiPort}`,
      },
      "/preview-build": {
        target: `http://127.0.0.1:${apiPort}`,
      },
    },
  },
  build: {
    outDir: "../../dist/static",
    emptyOutDir: true,
  },
});
