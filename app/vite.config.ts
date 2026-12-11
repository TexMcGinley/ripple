import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:4400",
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: "dist",
    // The main chunk is about 550 kB and is served from localhost, so its size
    // does not matter here; keep npm start free of a warning that looks alarming.
    chunkSizeWarningLimit: 1000,
  },
});