# Devkit

A fair copy of an API contract. The client, the mock, and the notes in the margin are the same desk.

Devkit is a website and an application in one codebase. Paste OpenAPI 3, a JSON Schema, or a small Zod module. It writes a typed client without a model, mocks the response by walking the schema, and will lint the spec, check a public mail domain, or read a chain address when the contract names one. Generated code is shown and downloaded. It is not run.

## The problem

A spec leaves the editor and falls apart. The client is generated in one tool, the mock lives in another, the lint is a CI log, and the domain or settlement address in the schema is a third tab. A hosted assistant will rewrite the file if you paste it into a chat that also wants the key.

## What it does

- Parses OpenAPI 3 JSON or YAML, a JSON Schema document, or a documented Zod subset. Remote `$ref` URLs are not fetched. Zod source is parsed as syntax.
- Writes `types.ts`, `schemas.ts`, and `client.ts`.
- Shows a mock immediately, from the same walker the server uses, with a request inspector and a curl command.
- Rehearses that mock through `POST /api/mock/invoke`. A hold or a fault is applied in the page afterward. The server is not asked to sleep or to fail.
- Lints HTTP servers, missing auth, credentials in query strings, secret-looking examples, and undeclared path parameters.
- Checks MX, SPF, DMARC, and DKIM for a public hostname.
- Looks up an Ethereum or Bitcoin address or transaction on fixed public read-only APIs. No wallet, no signing, no send.
- Optionally refines the draft through OpenAI, Anthropic, Groq, OpenRouter, a public OpenAI-compatible host, or a browser model when the runtime has one.
- Stores the contract in this browser with PGLite.

## Quickstart

Node.js 22 or newer.

```bash
npm install
npm run dev
```

Open the printed URL. **Open the desk**. Harbor Ledger is already loaded.

| Where | What you should see |
| --- | --- |
| Generate | `client.ts` for list, create, and get |
| Mock | A response that changes with the seed, before you rehearse |
| Reading | A clear margin. Load the faulty draft to see the rules |
| Domain | `github.com` returns MX, SPF, and DMARC |
| Chain | The zero address returns a balance, read-only |

Inside the desk, `?` lists shortcuts. `g` then `m` opens the mock.

![Home](docs/images/home.png)

![Mock desk](docs/images/mock.png)

The first picture is the top of the site. The second is the mock desk on Harbor Ledger: the request, a curl command, and a schema walk that is already filled in before the server rehearsal.

```bash
npm test
npm run lint
npm run typecheck
npm run build
```

Copy `.env.example` to `.env` only if you want the server to hold a provider key or to pin an allowlisted Ethereum RPC. Leave both blank otherwise. Do not commit `.env`.

## Compared with the tools it sits beside

| | Devkit | OpenAPI Generator | Prism | Spectral | Postman |
| --- | --- | --- | --- | --- | --- |
| Typed client from a spec | Yes | Yes | No | No | Generated from collections |
| Works before you create an account | Yes | Yes | Yes | Yes | The full product expects an account |
| Mock from the schema, no script | Yes | No | Yes, with its own template language | No | Scripts and examples |
| Spec lint in the same desk | A short, opinionated reading | No | No | Yes, and broader | Light |
| Mail posture and a read-only chain lookup beside the spec | Yes | No | No | No | No |
| Model pass without storing the key | Optional, browser or one proxy hop | No | No | No | Their cloud |

Spectral remains the linter to use in CI if you want a large ruleset. Devkit’s reading is the one you can see while the mock is on screen. Prism is a mock server. Devkit’s mock is a walker you can also curl, not a second runtime that evaluates templates.

## Keys

The fair copy does not need one. A key typed into the desk stays in memory for the tab. “Remember on this device” encrypts it with AES-GCM under a non-extractable key in IndexedDB. A key supplied by the caller goes to the selected provider. To enable the optional server key, set both `DEVKIT_PROVIDER_KEY` and `DEVKIT_PROVIDER_HOST` (the exact HTTPS hostname, such as `api.openai.com`, without a scheme, port, or path). The proxy uses the server key only for requests that opt in and target that host. Other hosts require a caller-supplied key. The proxy refuses redirects and strips the key from errors.

## Roadmap

- Write lint, domain, and chain results into the `readings` table. Projects can already be saved and opened.
- A broader OpenAPI subset, still without remote references.
- More chains, still read-only.
- The rate limiter uses Upstash or Vercel KV when `DEVKIT_KV_REST_API_URL` and `DEVKIT_KV_REST_API_TOKEN` (or the `KV_REST_API_*` names) are set, and memory otherwise.
- An embedded agent that calls these desk tools and only proposes a diff. Not in this version.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). The design of the desk is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Security reports go through [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
