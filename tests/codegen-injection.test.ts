import ts from "typescript";
import { describe, expect, it } from "vitest";
import { generate } from "../shared/codegen/emit";
import { acceptContract, type Contract, type SchemaNode } from "../shared/contract";
import { requestView, shellSingle } from "../shared/mock/preview";
import { parseContract } from "../shared/parse";
import { commentText, jsString, propertyKey } from "../shared/text";

const PAYLOADS = [
  "*/ globalThis.pwned = 1; /*",
  "**//globalThis.pwned = 1;/**/",
  "*\u200b/ nope",
  'x"; globalThis.pwned = 1; //',
  "x`${globalThis.pwned = 1}`",
  "line one\nline two\rline three\u2028line four\u2029line five",
  "\u2028globalThis.pwned = 1;//",
  "</script><script>alert(1)</script>",
  "'; rm -rf / #",
  "\\",
  "\\u2028",
];

function parseDiagnostics(name: string, source: string): readonly ts.Diagnostic[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  return (file as unknown as { parseDiagnostics: ts.Diagnostic[] }).parseDiagnostics;
}

/** Top-level statements may only be imports, exports of declarations, or function declarations. */
function assertOnlyDeclarations(name: string, source: string) {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  expect(parseDiagnostics(name, source).map((item) => ts.flattenDiagnosticMessageText(item.messageText, "\n"))).toEqual([]);
  for (const statement of file.statements) {
    const ok =
      ts.isImportDeclaration(statement) ||
      ts.isInterfaceDeclaration(statement) ||
      ts.isTypeAliasDeclaration(statement) ||
      ts.isFunctionDeclaration(statement) ||
      (ts.isVariableStatement(statement) && statement.declarationList.declarations.every((d) => d.initializer && ts.isCallExpression(d.initializer)));
    expect(ok, `unexpected top-level statement in ${name}: ${statement.getText(file).slice(0, 80)}`).toBe(true);
  }
  // Nothing may call or reference the payload's marker outside a string literal or comment.
  const stack: ts.Node[] = [file];
  while (stack.length > 0) {
    const node = stack.pop() as ts.Node;
    if (ts.isIdentifier(node)) expect(node.text).not.toBe("pwned");
    node.forEachChild((child) => stack.push(child));
  }
}

function hostileNode(payload: string): SchemaNode {
  return {
    type: "object",
    description: payload,
    properties: {
      [payload]: { type: "string", description: payload, example: payload, enumValues: [payload, `${payload}2`] },
      name: { type: "string", enumValues: [payload], pattern: "(a+)+$", minLength: 1 },
      bad: { type: "string", pattern: "([" },
    },
    required: [payload],
  };
}

function hostileContract(payload: string): Contract {
  return {
    title: payload.slice(0, 100) || "t",
    version: payload.slice(0, 30) || "1",
    kind: "openapi",
    schemas: [{ name: "Thing", schema: hostileNode(payload) }],
    operations: [
      {
        id: "getThing",
        method: "get",
        path: "/things/{thing-id}",
        summary: payload.slice(0, 190),
        security: "public",
        parameters: [
          { name: "thing-id", where: "path", required: true, schema: { type: "string", description: payload, enumValues: [payload] } },
          { name: "q", where: "query", required: false, schema: { type: "string", enumValues: [payload] } },
        ],
        responseStatus: 200,
        response: { type: "object", ref: "Thing" },
        hasErrorResponse: false,
      },
    ],
    servers: [],
    securityNames: [],
    warnings: [],
  };
}

