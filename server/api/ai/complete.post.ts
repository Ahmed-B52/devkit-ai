import { lookup } from "node:dns/promises";
import { defineEventHandler } from "h3";
import { completeAi } from "../../../shared/ai/complete";
import { redactSecrets } from "../../../shared/security/redact";
import { getServerCredential } from "../../ai-credential";
import { StatusError } from "../../../shared/errors";
import { readJson, toHttp } from "../../http";

const MAX_KEY_LENGTH = 512;

export default defineEventHandler(async (event) => {
  const headerKey = event.req.headers.get("x-devkit-key")?.trim() || undefined;
  const serverCredential = getServerCredential();
  try {
    if (headerKey && (headerKey.length > MAX_KEY_LENGTH || /[^\x21-\x7e]/.test(headerKey))) {
      throw new StatusError(400, "The provider key header is not valid.");
    }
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
