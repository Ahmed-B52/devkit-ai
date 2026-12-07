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
| `POST /api/ai/complete` | Pass a draft to the provider the user named | Follow a redirect, log the key, or store it |
| `GET /api/ai/status` | Say whether a server key is configured | Return the key |
| `GET /api/health` | Liveness | — |

Middleware on `/api/*` rate-limits per process and sets the security headers. The same header map is attached to `/**` in the Nitro route rules so static files on the Vercel CDN carry them too. Production `script-src` is `'self' 'wasm-unsafe-eval'`. It does not include `unsafe-eval` or `unsafe-inline`. Development adds `unsafe-inline` only because Vite’s React refresh injects an inline module; that exception is not what the production build emits.

Latency and fault controls on the mock desk are not parameters of the API. The browser waits, or it substitutes a problem document, after a normal mock response. A timeout rehearsal does not call the server at all. The server cannot be asked to hang.

## What stays in the browser

The desk state is Zustand: the source text, the parsed contract, the generated files, the lint notes. The provider key is not in that store. It is a variable in the tab, or AES-GCM ciphertext in IndexedDB under a non-extractable key.

PGLite keeps saved contracts. Migrations `001_projects` and `002_readings` record themselves in `schema_migrations`. Projects can be saved and opened again. The readings table exists for a later history of lint, domain, and chain checks; the UI does not write it yet. PGLite’s own runtime contains an Emscripten `eval` used to install its asm constants. Our CSP does not allow JavaScript `eval`. Saving a project can therefore fail in a strict browser even though the migration tests pass under Node, where CSP does not apply. When that happens the desk keeps working and the save reports that persistence did not.

## How a request becomes a proof

1. The editor stores source text.
2. `parseContract` produces a contract or an error string. No second parser runs on the server for the instant proof.
3. `mockContract` walks the operation’s response schema. Field names and formats choose ordinary values. The result is rendered as text.
4. `requestView` builds the method, URL, headers, and body the contract’s own server would see, and a curl command whose arguments are single-quoted.
5. Rehearse posts the contract to `/api/mock/invoke`. The route validates it again and walks it again. The displayed rehearsal is that body, delayed or replaced only in the page.

Generated TypeScript is a string. Download uses a `Blob`. The page never assigns it to `innerHTML` and never evaluates it.

## What this version is not

OpenAPI support is the subset the parser implements: paths, JSON bodies, parameters, local component schemas, and servers. The Zod reader accepts objects, scalars, arrays, enums, literals, and a few chains. It rejects refinements and anything that would have to be called. Rate limits are per process. Chain lookups are summaries, not explorers. The in-browser model runs only when the runtime exposes one.

Those limits are the shape of the desk, not a backlog disguised as a feature. The security boundary is the part that should stay boring: validate, render as text, do not eval user input, do not follow redirects, and do not send a key anywhere except the provider the user named.
