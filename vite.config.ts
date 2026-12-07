import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";
import { securityHeaders } from "./shared/security/headers";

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
          "/**": { headers },
        },
      }),
    ],
    optimizeDeps: {
      exclude: ["@electric-sql/pglite"],
    },
  };
});
