import { describe, expect, it } from "vitest";
import { mockEvent } from "h3";
import invoke from "../server/api/mock/invoke.post";
import { mockContract } from "../shared/mock/generate";
import { deskCurl, problemDocument, requestView, shellSingle } from "../shared/mock/preview";
import { parseContract } from "../shared/parse";
import { HARBOR_OPENAPI } from "../shared/specimen";
import { acceptContract, type Contract, type SchemaNode } from "../shared/contract";

const generationLimit = /mock exceeds the generation limit/;

function schemaWithFields(child: SchemaNode, count: number): SchemaNode {
  return { type: "object", properties: Object.fromEntries(
    Array.from({ length: count }, (_, i) => [`field${i}`, child]),
  ) };
}

function contractWithResponse(schemas: Contract["schemas"]): Contract {
  return acceptContract({
    title: "Mock limits",
    version: "1",
    kind: "openapi",
    schemas,
    operations: [{
      id: "readItems",
      method: "get",
      path: "/items",
      summary: "",
      security: "public",
      parameters: [],
      responseStatus: 200,
      response: schemas[0].schema,
      hasErrorResponse: false,
    }],
    servers: [],
    securityNames: [],
    warnings: [],
  });
}

describe("mock preview", () => {
  it("shares the visit limit across reference branches and resets it for each mock", () => {
    const schemas = Array.from({ length: 4 }, (_, level) => ({
      name: `Level${level}`,
      schema: schemaWithFields(level === 3 ? { type: "null" } : { type: "object", ref: `Level${level + 1}` }, 8),
    }));
    const contract = contractWithResponse(schemas);
    expect(() => mockContract(contract, { schemaName: "Level0" })).toThrow(generationLimit);
    expect(() => mockContract(contract, { operationId: "readItems" })).toThrow(generationLimit);
    const smaller = mockContract(contract, { schemaName: "Level1" }, 7);
    expect(smaller.body).toHaveProperty("field0.field0.field0", null);
    expect(mockContract(contract, { schemaName: "Level1" }, 7)).toEqual(smaller);
  });

  it("rejects an oversized JSON body even when generation needs few visits", async () => {
    const contract = contractWithResponse([
      { name: "Root", schema: schemaWithFields({ type: "object", ref: "Row" }, 14) },
      { name: "Row", schema: schemaWithFields({ type: "string", example: "界".repeat(200) }, 32) },
    ]);
    expect(() => mockContract(contract, { operationId: "readItems" })).toThrow(generationLimit);
    const event = mockEvent("http://127.0.0.1/api/mock/invoke", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ contract, operationId: "readItems" }),
    });
    await expect(invoke(event)).rejects.toMatchObject({
      status: 400,
      message: expect.stringMatching(generationLimit),
    });
  });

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
