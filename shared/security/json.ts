import { LIMITS } from "../text";

export function parseJsonLimited(raw: string, maxDepth: number = LIMITS.jsonDepth): unknown {
  if (raw.length > LIMITS.source) {
    throw new Error("JSON exceeds the size limit");
  }
  let depth = 0;
  let max = 0;
  let inString = false;
  let escaped = false;
  for (const char of raw) {
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{" || char === "[") {
      depth += 1;
      if (depth > max) max = depth;
      if (max > maxDepth) throw new Error("JSON nesting limit");
    } else if (char === "}" || char === "]") {
      depth -= 1;
    }
  }
  return JSON.parse(raw) as unknown;
}
