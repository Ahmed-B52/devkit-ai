import { describe, expect, it } from "vitest";
import { mockContract } from "../shared/mock/generate";
import { deskCurl, problemDocument, requestView, shellSingle } from "../shared/mock/preview";
import { parseContract } from "../shared/parse";
import { HARBOR_OPENAPI } from "../shared/specimen";
import type { Contract } from "../shared/contract";

describe("mock preview", () => {
  it("fills realistic fields and a copyable curl without breaking the shell", async () => {
    const contract = await parseContract(HARBOR_OPENAPI, "openapi");
    const view = requestView(contract, contract.operations.find((item) => item.id === "createInvoice")!, 2);
    expect(view.method).toBe("POST");
    expect(view.url.startsWith("https://api.harbor.example/invoices")).toBe(true);
    expect(view.curl.startsWith("curl -sS -X POST")).toBe(true);
    expect(view.curl.includes("\nalert")).toBe(false);
    expect(view.body ?? "").toContain("settlementAddress");
    const list = mockContract(contract, { operationId: "listInvoices" }, 4);
    const row = (list.body as { invoices: { payerEmail?: string; amount: number }[] }).invoices[0];
    expect(row?.payerEmail).toMatch(/@example\.com$/);
    expect(row?.amount).toBeGreaterThan(1000);
    const hostile = shellSingle("a'b\nc");
    expect(hostile.includes("\n")).toBe(false);
    expect(hostile.startsWith("'")).toBe(true);
  });

  it("keeps faults declarative and refuses a strange desk origin", () => {
    expect(problemDocument(404).status).toBe(404);
    expect(problemDocument(404).detail.length).toBeGreaterThan(0);
    const contract = {
      title: "T",
      version: "1",
      kind: "openapi" as const,
      schemas: [],
      operations: [],
      servers: [],
      securityNames: [],
      warnings: [],
    };
    const curl = deskCurl("http://127.0.0.1:5173", { operationId: "listInvoices", seed: 1, contract });
    expect(curl).toContain("listInvoices");
    expect(curl).toContain("\"title\":\"T\"");
    expect(() => deskCurl("javascript:alert(1)", { operationId: "listInvoices", seed: 1, contract })).toThrow(/Origin/);
  });

  it("addresses look like addresses when the schema does not pin an example", () => {
    const contract: Contract = {
      title: "Pay",
      version: "1",
      kind: "json-schema",
      schemas: [{
        name: "Pay",
        schema: {
          type: "object",
          properties: { settlementAddress: { type: "string" }, memo: { type: "string" } },
          required: ["settlementAddress", "memo"],
        },
      }],
      operations: [],
      servers: [],
      securityNames: [],
      warnings: [],
    };
    const body = mockContract(contract, { schemaName: "Pay" }, 2).body as { settlementAddress: string; memo: string };
    expect(body.settlementAddress).toMatch(/^0x[0-9a-f]{40}$/);
    expect(body.memo).not.toBe("sample");
  });
});
