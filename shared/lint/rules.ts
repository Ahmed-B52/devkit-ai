import type { Contract, SchemaNode } from "../contract";
import { isNonPublicServerHost } from "../security/ssrf";

export type Finding = {
  id: string;
  severity: "error" | "warn" | "note";
  message: string;
  location: string;
};

const SECRET_NAME = /api[-_]?key|password|passwd|secret|credential|access[-_]?token|(^|[-_])token($|[-_])/i;

export function lintContract(contract: Contract): Finding[] {
  const findings: Finding[] = [];
  if (contract.servers.length === 0 && contract.kind === "openapi") {
    findings.push({
      id: "missing-server",
      severity: "note",
      message: "The document does not name a server.",
      location: "servers",
    });
  }
  contract.servers.forEach((server, index) => {
    let url: URL;
    try {
      url = new URL(server);
    } catch {
      findings.push({
        id: "server-url",
        severity: "error",
        message: "A server URL could not be read.",
        location: `servers[${index}]`,
      });
      return;
    }
    if (url.protocol !== "https:") {
      findings.push({
        id: "https-only",
        severity: "error",
        message: "Serve the API over HTTPS.",
        location: server,
      });
    }
    if (isNonPublicServerHost(url.hostname)) {
      findings.push({
        id: "server-private-host",
        severity: "error",
        message: "This server host is loopback, link-local, or otherwise not public.",
        location: server,
      });
    }
  });

  for (const operation of contract.operations) {
    const place = `${operation.method.toUpperCase()} ${operation.path}`;
    const health = operation.path === "/health" && operation.method === "get";
    if (operation.security === "public" && health) {
      findings.push({
        id: "public-health",
        severity: "note",
        message: "The liveness route is explicitly public.",
        location: place,
      });
    } else if (operation.security === "public") {
      findings.push({
        id: "auth-disabled",
        severity: "warn",
        message: "Authentication is explicitly disabled on this operation.",
        location: place,
      });
    } else if (operation.security === "inherit" && contract.securityNames.length === 0 && !health) {
      findings.push({
        id: "missing-security",
        severity: "error",
        message: "This operation inherits no security scheme.",
        location: place,
      });
    }
    if (!operation.hasErrorResponse && !health) {
      findings.push({
        id: "missing-error-response",
        severity: "warn",
        message: "Document at least one 4xx or 5xx response.",
        location: place,
      });
    }
    const declared = new Set(operation.parameters.filter((parameter) => parameter.where === "path").map((parameter) => parameter.name));
    for (const match of operation.path.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)) {
      const name = match[1];
      if (name && !declared.has(name)) {
        findings.push({
          id: "undeclared-path-param",
          severity: "error",
          message: `Path parameter {${name}} is not declared.`,
          location: place,
        });
      }
    }
    for (const parameter of operation.parameters) {
      if (parameter.where === "query" && SECRET_NAME.test(parameter.name)) {
        findings.push({
          id: "query-credential",
          severity: "error",
          message: "Do not put credentials in the query string. They leak into logs and history.",
          location: `${place} ?${parameter.name}`,
        });
      }
      noteSecretExample(findings, parameter.name, parameter.schema, `${place} ${parameter.name}`);
    }
    if (operation.requestBody) walkSecrets(findings, operation.requestBody, `${place} body`);
    if (operation.response) walkSecrets(findings, operation.response, `${place} response`);
  }

  for (const schema of contract.schemas) walkSecrets(findings, schema.schema, schema.name);
  return findings;
}

function walkSecrets(findings: Finding[], node: SchemaNode, location: string, seen = new Set<string>()): void {
  if (node.ref) {
    if (seen.has(node.ref)) return;
    seen.add(node.ref);
  }
  for (const [key, child] of Object.entries(node.properties ?? {})) {
    noteSecretExample(findings, key, child, `${location}.${key}`);
    walkSecrets(findings, child, `${location}.${key}`, seen);
  }
  if (node.items) walkSecrets(findings, node.items, `${location}[]`, seen);
}

function noteSecretExample(findings: Finding[], name: string, node: SchemaNode, location: string): void {
  if (!SECRET_NAME.test(name)) return;
  if (typeof node.example !== "string" || node.example.length === 0) return;
  findings.push({
    id: "secret-example",
    severity: "warn",
    message: "An example on a credential field will be copied into docs and clients. Use a placeholder.",
    location,
  });
}
