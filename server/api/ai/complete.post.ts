import { lookup } from "node:dns/promises";
import { defineEventHandler } from "h3";
import { completeAi } from "../../../shared/ai/complete";
import { redactSecrets } from "../../../shared/security/redact";
import { readJson, toHttp } from "../../http";

export default defineEventHandler(async (event) => {
  const headerKey = event.req.headers.get("x-devkit-key") ?? undefined;
  const serverKey = process.env.DEVKIT_PROVIDER_KEY;
  try {
    const body = await readJson(event, 48_000);
    return await completeAi(body, {
      fetchImpl: (input, init) => fetch(input, init),
      lookup: async (host) => (await lookup(host, { all: true, verbatim: true })).map((row) => row.address),
      key: headerKey,
      serverKey,
    });
  } catch (error) {
    const secrets = [headerKey, serverKey].filter((item): item is string => Boolean(item));
    if (error instanceof Error) error.message = redactSecrets(error.message, secrets);
    throw toHttp(error);
  }
});
