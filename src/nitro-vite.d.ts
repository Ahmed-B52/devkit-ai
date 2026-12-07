declare module "nitro/vite" {
  import type { Plugin } from "vite";

  export function nitro(config?: {
    preset?: string;
    serverDir?: string;
    routeRules?: Record<string, { headers?: Record<string, string> }>;
    hooks?: Record<string, (...args: never[]) => unknown>;
  }): Plugin[];
}
