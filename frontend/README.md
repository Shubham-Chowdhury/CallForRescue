# Time-to-Safety V3.0 Frontend (`frontend/`)

**Owner Track**: `dev/product`  
**Stack**: React 19 + TypeScript 5 + Vite 6 + Vitest + MapLibre GL JS + Playwright

## Running & Offline PWA Support (`BUG-012`)

- **Development Mode (`npm run dev`, port `5173`)**: Vite dev server serves unbundled TypeScript/ESM source modules (`/@vite/client`, `/src/main.tsx`) and does **not** generate `/precache-manifest.json`. Service Worker registration is intentionally disabled in dev mode (`import.meta.env.PROD === false`), and any stale dev `/sw.js` registrations or `tts-v3-shell-*` caches are automatically cleaned up without clearing IndexedDB (`tts_offline_pwa_v3`).
- **Offline PWA Verification (`npm run build && npm run preview`, port `4173`)**: Production builds emit `/precache-manifest.json` containing `/`, `/index.html`, `/manifest.webmanifest`, and all hashed `/assets/*` bundles (including the MapLibre worker module). Use port `4173` (or another static production host) connected to the integrated FastAPI backend (`8000`) for all offline PWA reload acceptance tests.
