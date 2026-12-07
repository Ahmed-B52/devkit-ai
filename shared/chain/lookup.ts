import { z } from "zod";
import { StatusError, formatIssues } from "../errors";
import { IDENTITY_ENCODING, readBoundedJson } from "../security/bounded";
import { assertAllowlistedRpc } from "../security/ssrf";

export const chainRequestSchema = z.strictObject({
  chain: z.enum(["ethereum", "bitcoin"]),
  kind: z.enum(["address", "transaction"]),
  value: z.string().min(1).max(120),
});

export const DEFAULT_ETH_RPC = "https://ethereum-rpc.publicnode.com";

export type ChainReport = {
  chain: "ethereum" | "bitcoin";
  kind: "address" | "transaction";
  value: string;
  summary: Record<string, string | number | null>;
  note: string;
};

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

// Decoded-size ceiling for any upstream chain response (CWE-409).
const MAX_UPSTREAM_BYTES = 256 * 1024;

export async function lookupChain(input: unknown, deps: { fetchImpl: FetchLike; ethRpc: string }): Promise<ChainReport> {
  const parsed = chainRequestSchema.safeParse(input);
  if (!parsed.success) throw new StatusError(400, formatIssues(parsed.error.issues));
  const rpc = assertAllowlistedRpc(deps.ethRpc);
  if (parsed.data.chain === "ethereum") return ethereum(parsed.data.kind, parsed.data.value.trim(), deps.fetchImpl, rpc);
  return bitcoin(parsed.data.kind, parsed.data.value.trim(), deps.fetchImpl);
}

async function ethereum(kind: "address" | "transaction", value: string, fetchImpl: FetchLike, rpc: string): Promise<ChainReport> {
  if (kind === "address") {
    if (!/^0x[0-9a-fA-F]{40}$/.test(value)) throw new StatusError(400, "Enter an Ethereum address.");
    const [chainId, block, balance, code] = await Promise.all([
      rpcCall(fetchImpl, rpc, "eth_chainId", []),
      rpcCall(fetchImpl, rpc, "eth_blockNumber", []),
      rpcCall(fetchImpl, rpc, "eth_getBalance", [value, "latest"]),
      rpcCall(fetchImpl, rpc, "eth_getCode", [value, "latest"]),
    ]);
    const codeHex = typeof code === "string" ? code : "0x";
    return {
      chain: "ethereum",
      kind,
      value,
      summary: {
        chainId: hexQuantity(chainId),
        blockNumber: hexQuantity(block),
        balanceWei: hexQuantity(balance),
        codeBytes: codeHex === "0x" ? 0 : Math.max(0, (codeHex.length - 2) / 2),
      },
      note: "Read-only JSON-RPC summary. Devkit does not sign, send, or hold a wallet.",
    };
  }
  if (!/^0x[0-9a-fA-F]{64}$/.test(value)) throw new StatusError(400, "Enter an Ethereum transaction hash.");
  const tx = await rpcCall(fetchImpl, rpc, "eth_getTransactionByHash", [value]);
  const receipt = await rpcCall(fetchImpl, rpc, "eth_getTransactionReceipt", [value]);
  const transaction = asRecord(tx);
  const proof = asRecord(receipt);
  return {
    chain: "ethereum",
    kind,
    value,
    summary: {
      hash: text(transaction.hash),
      from: text(transaction.from),
      to: text(transaction.to),
      valueWei: hexQuantity(transaction.value),
      blockNumber: hexQuantity(transaction.blockNumber),
      status: hexQuantity(proof.status),
    },
    note: "Read-only JSON-RPC summary. Calldata is omitted. Devkit does not sign or send.",
  };
}

async function bitcoin(kind: "address" | "transaction", value: string, fetchImpl: FetchLike): Promise<ChainReport> {
  if (kind === "address") {
    const address = bitcoinAddress(value);
    const payload = await getJson(fetchImpl, `https://blockstream.info/api/address/${encodeURIComponent(address)}`);
    const stats = asRecord(asRecord(payload).chain_stats);
    return {
      chain: "bitcoin",
      kind,
      value: address,
      summary: {
        fundedTxoSum: numberText(stats.funded_txo_sum),
        spentTxoSum: numberText(stats.spent_txo_sum),
        txCount: numberText(stats.tx_count),
      },
      note: "Read-only Blockstream summary. Devkit does not sign, send, or hold a wallet.",
    };
  }
  if (!/^[0-9a-fA-F]{64}$/.test(value)) throw new StatusError(400, "Enter a Bitcoin transaction id.");
  const payload = await getJson(fetchImpl, `https://blockstream.info/api/tx/${encodeURIComponent(value.toLowerCase())}`);
  const tx = asRecord(payload);
  const status = asRecord(tx.status);
  return {
    chain: "bitcoin",
    kind,
    value: value.toLowerCase(),
    summary: {
      txid: text(tx.txid),
      fee: numberText(tx.fee),
      confirmed: status.confirmed === true ? "yes" : "no",
    },
    note: "Read-only Blockstream summary. Devkit does not sign or send.",
  };
}

function bitcoinAddress(value: string): string {
  const trimmed = value.trim();
  if (/^bc1[a-z0-9]{11,71}$/.test(trimmed.toLowerCase()) && trimmed.toLowerCase() === trimmed) return trimmed;
  if (/^bc1[a-z0-9]{11,71}$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/^[13][1-9A-HJ-NP-Za-km-z]{25,39}$/.test(trimmed)) return trimmed;
  throw new StatusError(400, "Enter a Bitcoin address.");
}

async function rpcCall(fetchImpl: FetchLike, rpc: string, method: string, params: unknown[]): Promise<unknown> {
  const allowed = new Set(["eth_chainId", "eth_blockNumber", "eth_getBalance", "eth_getCode", "eth_getTransactionByHash", "eth_getTransactionReceipt"]);
  if (!allowed.has(method)) throw new StatusError(400, "That RPC method is not available.");
  const response = await fetchImpl(rpc, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(8_000),
    headers: { accept: "application/json", "content-type": "application/json", "user-agent": "devkit-ai/0.1", ...IDENTITY_ENCODING },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (response.status >= 300 && response.status < 400) throw new StatusError(502, "Upstream redirect was refused.");
  if (!response.ok) throw new StatusError(502, "Upstream request failed.");
  const payload = await readBoundedJson(response, MAX_UPSTREAM_BYTES);
  if (!payload || typeof payload !== "object" || !("result" in payload)) throw new StatusError(502, "Upstream response was not readable.");
  return (payload as { result: unknown }).result;
}

async function getJson(fetchImpl: FetchLike, url: string): Promise<unknown> {
  const response = await fetchImpl(url, {
    method: "GET",
    redirect: "manual",
    signal: AbortSignal.timeout(8_000),
    headers: { accept: "application/json", "user-agent": "devkit-ai/0.1", ...IDENTITY_ENCODING },
  });
  if (response.status >= 300 && response.status < 400) throw new StatusError(502, "Upstream redirect was refused.");
  if (!response.ok) throw new StatusError(502, "Upstream request failed.");
  return readBoundedJson(response, MAX_UPSTREAM_BYTES);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string | null {
  return typeof value === "string" ? value.slice(0, 80) : null;
}

function numberText(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string" && /^\d+$/.test(value)) return value.slice(0, 40);
  return "0";
}

function hexQuantity(value: unknown): string {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]+$/.test(value)) return "0";
  try {
    return BigInt(value).toString(10);
  } catch {
    return "0";
  }
}
