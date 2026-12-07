const BLOCKED_SUFFIXES = [
  "localhost",
  "local",
  "internal",
  "intranet",
  "lan",
  "home",
  "corp",
  "localdomain",
  "example",
];

const BLOCKED_HOSTS = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata.google.com",
]);

const HOSTNAME =
  /^(?=.{1,253}$)(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?\.)+[a-z]{2,63}$/i;

export function normalizeHost(input: string): string {
  return input.trim().replace(/\.$/, "").toLowerCase();
}

export function isHostnameSyntax(host: string): boolean {
  return HOSTNAME.test(host);
}

export function blockedHostnameReason(host: string): string | null {
  const name = normalizeHost(host);
  if (!name || name.length > 253) return "Enter a public hostname.";
  if (name.includes("..") || name.includes("@") || name.includes("/") || name.includes("\\")) {
    return "Enter a public hostname.";
  }
  if (![...name].every((char) => char.charCodeAt(0) < 128)) return "Enter a public hostname.";
  if (!isHostnameSyntax(name)) return "Enter a public hostname.";
  if (BLOCKED_HOSTS.has(name)) return "That hostname is not a public address.";
  const labels = name.split(".");
  if (labels.some((label) => label === "localhost" || label === "localdomain")) {
    return "That hostname is not a public address.";
  }
  const suffix = labels[labels.length - 1] ?? "";
  if (BLOCKED_SUFFIXES.includes(suffix) && suffix !== "example") {
    return "That hostname is not a public address.";
  }
  if (suffix === "example" || name.endsWith(".example")) {
    return "That hostname is not a public address.";
  }
  return null;
}

export function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith("0")) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    value = value * 256 + n;
  }
  return value;
}

function inCidr(ip: number, base: number, bits: number): boolean {
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return ((ip >>> 0) & mask) === ((base >>> 0) & mask);
}

export function isPrivateIpv4(ip: string): boolean {
  const value = ipv4ToInt(ip);
  if (value === null) return true;
  const ranges: [number, number][] = [
    [0x00000000, 8],
    [0x0a000000, 8],
    [0x64400000, 10],
    [0x7f000000, 8],
    [0xa9fe0000, 16],
    [0xac100000, 12],
    [0xc0000000, 24],
    [0xc0000200, 24],
    [0xc0a80000, 16],
    [0xc6120000, 15],
    [0xc6336400, 24],
    [0xcb007100, 24],
    [0xe0000000, 4],
    [0xf0000000, 4],
  ];
  return ranges.some(([base, bits]) => inCidr(value, base, bits));
}

function parseIpv6(input: string): bigint | null {
  let value = input.trim().toLowerCase();
  if (!value.includes(":")) return null;
  const dotted = value.match(/^(.*):(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (dotted?.[1] !== undefined && dotted[2]) {
    const v4 = ipv4ToInt(dotted[2]);
    if (v4 === null) return null;
    const hi = ((v4 >>> 16) & 0xffff).toString(16);
    const lo = (v4 & 0xffff).toString(16);
    value = `${dotted[1]}:${hi}:${lo}`;
  }
  if (value.includes(":::")) return null;
  const zone = value.split("%")[0] ?? value;
  const [head, tail] = zone.split("::") as [string, string?];
  if (zone.split("::").length > 2) return null;
  const parseSide = (part: string): string[] => (part.length === 0 ? [] : part.split(":"));
  const left = parseSide(head);
  const right = tail === undefined ? null : parseSide(tail);
  const groups = right === null ? left : [...left, ...Array.from({ length: 8 - left.length - right.length }, () => "0"), ...right];
  if (groups.length !== 8) return null;
  let out = 0n;
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    out = (out << 16n) + BigInt(parseInt(group, 16));
  }
  return out;
}

function ipv4FromMapped(value: bigint): string | null {
  const mappedPrefix = 0xffffn;
  const high = value >> 32n;
  if (high !== mappedPrefix) return null;
  const v4 = Number(value & 0xffffffffn);
  return [24, 16, 8, 0].map((shift) => String((v4 >> shift) & 255)).join(".");
}

function prefixEquals(value: bigint, bits: number, expected: bigint): boolean {
  const mask = ((1n << BigInt(bits)) - 1n) << BigInt(128 - bits);
  return (value & mask) === expected;
}

export function isPrivateIp(ip: string): boolean {
  if (ip.includes(":")) {
    const value = parseIpv6(ip);
    if (value === null) return true;
    const mapped = ipv4FromMapped(value);
    if (mapped) return isPrivateIpv4(mapped);
    if (value === 0n || value === 1n) return true;
    if (prefixEquals(value, 8, 0xffn << 120n)) return true;
    if (prefixEquals(value, 7, 0x7en << 121n)) return true;
    if (prefixEquals(value, 10, 0x3fan << 118n)) return true;
    if (prefixEquals(value, 32, 0x20010db8n << 96n)) return true;
    // 6to4 and Teredo embed an IPv4 address that could be private; refuse both.
    if (prefixEquals(value, 16, 0x2002n << 112n)) return true;
    if (prefixEquals(value, 32, 0x20010000n << 96n)) return true;
    return !prefixEquals(value, 3, 0x1n << 125n);
  }
  if (ipv4ToInt(ip) === null) return true;
  return isPrivateIpv4(ip);
}

const NON_PUBLIC_SUFFIXES = new Set([
  "local",
  "internal",
  "localhost",
  "intranet",
  "localdomain",
  "lan",
  "home",
  "corp",
]);

export function isNonPublicServerHost(host: string): boolean {
  const name = normalizeHost(host);
  if (!name) return true;
  if (ipv4ToInt(name) !== null) return isPrivateIpv4(name);
  if (name.includes(":")) return isPrivateIp(name);
  if (BLOCKED_HOSTS.has(name)) return true;
  const labels = name.split(".");
  if (labels.some((label) => label === "localhost")) return true;
  const suffix = labels[labels.length - 1] ?? "";
  return NON_PUBLIC_SUFFIXES.has(suffix);
}

export function assertPublicAddresses(addresses: readonly string[]): void {
  if (addresses.length === 0) {
    throw new Error("That hostname is not a public address.");
  }
  for (const address of addresses) {
    if (isPrivateIp(address)) {
      throw new Error("That hostname is not a public address.");
    }
  }
}

export const SERVER_URL =
  /^https?:\/\/[A-Za-z0-9.-]{1,253}(?::\d{1,5})?(?:\/[A-Za-z0-9._~-]{0,40}){0,8}$/;

export const ETH_RPC_HOSTS = [
  "ethereum-rpc.publicnode.com",
  "ethereum.publicnode.com",
  "cloudflare-eth.com",
  "eth.llamarpc.com",
  "rpc.ankr.com",
  "1rpc.io",
] as const;

export function assertAllowlistedRpc(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("RPC URL is not allowed.");
  }
  if (parsed.protocol !== "https:") throw new Error("RPC URL is not allowed.");
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("RPC URL is not allowed.");
  }
  if (!ETH_RPC_HOSTS.includes(parsed.hostname as (typeof ETH_RPC_HOSTS)[number])) {
    throw new Error("RPC URL is not allowed.");
  }
  if (parsed.pathname.includes("..") || parsed.pathname.includes("//")) {
    throw new Error("RPC URL is not allowed.");
  }
  return parsed.origin + (parsed.pathname === "/" ? "" : parsed.pathname);
}
