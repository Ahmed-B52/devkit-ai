import { describe, expect, it } from "vitest";
import { parseContract } from "../shared/parse";
import { generate } from "../shared/codegen/emit";
import { mockContract } from "../shared/mock/generate";
import { SCHEMA_BUDGET } from "../shared/parse/schema";

// A small document that would expand to billions of nodes if every $ref were followed.
function fanoutDocument(levels: number, width: number): string {
  const schemas: Record<string, unknown> = {};
  for (let level = 0; level < levels; level += 1) {
    const properties: Record<string, unknown> = {};
    for (let index = 0; index < width; index += 1) {
      properties[`p${index}`] = level + 1 < levels ? { allOf: [{ $ref: `#/components/schemas/L${level + 1}` }] } : { type: "string" };
    }
    schemas[`L${level}`] = { type: "object", properties };
  }
  return JSON.stringify({ openapi: "3.0.3", info: { title: "Fanout", version: "1" }, paths: {}, components: { schemas } });
}

function countNodes(node: unknown): number {
  if (!node || typeof node !== "object") return 0;
  let total = 1;
  for (const value of Object.values(node)) total += countNodes(value);
  return total;
}

describe("$ref fanout limits (CWE-400)", () => {
  it("bounds total schema expansion for a fanout document", async () => {
    const started = Date.now();
    const contract = await parseContract(fanoutDocument(12, 40), "openapi");
    expect(Date.now() - started).toBeLessThan(3_000);
    expect(contract.schemas.reduce((sum, schema) => sum + countNodes(schema.schema), 0)).toBeLessThan(SCHEMA_BUDGET.nodes * 8);
    expect(contract.warnings.join(" ")).toMatch(/too large|Too many|truncated/);
  });

  it("stops a circular allOf chain instead of recursing", async () => {
    const source = JSON.stringify({
      openapi: "3.0.3",
      info: { title: "Cycle", version: "1" },
      paths: {},
      components: {
        schemas: {
          A: { allOf: [{ $ref: "#/components/schemas/B" }], properties: { a: { type: "string" } } },
          B: { allOf: [{ $ref: "#/components/schemas/A" }], properties: { b: { type: "string" } } },
          Self: { allOf: [{ $ref: "#/components/schemas/Self" }] },
        },
      },
    });
    const contract = await parseContract(source, "openapi");
    expect(contract.schemas.map((schema) => schema.name)).toEqual(expect.arrayContaining(["A", "B", "Self"]));
    expect(contract.warnings.join(" ")).toContain("circular");
  });

  it("generates code and mocks from a fanout document within limits", async () => {
    const contract = await parseContract(fanoutDocument(12, 40), "openapi");
    expect(generate(contract).join("").length).toBeLessThan(2_000_000);
    let size = 0;
    try {
      size = JSON.stringify(mockContract(contract, { schemaName: "L0" }).body).length;
    } catch (error) {
      expect(String(error)).toMatch(/generation limit/);
    }
    expect(size).toBeLessThan(256 * 1024);
  });

  it("handles a YAML alias bomb without expanding it", async () => {
    const lines = ["a: &a [x, x, x, x, x, x, x, x, x]"];
    for (let i = 0; i < 12; i += 1) lines.push(`${String.fromCharCode(98 + i)}: &${String.fromCharCode(98 + i)} [*${i === 0 ? "a" : String.fromCharCode(97 + i)}, *${i === 0 ? "a" : String.fromCharCode(97 + i)}, *${i === 0 ? "a" : String.fromCharCode(97 + i)}]`);
    const source = `openapi: 3.0.3\ninfo: {title: Bomb, version: "1"}\npaths: {}\nx-bomb:\n${lines.map((line) => `  ${line}`).join("\n")}\n`;
    await expect(parseContract(source, "openapi")).rejects.toThrow(/alias/i);
  });
});
