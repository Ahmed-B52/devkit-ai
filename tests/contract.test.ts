import { describe, expect, it } from "vitest";
import { generate } from "../shared/codegen/emit";
import { lintContract } from "../shared/lint/rules";
import { mockContract } from "../shared/mock/generate";
import { parseContract } from "../shared/parse";
import { parseZodModule } from "../shared/parse/zod-ast";
import { HARBOR_FAULTY, HARBOR_OPENAPI, JSON_SCHEMA_SAMPLE, ZOD_SAMPLE } from "../shared/specimen";

describe("openapi", () => {
  it("parses the harbor specimen and generates a client", async () => {
    const contract = await parseContract(HARBOR_OPENAPI, "openapi");
    expect(contract.operations.map((operation) => operation.id)).toEqual([
      "getHealth",
      "listInvoices",
      "createInvoice",
      "getInvoice",
    ]);
    expect(contract.schemas.map((schema) => schema.name)).toContain("Invoice");
    const findings = lintContract(contract);
    expect(findings.filter((finding) => finding.severity === "error")).toEqual([]);
    const client = generate(contract).find((file) => file.name === "client.ts")?.contents ?? "";
    expect(client).toContain("export function listInvoices");
    expect(client).toContain("export function getInvoice");
    expect(client).toContain('"/invoices/" + encodeURIComponent(invoiceId)');
    const hostile = 'hello"; alert(1);//';
    expect(client.includes(hostile)).toBe(false);
    const mock = mockContract(contract, { operationId: "listInvoices" }, 3);
    const body = mock.body as { invoices: { currency: string; id: string; amount: number }[] };
    expect(body.invoices[0]?.currency).toMatch(/USD|EUR/);
    expect(body.invoices[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(typeof body.invoices[0]?.amount).toBe("number");
  });

  it("does not fetch remote refs and ignores prototype keys", async () => {
    const source = JSON.stringify({
      openapi: "3.0.3",
      info: { title: "Remote", version: "1" },
      paths: {
        "/ping": {
          get: {
            operationId: "ping",
            responses: {
              "200": {
                description: "ok",
                content: { "application/json": { schema: { $ref: "https://evil.example/schema.json" } } },
              },
            },
          },
        },
      },
      components: {
        schemas: {
          __proto__: { type: "object", properties: { admin: { type: "boolean" } } },
          Note: { type: "object", properties: { text: { type: "string" } } },
        },
      },
    });
    const before = ({} as { admin?: boolean }).admin;
    const contract = await parseContract(source, "openapi");
    expect(({} as { admin?: boolean }).admin).toBe(before);
    expect(contract.warnings.some((warning) => /not fetched/i.test(warning))).toBe(true);
    expect(contract.schemas.some((schema) => schema.name === "__proto__")).toBe(false);
  });

  it("flags the faulty draft", async () => {
    const findings = lintContract(await parseContract(HARBOR_FAULTY, "openapi"));
    const ids = new Set(findings.map((finding) => finding.id));
    for (const id of ["https-only", "server-private-host", "auth-disabled", "query-credential", "secret-example", "missing-error-response", "undeclared-path-param", "missing-security"]) {
      expect(ids.has(id), id).toBe(true);
    }
  });
});

describe("coverage", () => {
  it("merges local allOf refs and keeps oneOf branches", async () => {
    const source = `openapi: 3.0.3
info: { title: Merge, version: "1" }
components:
  schemas:
    Named:
      type: object
      required: [id]
      properties:
        id: { type: string }
paths:
  /item:
    post:
      operationId: makeItem
      requestBody:
        content:
          application/json:
            schema:
              allOf:
                - $ref: "#/components/schemas/Named"
                - type: object
                  properties:
                    extra: { type: string, nullable: true }
      responses:
        "200":
          description: ok
          content:
            application/json:
              schema:
                oneOf:
                  - type: string
                    enum: [alpha, beta]
                  - type: integer
`;
    const contract = await parseContract(source, "openapi");
    const body = contract.operations[0]?.requestBody;
    expect(body?.properties?.id?.type).toBe("string");
    expect(body?.properties?.extra?.nullable).toBe(true);
    expect(body?.required).toContain("id");
    expect(contract.operations[0]?.response?.oneOf).toHaveLength(2);
  });

  it("records safe Zod constraints as metadata", () => {
    const contract = parseZodModule(`import { z } from "zod";
export const Name = z.string().min(2).max(8).regex(/^[a-z]+$/).default("ab");
`);
    const schema = contract.schemas[0]?.schema;
    expect(schema?.minLength).toBe(2);
    expect(schema?.maxLength).toBe(8);
    expect(schema?.pattern).toBe("^[a-z]+$");
    expect(schema?.example).toBe("ab");
  });
});

describe("zod and json schema", () => {
  it("reads a zod subset without calling functions", () => {
    const contract = parseZodModule(ZOD_SAMPLE);
    expect(contract.schemas[0]?.name).toBe("Invoice");
    expect(contract.schemas[0]?.schema.properties?.payerEmail?.format).toBe("email");
    const hostile = `import { z } from "zod";
export const S = z.string().default(() => { throw new Error("executed"); });
`;
    expect(() => parseZodModule(hostile)).toThrow(/not executed|Unsupported/);
  });

  it("reads a json schema document", async () => {
    const contract = await parseContract(JSON_SCHEMA_SAMPLE, "auto");
    expect(contract.kind).toBe("json-schema");
    expect(contract.schemas[0]?.schema.properties?.chainId?.type).toBe("integer");
    const files = generate(contract);
    expect(files.find((file) => file.name === "types.ts")?.contents).toContain("export interface Settlement");
  });

  it("keeps delimiters in OpenAPI metadata inside generated comments", async () => {
    const source = JSON.stringify({
      openapi: "3.0.3",
      info: { title: "API */ title", version: "v */ 1" },
      components: {
        schemas: { Note: { type: "string", description: "Direct */ and adjacent **// delimiters" } },
      },
    });
    for (const { name, contents } of generate(await parseContract(source, "openapi"))) {
      expect(contents.match(/\*\//g), name).toHaveLength(name === "types.ts" ? 2 : 1);
      expect(contents).toContain("Generated by Devkit from");
      if (name === "types.ts") expect(contents).toContain("export type Note = string;");
    }
  });

  it("keeps delimiters in a JSON Schema title inside generated banners", async () => {
    const source = JSON.stringify({ title: "Schema */ title", type: "string" });
    for (const { name, contents } of generate(await parseContract(source, "json-schema"))) {
      expect(contents.match(/\*\//g), name).toHaveLength(1);
    }
  });
});
