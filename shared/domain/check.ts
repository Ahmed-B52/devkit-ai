import { z } from "zod";
import { StatusError, formatIssues } from "../errors";
import { assertPublicAddresses, blockedHostnameReason, normalizeHost } from "../security/ssrf";
import { stripControls } from "../text";

const selectorSchema = z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/);

export const domainRequestSchema = z.strictObject({
  host: z.string().min(1).max(253),
  dkimSelectors: z.array(selectorSchema).max(8).optional(),
});

export type DomainReport = {
  host: string;
  mx: { exchange: string; priority: number }[];
  spf: { present: boolean; records: string[] };
  dmarc: { present: boolean; record: string | null; policy: string | null };
  dkim: { selector: string; present: boolean; record: string | null }[];
  notes: string[];
};

export type DnsDeps = {
  lookup: (host: string) => Promise<string[]>;
  resolveMx: (host: string) => Promise<{ exchange: string; priority: number }[]>;
  resolveTxt: (host: string) => Promise<string[][]>;
};

const DEFAULT_SELECTORS = ["google", "selector1", "selector2", "s1", "s2", "k1", "default"];

export async function checkDomain(input: unknown, dns: DnsDeps): Promise<DomainReport> {
  const parsed = domainRequestSchema.safeParse(input);
  if (!parsed.success) throw new StatusError(400, formatIssues(parsed.error.issues));
  const host = normalizeHost(parsed.data.host);
  const reason = blockedHostnameReason(host);
  if (reason) throw new StatusError(400, reason);
  let addresses: string[];
  try {
    addresses = await withTimeout(dns.lookup(host), 5_000, "lookup");
  } catch {
    return emptyReport(host, ["The hostname did not resolve."]);
  }
  try {
    assertPublicAddresses(addresses);
  } catch (error) {
    throw new StatusError(400, error instanceof Error ? error.message : "That hostname is not a public address.");
  }
  const notes: string[] = [];
  const mx = (await optional(dns.resolveMx(host), [] as { exchange: string; priority: number }[], notes, "MX")).slice(0, 50);
  const txt = (await optional(dns.resolveTxt(host), [] as string[][], notes, "TXT")).slice(0, 50);
  const spfRecords = txt.map(joinTxt).filter((record) => record.toLowerCase().startsWith("v=spf1")).slice(0, 5);
  const dmarcTxt = (await optional(dns.resolveTxt(`_dmarc.${host}`), [] as string[][], notes, "DMARC")).slice(0, 50);
  const dmarcRecord = dmarcTxt.map(joinTxt).find((record) => record.toLowerCase().startsWith("v=dmarc1")) ?? null;
  const selectors = (parsed.data.dkimSelectors?.length ? parsed.data.dkimSelectors : DEFAULT_SELECTORS).slice(0, 8);
  const dkim = [];
  for (const selector of selectors) {
    const rows = (await optional(dns.resolveTxt(`${selector}._domainkey.${host}`), [] as string[][], notes, `DKIM ${selector}`)).slice(0, 50);
    const record = rows.map(joinTxt).find((item) => item.toLowerCase().startsWith("v=dkim1")) ?? null;
    dkim.push({ selector, present: Boolean(record), record: record ? clipRecord(record) : null });
  }
  return {
    host,
    mx: mx
      .map((row) => ({ exchange: row.exchange.slice(0, 253), priority: row.priority }))
      .sort((a, b) => a.priority - b.priority)
      .slice(0, 20),
    spf: { present: spfRecords.length > 0, records: spfRecords.map(clipRecord) },
    dmarc: {
      present: Boolean(dmarcRecord),
      record: dmarcRecord ? clipRecord(dmarcRecord) : null,
      policy: dmarcPolicy(dmarcRecord),
    },
    dkim,
    notes: notes.slice(0, 12),
  };
}

function emptyReport(host: string, notes: string[]): DomainReport {
  return {
    host,
    mx: [],
    spf: { present: false, records: [] },
    dmarc: { present: false, record: null, policy: null },
    dkim: [],
    notes,
  };
}

function joinTxt(chunks: string[]): string {
  return stripControls(chunks.join("")).slice(0, 2000);
}

function clipRecord(value: string): string {
  return value.slice(0, 500);
}

function dmarcPolicy(record: string | null): string | null {
  if (!record) return null;
  const match = /(?:^|;)\s*p\s*=\s*(none|quarantine|reject)/i.exec(record);
  return match?.[1]?.toLowerCase() ?? null;
}

async function optional<T>(work: Promise<T>, fallback: T, notes: string[], label: string): Promise<T> {
  try {
    return await withTimeout(work, 5_000, label);
  } catch {
    notes.push(`${label} lookup did not return a record.`);
    return fallback;
  }
}

function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(label));
      },
    );
  });
}
