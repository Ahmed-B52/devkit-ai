import { describe, expect, it } from "vitest";
import { completeAi } from "../shared/ai/complete";
import { lookupChain } from "../shared/chain/lookup";
import { checkDomain } from "../shared/domain/check";
import { StatusError } from "../shared/errors";

const publicDns = {
  async lookup() {
    return ["1.1.1.1"];
  },
  async resolveMx() {
    return [{ exchange: "mx.example.net", priority: 10 }];
  },
  async resolveTxt(host: string) {
    if (host.startsWith("_dmarc.")) return [["v=DMARC1; p=reject"]];
    if (host.includes("._domainkey.")) return [["v=DKIM1; k=rsa; p=not-a-key"]];
    return [["v=spf1 include:_spf.example.net -all"]];
  },
};

describe("domain", () => {
  it("reports mail posture for a public host", async () => {
    const report = await checkDomain({ host: "github.com", dkimSelectors: ["google"] }, publicDns);
    expect(report.mx[0]?.exchange).toBe("mx.example.net");
    expect(report.spf.present).toBe(true);
    expect(report.dmarc.policy).toBe("reject");
    expect(report.dkim[0]?.present).toBe(true);
    expect(report).not.toHaveProperty("addresses");
  });

  it("does not query DNS for loopback or private answers", async () => {
    let mx = 0;
    const dns = {
      lookup: async () => ["10.0.0.8"],
      resolveMx: async () => {
        mx += 1;
        return [];
      },
      resolveTxt: async () => [],
    };
    await expect(checkDomain({ host: "internal.example.net" }, dns)).rejects.toBeInstanceOf(StatusError);
    expect(mx).toBe(0);
    await expect(checkDomain({ host: "localhost" }, dns)).rejects.toMatchObject({ status: 400 });
    await expect(checkDomain({ host: "127.0.0.1" }, dns)).rejects.toMatchObject({ status: 400 });
  });
});

describe("chain", () => {
  it("summarizes an ethereum address without sending a transaction", async () => {
    const calls: string[] = [];
    const fetchImpl = async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { method: string };
      calls.push(body.method);
      const results: Record<string, string> = {
        eth_chainId: "0x1",
        eth_blockNumber: "0x10",
        eth_getBalance: "0x2a",
        eth_getCode: "0x",
      };
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: results[body.method] }), { status: 200 });
    };
    const report = await lookupChain(
      { chain: "ethereum", kind: "address", value: "0x0000000000000000000000000000000000000000" },
      { fetchImpl, ethRpc: "https://ethereum-rpc.publicnode.com" },
    );
    expect(report.summary.balanceWei).toBe("42");
    expect(calls).not.toContain("eth_sendRawTransaction");
    await expect(lookupChain({ chain: "ethereum", kind: "address", value: "file:///etc/passwd" }, { fetchImpl, ethRpc: "https://ethereum-rpc.publicnode.com" })).rejects.toMatchObject({ status: 400 });
  });

  it("refuses a private RPC and a redirect", async () => {
    const fetchImpl = async () => new Response(null, { status: 302, headers: { location: "http://127.0.0.1/" } });
    await expect(
      lookupChain(
        { chain: "ethereum", kind: "address", value: "0x0000000000000000000000000000000000000000" },
        { fetchImpl, ethRpc: "http://127.0.0.1:8545" },
      ),
    ).rejects.toThrow(/not allowed/);
    await expect(
      lookupChain(
        { chain: "ethereum", kind: "transaction", value: `0x${"ab".repeat(32)}` },
        { fetchImpl, ethRpc: "https://cloudflare-eth.com" },
      ),
    ).rejects.toMatchObject({ status: 502 });
  });
});

describe("ai proxy", () => {
  it("refuses loopback hosts and redacts the key from failures", async () => {
    const key = "sk-live-example-value-123456";
    let called = 0;
    const fetchImpl = async () => {
      called += 1;
      throw new Error(`socket hang up ${key}`);
    };
    await expect(
      completeAi(
        { provider: "custom", model: "local", host: "127.0.0.1", messages: [{ role: "user", content: "hi" }] },
        { fetchImpl, lookup: async () => ["127.0.0.1"], key },
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(called).toBe(0);
    try {
      await completeAi(
        { provider: "openai", model: "gpt-4.1-mini", messages: [{ role: "user", content: "hi" }] },
        { fetchImpl, lookup: async () => ["1.1.1.1"], key },
      );
    } catch (error) {
      expect(error).toBeInstanceOf(StatusError);
      expect((error as Error).message).not.toContain(key);
    }
  });

  it("does not follow a provider redirect", async () => {
    let calls = 0;
    const fetchImpl = async (url: string, init: RequestInit) => {
      calls += 1;
      expect(url).toBe("https://api.openai.com/v1/chat/completions");
      expect(init.redirect).toBe("manual");
      const headers = init.headers as Record<string, string>;
      expect(headers.authorization).toContain("Bearer");
      return new Response("", { status: 302, headers: { location: "https://169.254.169.254/" } });
    };
    await expect(
      completeAi(
        { provider: "openai", model: "gpt-4.1-mini", messages: [{ role: "user", content: "hi" }] },
        { fetchImpl, lookup: async () => ["1.1.1.1"], key: "sk-test-value-not-real" },
      ),
    ).rejects.toMatchObject({ status: 502 });
    expect(calls).toBe(1);
  });
});
