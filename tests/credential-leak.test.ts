import { mockEvent } from "h3";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import complete from "../server/api/ai/complete.post";
import status from "../server/api/ai/status.get";
import { isPrivateIp } from "../shared/security/ssrf";
import { redactSecrets } from "../shared/security/redact";

vi.mock("node:dns/promises", () => ({ lookup: vi.fn(async () => [{ address: "1.1.1.1", family: 4 }]) }));

const serverKey = "mock-server-provider-key-0001";
const callerKey = "mock-caller-provider-key-0002";

function call(headers: Record<string, string>, useServerKey: boolean) {
  return complete(
    mockEvent("http://localhost/api/ai/complete", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ provider: "openai", useServerKey, model: "m", messages: [{ role: "user", content: "hi" }] }),
    }),
  );
}

async function caught(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    return JSON.stringify({ status: (error as { status?: number }).status, message: (error as Error).message, body: (error as { body?: unknown }).body });
  }
  return "";
}

describe("credential leak (CWE-201)", () => {
  beforeEach(() => {
    vi.stubEnv("DEVKIT_PROVIDER_KEY", serverKey);
    vi.stubEnv("DEVKIT_PROVIDER_HOST", "api.openai.com");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("never returns the server or caller key when the provider echoes it", async () => {
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const used = new Headers(init.headers).get("authorization")?.replace("Bearer ", "") ?? "";
      return new Response(JSON.stringify({ choices: [{ message: { content: `here is ${used} and Bearer abcdefghijklmnop` } }] }));
    });
    for (const [result, key] of [[await call({}, true), serverKey], [await call({ "x-devkit-key": callerKey }, false), callerKey]] as const) {
      const text = JSON.stringify(result);
      expect(text).toContain("[redacted]");
      expect(text).not.toContain(key);
      expect(text).not.toContain("abcdefghijklmnop");
    }
  });

  it("never echoes a key in provider errors or network failures", async () => {
    vi.stubGlobal("fetch", async () => new Response(`bad key ${serverKey}`, { status: 401 }));
    expect(await caught(() => call({}, true))).not.toContain(serverKey);
    vi.stubGlobal("fetch", async () => {
      throw new Error(`connect failed with ${callerKey}`);
    });
    const failure = await caught(() => call({ "x-devkit-key": callerKey }, false));
    expect(failure).toContain("502");
    expect(failure).not.toContain(callerKey);
  });

  it("sends the server key only to the configured provider origin", async () => {
    const targets: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      targets.push(`${new URL(url).origin}|${new Headers(init.headers).get("authorization")}`);
      return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }));
    });
    await call({}, true);
    expect(targets).toEqual([`https://api.openai.com|Bearer ${serverKey}`]);
    const other = mockEvent("http://localhost/api/ai/complete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "groq", useServerKey: true, model: "m", messages: [{ role: "user", content: "hi" }] }),
    });
    await expect(complete(other)).rejects.toMatchObject({ status: 400 });
    expect(targets).toHaveLength(1);
  });

  it("rejects oversize or malformed key headers without echoing them", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const long = "k".repeat(600);
    const text = await caught(() => call({ "x-devkit-key": long }, false));
    expect(text).toContain("400");
    expect(text).not.toContain(long);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reports only whether a server key exists, never the key or host", async () => {
    const result = JSON.stringify(await status(mockEvent("http://localhost/api/ai/status")));
    expect(result).toContain('"serverKey":true');
    expect(result).not.toContain(serverKey);
    expect(result).not.toContain("DEVKIT_");
  });

  it("redacts the exact secret and common token shapes", () => {
    const out = redactSecrets(`a ${serverKey} b sk-abcdefghijkl c github_pat_abcdefghijk`, [serverKey]);
    expect(out).not.toMatch(/mock-server|sk-abc|github_pat_/);
  });

  it("keeps server env names and server modules out of client source", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(ts|tsx)$/.test(name)) files.push(path);
      }
    };
    walk("src");
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toMatch(/process\.env|import\.meta\.env/);
      // Documentation pages may name the variables; no other client file may.
      if (!file.endsWith("docs.tsx")) expect(source, file).not.toMatch(/DEVKIT_PROVIDER|DEVKIT_KV|KV_REST_API/);
      expect(source, file).not.toMatch(/from ["'](\.\.\/)+server\//);
    }
  });

  it("does not log keys: console is never called with request keys in server sources", () => {
    for (const file of ["server/api/ai/complete.post.ts", "server/ai-credential.ts", "shared/ai/complete.ts"]) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(/console\./);
    }
  });
});

describe("ssrf address ranges", () => {
  it.each([
    "169.254.169.254",
    "100.100.100.200",
    "fd00:ec2::254",
    "fe80::1",
    "::ffff:169.254.169.254",
    "::ffff:7f00:1",
    "2002:a9fe:a9fe::1",
    "2001:0:4136:e378:8000:63bf:3fff:fdd2",
    "10.0.0.1",
    "0.0.0.0",
  ])("treats %s as non-public", (ip) => {
    expect(isPrivateIp(ip)).toBe(true);
  });
  it("allows ordinary public addresses", () => {
    expect(isPrivateIp("1.1.1.1")).toBe(false);
    expect(isPrivateIp("2606:4700:4700::1111")).toBe(false);
  });
});
