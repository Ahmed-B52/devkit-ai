import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { defineEventHandler } from "h3";
import { Agent } from "undici";
import { completeAi } from "../../../shared/ai/complete";
import { redactSecrets } from "../../../shared/security/redact";
import { getServerCredential } from "../../ai-credential";
import { StatusError } from "../../../shared/errors";
import { readJson, toHttp } from "../../http";

const MAX_KEY_LENGTH = 512;

export default defineEventHandler(async (event) => {
  const headerKey = event.req.headers.get("x-devkit-key")?.trim() || undefined;
  const serverCredential = getServerCredential();
  let dispatcher: Agent | undefined;
  try {
    if (headerKey && (headerKey.length > MAX_KEY_LENGTH || /[^\x21-\x7e]/.test(headerKey))) {
      throw new StatusError(400, "The provider key header is not valid.");
    }
    const body = await readJson(event, 48_000);
    return await completeAi(body, {
      fetchImpl: (input, init, addresses) => {
        const approved = addresses.map((address) => ({ address, family: isIP(address) }));
        // Keep the URL hostname for TLS; every socket attempt uses this request's checked addresses.
        dispatcher = new Agent({
          connect: {
            lookup(_host, options, callback) {
              const candidates = options.family ? approved.filter(({ family }) => family === options.family) : approved;
              const first = candidates[0];
              if (!first) {
                callback(new Error("No approved provider address for this connection."), "");
              } else if (options.all) {
                callback(null, candidates);
              } else {
                callback(null, first.address, first.family);
              }
            },
          },
        });
        const options = { ...init, dispatcher };
        return fetch(input, options);
      },
      lookup: async (host) => (await lookup(host, { all: true, verbatim: true })).map((row) => row.address),
      key: headerKey,
      serverCredential,
    });
  } catch (error) {
    const secrets = [headerKey, serverCredential?.key].filter((item): item is string => Boolean(item));
    if (error instanceof Error) error.message = redactSecrets(error.message, secrets);
    throw toHttp(error);
  } finally {
    await dispatcher?.destroy();
  }
});
