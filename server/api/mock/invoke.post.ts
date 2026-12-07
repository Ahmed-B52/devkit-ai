import { z } from "zod";
import { defineEventHandler } from "h3";
import { acceptContract, contractSchema } from "../../../shared/contract";
import { StatusError, formatIssues } from "../../../shared/errors";
import { isIdent } from "../../../shared/text";
import { mockContract } from "../../../shared/mock/generate";
import { readJson, toHttp } from "../../http";

const requestSchema = z
  .strictObject({
    contract: contractSchema,
    operationId: z.string().optional(),
    schemaName: z.string().optional(),
    seed: z.number().int().min(0).max(1_000_000).optional(),
  })
  .superRefine((value, ctx) => {
    const chosen = Number(Boolean(value.operationId)) + Number(Boolean(value.schemaName));
    if (chosen !== 1) ctx.addIssue({ code: "custom", message: "Choose one mock target." });
    if (value.operationId && !isIdent(value.operationId)) ctx.addIssue({ code: "custom", message: "identifier is not allowed", path: ["operationId"] });
    if (value.schemaName && !isIdent(value.schemaName)) ctx.addIssue({ code: "custom", message: "identifier is not allowed", path: ["schemaName"] });
  });

export default defineEventHandler(async (event) => {
  try {
    const body = await readJson(event, 180_000);
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) throw new StatusError(400, formatIssues(parsed.error.issues));
    const contract = acceptContract(parsed.data.contract);
    return mockContract(contract, { operationId: parsed.data.operationId, schemaName: parsed.data.schemaName }, parsed.data.seed ?? 1);
  } catch (error) {
    throw toHttp(error);
  }
});
