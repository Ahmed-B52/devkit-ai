# Architecture

Devkit is one document with two readings. The public reading is the site: what the desk is, how to run it, and what it refuses to do. The working reading is the app: the contract on the left, the fair copy and the mock on the right. Both are routes in the same Vite build. Nitro serves the API and, with the Vercel preset, the files a host will ship.

The split that matters is not “frontend” and “backend”. It is code that is safe to run in either place, and code that is allowed to touch the network.

## What is shared

`shared/` is imported by the browser, the Nitro routes, and the tests. It has no `node:dns`, no DOM, and no PGLite. Parsers turn OpenAPI, JSON Schema, or a Zod subset into one Zod-checked contract. The generator and the mock walker are pure functions of that contract. The linter is too. Because the walker is pure, the desk can show a proof on every keystroke and the server can run the identical function when a rehearsal is requested. There is one implementation, not a client guess checked later against a different server.

A contract is a closed object: title, version, kind, named schemas, operations, servers, security scheme names, and warnings. Schema nodes are JSON types, not functions. A local `$ref` is a name. A remote `$ref` becomes a warning and an empty object. Nothing in the parser fetches it.

## What stays on the server

`server/` is the only place that resolves DNS, calls an Ethereum RPC, calls Blockstream, or forwards a model request. Each route reads a size-capped body, parses JSON with a depth limit, and validates with Zod. Unknown fields are rejected.

| Route | Purpose | What it will not do |
| --- | --- | --- |
| `POST /api/mock/invoke` | Walk a validated contract and return JSON | Run a script, sleep, or invent a status the client asked it to fake |
| `POST /api/domain/check` | MX, SPF, DMARC, DKIM | Query loopback, link-local, or `.example` names, or return private addresses |
| `POST /api/chain/lookup` | Read-only Ethereum or Bitcoin summary | Accept a client-chosen RPC URL, or call any method outside the allowlist |
| `POST /api/ai/complete` | Pass a draft to the provider the user named | Send the server key to a host other than `DEVKIT_PROVIDER_HOST`, follow a redirect, log the key, or store it |
| `GET /api/ai/status` | Say whether a server key is configured | Return the key |
| `GET /api/health` | Liveness | — |

Middleware on `/api/*` rate-limits and sets the security headers. The limiter uses an Upstash-compatible REST store when `DEVKIT_KV_REST_API_URL` and `DEVKIT_KV_REST_API_TOKEN` are set (the Vercel KV names `KV_REST_API_URL` and `KV_REST_API_TOKEN` are accepted too). Without them, or if that store errors, the limiter falls back to memory for the current instance. The token is not logged. The store URL must be HTTPS and must not be a private or documentation host. The same header map is attached to `/**` in the Nitro route rules so static files on the Vercel CDN carry them too. Production `script-src` is `'self' 'wasm-unsafe-eval'`. It does not include `unsafe-eval` or `unsafe-inline`. Development adds `unsafe-inline` only because Vite’s React refresh injects an inline module; that exception is not what the production build emits.

Latency and fault controls on the mock desk are not parameters of the API. The browser waits, or it substitutes a problem document, after a normal mock response. A timeout rehearsal does not call the server at all. The server cannot be asked to hang.

## What stays in the browser

The desk state is Zustand: the source text, the parsed contract, the generated files, the lint notes. The provider key is not in that store. It is a variable in the tab, or AES-GCM ciphertext in IndexedDB under a non-extractable key.

PGLite keeps saved contracts and readings. Migrations `001_projects` and `002_readings` record themselves in `schema_migrations`. Projects can be saved and opened again. Lint, domain, and chain checks can be written into `readings` and listed on the desk.

PGLite’s Emscripten runtime compiles a few of its own constants with JavaScript `eval`. That is not contract source, but a page CSP that forbids `unsafe-eval` still blocks it. The database therefore runs in a dedicated module worker, `src/workers/pglite.ts`, served at `/pglite-worker.js` with its own content security policy. That policy allows `'unsafe-eval'` and `'wasm-unsafe-eval'` for the worker only. The document that renders the desk does not. Chrome applies the worker response’s policy to the worker, which was checked separately: a strict page cannot `eval`, and a worker or frame whose own response allows `unsafe-eval` can. The worker does not receive generated TypeScript or Zod source as code. SQL is parameterized. The tradeoff is a larger trusted surface inside one same-origin worker we ship, in exchange for not granting `unsafe-eval` to the rest of the site.

## How a request becomes a proof

1. The editor stores source text.
2. `parseContract` produces a contract or an error string. No second parser runs on the server for the instant proof.
3. `mockContract` walks the operation’s response schema. Field names and formats choose ordinary values. The result is rendered as text.
4. `requestView` builds the method, URL, headers, and body the contract’s own server would see, and a curl command whose arguments are single-quoted.
5. Rehearse posts the contract to `/api/mock/invoke`. The route validates it again and walks it again. The displayed rehearsal is that body, delayed or replaced only in the page.

Generated TypeScript is a string. Download uses a `Blob`. The page never assigns it to `innerHTML` and never evaluates it.

## What this version is not

### Supported contract matrix

| Input | Supported | Refused |
| --- | --- | --- |
| OpenAPI 3 paths, JSON bodies, parameters, servers | Yes | Swagger 2 |
| Local `#/components/schemas` and `#/$defs` refs | Yes, including inside `allOf` | Remote `$ref` URLs, which are not fetched |
| `allOf` | Merged when the branches are objects or local refs | More than eight branches |
| `oneOf` / `anyOf` | Kept as a union of up to eight branches | Discriminator mapping |
| `enum`, `nullable`, `format` | Yes | Binary and custom formats beyond a label |
| Zod `object`, scalars, `array`, `enum`, `literal` | Yes | `refine`, `transform`, `lazy`, `union` as a call |
| Zod `.min`, `.max`, `.regex`, `.default` with literals | Stored as metadata | Function defaults, which are not called |
| Zod `.optional`, `.nullable`, `.int`, `.uuid`, `.email`, `.url`, `.datetime` | Yes | `.catch`, `.brand`, `.pipe` |

Chain lookups are summaries, not explorers. The in-browser model runs only when the runtime exposes one. Live calls to OpenAI, Anthropic, Groq, and OpenRouter are covered by mocked request and response tests, not by a live key.

Those limits are the shape of the desk, not a backlog disguised as a feature. The security boundary is the part that should stay boring: validate, render as text, do not eval user input, do not follow redirects, and send caller-supplied keys only to the selected provider and the server key only to the operator-configured host.
