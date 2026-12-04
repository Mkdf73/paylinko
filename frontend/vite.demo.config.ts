import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vite";

/** Build de l'aperçu (artefact) : frontend réel + faux serveur en mémoire. */
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  define: { "import.meta.env.VITE_DEMO": JSON.stringify("1") },
  build: { outDir: "dist-demo", rollupOptions: { input: "demo.html" }, assetsInlineLimit: 100_000_000, cssCodeSplit: false, modulePreload: false },
});
