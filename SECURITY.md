# Security policy

## Reporting

If you believe you found a vulnerability in Devkit, please report it privately through GitHub private vulnerability reporting once this repository is public. Do not open a public issue for an undisclosed security bug.

Include what you did, what you expected, and what happened. A proof of concept against a local `npm run dev` is enough. Give the maintainers 90 days to ship a fix before any public write-up. You will be credited unless you ask not to be.

## In scope

- Cross-site scripting in the site or the desk
- Server-side request forgery in the domain, chain, or AI routes
- Leakage of a provider key into logs, storage, or a response
- Code execution of a contract, a Zod module, or a model draft inside the app
- Authentication or rate-limit bugs that let an untrusted caller use the server as an open proxy

## Out of scope

- Vulnerabilities in a third-party model provider, a public RPC, or Blockstream
- A user who downloads generated TypeScript and runs it themselves. The desk does not run it. Review the file first.
- Denial of service against a deployment you do not operate
- Issues that require a compromised browser profile or a malicious extension

## What the app promises

Input is validated with Zod. HTML is rendered as text. Production CSP does not allow inline scripts or `unsafe-eval`. Provider keys are memory-only or encrypted in the browser. The server forwards a key only to the configured provider, refuses redirects, and redacts the key from errors. DNS and RPC destinations are allowlisted or checked against private address ranges.

Rate limiting is per process. On a multi-instance host it is a backstop, not a global quota.

## Supported versions

Security fixes apply to the default branch of this repository.

## Resource limits

- Upstream responses (AI provider, chain RPC, block explorer, shared rate-limit store) are read through `shared/security/bounded.ts`, which caps the decoded size and cancels the stream at the cap. This covers gzip, deflate and brotli bombs; Content-Length alone is never trusted.
- Schema parsing has a document-wide node and `allOf` expansion budget (`SCHEMA_BUDGET` in `shared/parse/schema.ts`) plus cycle detection, so a small document cannot fan out into a huge tree. Mock generation has its own visit and byte budgets.
- API responses are sent with `Cache-Control: no-store`.