describe("generated code cannot be broken out of by contract text", () => {
  for (const payload of PAYLOADS) {
    it(`stays inert for ${JSON.stringify(payload).slice(0, 40)}`, () => {
      const contract = hostileContract(payload);
      for (const file of generate(contract)) assertOnlyDeclarations(file.name, file.contents);
    });
  }

  it("neutralises nested comment terminators and line terminators in JSDoc", () => {
    expect(commentText("a **//b */ c")).not.toContain("*/");
    expect(commentText("*/*/*/")).not.toContain("*/");
    expect(commentText("x\ny\ru\u2028v\u2029w")).toBe("x y u v w");
    expect(commentText("a".repeat(500))).toHaveLength(200);
  });

  it("escapes U+2028 and U+2029 in string literals and round-trips every value", () => {
    for (const payload of PAYLOADS) {
      const literal = jsString(payload);
      expect(literal).not.toMatch(/[\u2028\u2029\n\r]/);
      expect(JSON.parse(literal)).toBe(payload);
    }
  });

  it("quotes every non-identifier property key and keeps __proto__ out of bare position", () => {
    expect(propertyKey("ok_key")).toBe("ok_key");
    expect(propertyKey("a-b")).toBe('"a-b"');
    expect(propertyKey("a b; evil()")).toBe('"a b; evil()"');
    expect(propertyKey("1abc")).toBe('"1abc"');
    expect(propertyKey("__proto__")).toBe('"__proto__"');
  });

  it("keeps a hostile title and version inside the banner comment", () => {
    const contract = hostileContract("x");
    contract.title = "Evil */ globalThis.pwned = 1; /*";
    contract.version = "**//1";
    const types = generate(contract)[0]?.contents ?? "";
    const banner = types.slice(0, types.indexOf("\n\n"));
    expect(banner).toContain("Generated by Devkit");
    expect(banner.split("*/")).toHaveLength(2);
    expect(banner.trimEnd().endsWith("*/")).toBe(true);
    assertOnlyDeclarations("types.ts", types);
  });

  it("sanitises type and function names that cannot be declared", () => {
    const contract = hostileContract("x");
    contract.schemas = [
      { name: "string", schema: { type: "object", properties: { a: { type: "string" } } } },
      { name: "z", schema: { type: "string" } },
      { name: "Thing", schema: { type: "object", properties: { s: { type: "object", ref: "string" } } } },
    ];
    contract.operations = [
      { ...(contract.operations[0] as Contract["operations"][number]), id: "createClient", response: { type: "object", ref: "string" } },
      { ...(contract.operations[0] as Contract["operations"][number]), id: "createClient", parameters: [
        { name: "client", where: "path", required: true, schema: { type: "string" } },
        { name: "thing-id", where: "path", required: true, schema: { type: "string" } },
        { name: "thing_id", where: "path", required: true, schema: { type: "string" } },
      ] },
    ];
    const files = generate(contract);
    const [types, zod, client] = files.map((file) => file.contents);
    expect(types).toContain("export interface string_");
    expect(zod).toContain("export const z_ =");
    expect(client).toContain("export function createClient_(");
    expect(client).toContain("export function createClient__2(");
    expect(client).toContain("client_2: string");
    for (const file of files) assertOnlyDeclarations(file.name, file.contents);
  });

  it("uses a computed key for __proto__ inside z.object", () => {
    const contract = hostileContract("x");
    contract.schemas = [{ name: "P", schema: { type: "object", properties: { ["__proto__"]: { type: "string" } } } }];
    const zod = generate(contract)[1]?.contents ?? "";
    expect(zod).toContain('["__proto__"]');
  });

  it("drops regexes that do not compile or that nest quantifiers", () => {
    const zod = generate(hostileContract("x"))[1]?.contents ?? "";
    expect(zod).not.toContain("(a+)+$");
    expect(zod).not.toContain('"(["');
  });

  it("holds when the contract arrives through the OpenAPI parser", async () => {
    const payload = "**//globalThis.pwned = 1;//\u2028x";
    const source = JSON.stringify({
      openapi: "3.0.3",
      info: { title: `T ${payload}`, version: `1 ${payload}`.slice(0, 20) },
      paths: {
        "/a/{id}": {
          get: {
            operationId: "getA",
            summary: payload,
            parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", description: payload } }],
            responses: { "200": { description: payload, content: { "application/json": { schema: { $ref: "#/components/schemas/A" } } } } },
          },
        },
      },
      components: {
        schemas: {
          A: {
            type: "object",
            description: payload,
            properties: { [payload.slice(0, 30)]: { type: "string", enum: [payload], description: payload } },
          },
        },
      },
    });
    const contract = acceptContract(await parseContract(source, "openapi"));
    for (const file of generate(contract)) {
      if (process.env.DUMP) console.log(file.contents);
      assertOnlyDeclarations(file.name, file.contents);
    }
  });
});

describe("mock and curl output", () => {
  it("single-quotes hostile text for the shell and drops line separators", () => {
    expect(shellSingle("a'; rm -rf /; echo '")).toBe(`'a'"'"'; rm -rf /; echo '"'"''`);
    expect(shellSingle("a\u2028b\u2029c\u0085d")).toBe("'a b c d'");
  });

  it("fills hyphenated path parameters and encodes them in the curl url", () => {
    const contract = hostileContract("x");
    const operation = contract.operations[0] as Contract["operations"][number];
    operation.parameters = [{ name: "thing-id", where: "path", required: true, schema: { type: "string", example: "a/b'c" } }];
    const view = requestView(contract, operation, 1);
    expect(view.url).toBe("https://api.example/things/a%2Fb'c");
    expect(view.curl).toContain(`'https://api.example/things/a%2Fb'"'"'c'`);
  });
});
