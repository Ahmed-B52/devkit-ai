export const BLOCKED_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const RESERVED = new Set([
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "debugger",
  "default",
  "delete",
  "do",
  "else",
  "enum",
  "export",
  "extends",
  "false",
  "finally",
  "for",
  "function",
  "if",
  "import",
  "in",
  "instanceof",
  "new",
  "null",
  "return",
  "super",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "typeof",
  "var",
  "void",
  "while",
  "with",
  "yield",
  "let",
  "static",
  "implements",
  "package",
  "protected",
  "interface",
  "private",
  "public",
  "await",
  "arguments",
  "eval",
]);

export const LIMITS = {
  source: 200_000,
  zodSource: 20_000,
  jsonDepth: 24,
  schemaDepth: 8,
  properties: 40,
  operations: 80,
  schemas: 80,
  description: 400,
  warnings: 40,
  servers: 8,
  parameters: 24,
  mockBody: 180_000,
  domainBody: 8_000,
  chainBody: 4_000,
  aiBody: 48_000,
  message: 16_000,
  messages: 8,
} as const;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function entries(value: unknown): [string, unknown][] {
  if (!isRecord(value)) return [];
  return Object.entries(value).filter(([key]) => !BLOCKED_KEYS.has(key));
}

export function stripControls(value: string): string {
  let out = "";
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x1f || code === 0x7f) continue;
    out += char;
  }
  return out;
}

export function clip(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const clean = stripControls(value).trim();
  if (!clean) return undefined;
  return clean.slice(0, max);
}

const MAX_IDENT_LENGTH = 80;
const MAX_IDENT_ATTEMPTS = Math.max(LIMITS.schemas, LIMITS.operations);

export function toIdent(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_]/g, "_").replace(/^[^A-Za-z_]+/, "");
  const prefixed = cleaned.length > 0 ? cleaned.slice(0, MAX_IDENT_LENGTH) : fallback;
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(prefixed) || RESERVED.has(prefixed)) {
    const safe = `_${prefixed}`.replace(/[^A-Za-z0-9_]/g, "_").slice(0, MAX_IDENT_LENGTH);
    return RESERVED.has(safe) ? fallback : safe;
  }
  return prefixed;
}

export function uniqueIdent(raw: string, fallback: string, used: Set<string>): string {
  let name = toIdent(raw, fallback);
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || RESERVED.has(name)) name = fallback;
  // Each parser namespace can contain at most MAX_IDENT_ATTEMPTS accepted names.
  for (let n = 1; n <= MAX_IDENT_ATTEMPTS; n += 1) {
    const suffix = n === 1 ? "" : `_${n}`;
    const candidate = `${name.slice(0, MAX_IDENT_LENGTH - suffix.length)}${suffix}`;
    if (used.has(candidate)) continue;
    used.add(candidate);
    return candidate;
  }
  throw new Error("Too many names collide after identifier normalization.");
}

export function isIdent(value: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]{0,80}$/.test(value) && !RESERVED.has(value);
}

// Output escaping for generated source. Contract text is data, never code.

/** A double-quoted JS/TS string literal. Safe in any position, including U+2028 and U+2029. */
export function jsString(value: unknown): string {
  return JSON.stringify(String(value ?? "")).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

/** Text safe inside a block comment: one line, no comment terminator, no control characters. */
export function commentText(value: unknown, max = 200): string {
  let spaced = "";
  for (const char of String(value ?? "")) {
    const code = char.codePointAt(0) ?? 0;
    const control = code <= 0x1f || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029;
    spaced += control ? " " : char;
  }
  const flat = spaced.replace(/\s+/g, " ").trim().slice(0, max);
  // Every "/" that follows a "*" gets a backslash, so "*/" cannot exist in the result,
  // including when removal of one terminator would have joined two halves of another.
  return flat.replace(/\*\//g, "*\\/");
}

/** A property key: bare when it is a plain identifier, otherwise a quoted literal. */
export function propertyKey(name: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) && name !== "__proto__" ? name : jsString(name);
}
