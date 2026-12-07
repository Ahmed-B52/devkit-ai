import { lookup } from "node:dns/promises";
import { defineEventHandler } from "h3";
import { completeAi } from "../../../shared/ai/complete";
import { redactSecrets } from "../../../shared/security/redact";
import { getServerCredential } from "../../ai-credential";
import { readJson, toHttp } from "../../http";

export default defineEventHandler(async (event) => {
  const headerKey = event.req.headers.get("x-devkit-key") ?? undefined;
  const serverCredential = getServerCredential();
  try {
    const body = await readJson(event, 48_000);
    return await completeAi(body, {
      fetchImpl: (input, init) => fetch(input, init),
      lookup: async (host) => (await lookup(host, { all: true, verbatim: true })).map((row) => row.address),
      key: headerKey,
      serverCredential,
    });
  } catch (error) {
    const secrets = [headerKey, serverCredential?.key].filter((item): item is string => Boolean(item));
    if (error instanceof Error) error.message = redactSecrets(error.message, secrets);
    throw toHttp(error);
  }
});
