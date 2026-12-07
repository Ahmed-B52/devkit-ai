import { lookup, resolveMx, resolveTxt } from "node:dns/promises";
import type { DnsDeps } from "../shared/domain/check";

export const nodeDns: DnsDeps = {
  async lookup(host) {
    const rows = await lookup(host, { all: true, verbatim: true });
    return rows.map((row) => row.address);
  },
  async resolveMx(host) {
    const rows = await resolveMx(host);
    return rows.map((row) => ({ exchange: row.exchange, priority: row.priority }));
  },
  async resolveTxt(host) {
    return resolveTxt(host);
  },
};
