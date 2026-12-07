import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";
import { securityHeaders, workerSecurityHeaders } from "./shared/security/headers";

export default defineConfig(({ command }) => {
  const headers = securityHeaders(command === "serve" ? "development" : "production");
  return {
    plugins: [
      react(),
      tailwindcss(),
      nitro({
        preset: "vercel",
        serverDir: "server",
        routeRules: {
          "/pglite-worker.js": { headers: workerSecurityHeaders() },
          "/src/workers/pglite.ts": { headers: workerSecurityHeaders() },
          "/**": { headers },
        },
        hooks: {
          async compiled(nitro: { options: { output: { dir: string } } }) {
            const { readFile, writeFile } = await import("node:fs/promises");
            const { join } = await import("node:path");
            const { pageHeaderRouteExcludesWorker } = await import("./shared/security/headers");
            const file = join(nitro.options.output.dir, "config.json");
            const config = JSON.parse(await readFile(file, "utf8")) as { routes?: { src?: string; headers?: Record<string, string> }[] };
            for (const route of config.routes ?? []) {
              const policy = route.headers?.["Content-Security-Policy"];
              if (!route.src || !policy || policy.includes("'unsafe-eval'")) continue;
              route.src = pageHeaderRouteExcludesWorker(route.src);
            }
            await writeFile(file, JSON.stringify(config, null, 2));
          },
        },
      }),
    ],
    worker: {
      format: "es",
      rollupOptions: {
        output: {
          entryFileNames: "pglite-worker.js",
        },
      },
    },
    optimizeDeps: {
      exclude: ["@electric-sql/pglite"],
    },
  };
});
