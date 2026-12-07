import { defineEventHandler } from "h3";
import { checkDomain } from "../../../shared/domain/check";
import { nodeDns } from "../../dns";
import { readJson, toHttp } from "../../http";

export default defineEventHandler(async (event) => {
  try {
    const body = await readJson(event, 8_000);
    return await checkDomain(body, nodeDns);
  } catch (error) {
    throw toHttp(error);
  }
});
