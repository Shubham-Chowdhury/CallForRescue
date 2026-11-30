import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

function ttsPrecacheManifestPlugin(): Plugin {
  return {
    name: "tts-precache-manifest",
    generateBundle(_options, bundle) {
      const assets = new Set<string>([
        "/",
        "/index.html",
        "/manifest.webmanifest",
        "/fonts/space-grotesk-latin.woff2",
        "/fonts/geist-latin.woff2",
        "/fonts/ibm-plex-mono-400.woff2",
        "/fonts/ibm-plex-mono-500.woff2",
        "/fonts/ibm-plex-mono-600.woff2",
      ]);
      for (const fileName of Object.keys(bundle)) {
        if (!fileName.endsWith(".map")) {
          assets.add(`/${fileName}`);
        }
      }
      this.emitFile({
        type: "asset",
        fileName: "precache-manifest.json",
        source: JSON.stringify(
          {
            cache_version: "tts-v3-shell-v3",
            generated_at: new Date().toISOString(),
            assets: Array.from(assets).sort(),
          },
          null,
          2
        ),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), ttsPrecacheManifestPlugin()],
  server: {
    port: 5173,
  },
});
