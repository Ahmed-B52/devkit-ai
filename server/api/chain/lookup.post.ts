import { defineEventHandler } from "h3";
import { DEFAULT_ETH_RPC, lookupChain } from "../../../shared/chain/lookup";
import { assertAllowlistedRpc } from "../../../shared/security/ssrf";
import { StatusError } from "../../../shared/errors";
import { readJson, toHttp } from "../../http";

export default defineEventHandler(async (event) => {
  try {
    const configured = process.env.DEVKIT_ETH_RPC_URL;
    const ethRpc = configured ? assertAllowlistedRpc(configured) : DEFAULT_ETH_RPC;
    const body = await readJson(event, 4_000);
    return await lookupChain(body, { fetchImpl: (input, init) => fetch(input, init), ethRpc });
  } catch (error) {
    if (!(error instanceof StatusError) && error instanceof Error && /not allowed/.test(error.message)) {
      throw toHttp(new StatusError(500, "RPC URL is not allowed."));
    }
    throw toHttp(error);
  }
});
