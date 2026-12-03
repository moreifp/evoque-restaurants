import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { VitePWA } from "vite-plugin-pwa";

// Versão do build: vai no app (__APP_VERSION__) e em /version.json, para o aviso "Nova versão".
const APP_VERSION = new Date().toISOString();
const versaoApp = () => ({
  name: "versao-app",
  generateBundle(this: { emitFile: (f: { type: "asset"; fileName: string; source: string }) => void }) {
    this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ v: APP_VERSION }) });
  },
});

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  server: {
    host: "::",
    port: 8080,
  },
  plugins: [
    react(),
    versaoApp(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["app-icon.png", "favicon.ico"],
      manifest: {
        name: "Evoque",
        short_name: "Restaurantes",
        description: "A sophisticated dining diary for travelers and food lovers",
        theme_color: "#1a1a1a",
        background_color: "#ffffff",
        display: "standalone",
        orientation: "portrait",
        start_url: "/",
        scope: "/",
        icons: [
          {
            src: "/app-icon.png",
            sizes: "72x72",
            type: "image/png",
          },
          {
            src: "/app-icon.png",
            sizes: "96x96",
            type: "image/png",
          },
          {
            src: "/app-icon.png",
            sizes: "128x128",
            type: "image/png",
          },
          {
            src: "/app-icon.png",
            sizes: "144x144",
            type: "image/png",
          },
          {
            src: "/app-icon.png",
            sizes: "152x152",
            type: "image/png",
          },
          {
            src: "/app-icon.png",
            sizes: "180x180",
            type: "image/png",
            purpose: "apple touch icon",
          },
          {
            src: "/app-icon.png",
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: "/app-icon.png",
            sizes: "384x384",
            type: "image/png",
          },
          {
            src: "/app-icon.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any maskable",
          },
        ],
      },
      workbox: {
        // A página (index.html) NÃO fica no precache: abrir o app ou dar Cmd+R busca sempre a versão
        // publicada (rede primeiro). Sem internet, usa a última página guardada (offline continua).
        navigateFallback: null,
        globPatterns: ["**/*.{js,css,ico,png,svg,woff2}"],
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: ({ request, url }) => request.mode === "navigate" && !url.pathname.startsWith("/~oauth"),
            handler: "NetworkFirst",
            options: {
              cacheName: "paginas",
              networkTimeoutSeconds: 4,
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 5 },
            },
          },
          // Fotos do Storage (públicas): cache primeiro, para abrir offline.
          // Vem antes de qualquer regra do Supabase. Auth e Functions nunca entram no cache.
          {
            urlPattern: ({ url, request }) =>
              request.method === "GET" &&
              /\/storage\/v1\/(object|render\/image)\/public\//.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "supabase-storage-images",
              cacheableResponse: { statuses: [0, 200] },
              expiration: {
                maxEntries: 600,
                maxAgeSeconds: 60 * 60 * 24 * 60, // 60 dias
                purgeOnQuotaError: true,
              },
            },
          },
          // API REST do Supabase: só leituras (GET /rest/v1/), rede primeiro.
          {
            urlPattern: ({ url, request }) =>
              request.method === "GET" && url.pathname.startsWith("/rest/v1/"),
            handler: "NetworkFirst",
            method: "GET",
            options: {
              cacheName: "supabase-cache",
              networkTimeoutSeconds: 10,
              cacheableResponse: { statuses: [200] },
              expiration: {
                maxEntries: 100,
                maxAgeSeconds: 60 * 5, // 5 minutos
              },
            },
          },
          {
            urlPattern: /\.(?:png|jpg|jpeg|svg|gif|webp)$/i,
            handler: "CacheFirst",
            options: {
              cacheName: "image-cache",
              expiration: {
                maxEntries: 200,
                maxAgeSeconds: 60 * 60 * 24 * 30, // 30 dias
                purgeOnQuotaError: true,
              },
            },
          },
        ],
      },
    }),
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          "react-vendor": ["react", "react-dom", "react-router-dom"],
          "query-vendor": ["@tanstack/react-query"],
          "ui-vendor": ["lucide-react", "sonner", "date-fns"],
        },
      },
    },
  },
}));
