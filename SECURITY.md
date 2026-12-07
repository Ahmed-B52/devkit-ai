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
