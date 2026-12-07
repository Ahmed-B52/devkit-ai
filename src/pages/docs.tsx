import { Link, Outlet } from "@tanstack/react-router";
import { SiteFooter, SiteHeader } from "../components/ui";

const links = [
  ["/docs", "Overview"],
  ["/docs/quickstart", "Quickstart"],
  ["/docs/contracts", "Contracts"],
  ["/docs/generation", "Generation"],
  ["/docs/mocking", "Mocking"],
  ["/docs/reading", "Reading"],
  ["/docs/domain", "Domain"],
  ["/docs/chain", "Chain"],
  ["/docs/security", "Security model"],
] as const;

export function DocsLayout() {
  return (
    <div className="min-h-screen" id="content">
      <div className="h-px bg-brass" />
      <SiteHeader />
      <div className="mx-auto grid max-w-6xl gap-10 px-6 py-12 md:grid-cols-[200px_1fr]">
        <nav className="flex flex-wrap gap-3 md:block">
          {links.map(([to, label]) => (
            <Link key={to} to={to} activeOptions={{ exact: true }} className="block py-1 text-sm text-paper-dim" activeProps={{ className: "block py-1 text-sm text-brass" }}>
              {label}
            </Link>
          ))}
        </nav>
        <article className="quire-prose">
          <Outlet />
        </article>
      </div>
      <SiteFooter />
    </div>
  );
}

export function DocsOverview() {
  return (
    <>
      <h1>The contract, and the work beside it.</h1>
      <p>
        Most API tools assume the contract is a file you upload somewhere else. Devkit treats the contract as the document on the desk. From that document it writes a typed client, pulls a mock response, and keeps the security reading, the sending domain, and any public chain reference in the same margin.
      </p>
      <p>
        The generator does not need a model. The model pass is optional, bring-your-own-key, and never the only path. If the browser exposes a local language model, that path stays on the device.
      </p>
      <h2>What you can do today</h2>
      <ul>
        <li>Parse OpenAPI 3 JSON or YAML, a JSON Schema document, or a small Zod module.</li>
        <li>Emit <code>types.ts</code>, <code>schemas.ts</code>, and <code>client.ts</code>.</li>
        <li>Ask the in-app mock route for a response derived from the schema.</li>
        <li>Read a focused security lint of the contract.</li>
        <li>Check MX, SPF, DMARC, and DKIM for a public hostname.</li>
        <li>Look up an Ethereum or Bitcoin address or transaction, read-only.</li>
        <li>Save the contract in this browser with PGLite.</li>
      </ul>
    </>
  );
}

export function DocsQuickstart() {
  return (
    <>
      <h1>Quickstart</h1>
      <p>Devkit is a Vite application with a Nitro server. Node 22 or newer is enough.</p>
      <ol className="list-decimal">
        <li><code>npm install</code></li>
        <li><code>npm run dev</code> and open the printed local URL.</li>
        <li>Choose Open the desk. The Harbor Ledger specimen is already loaded.</li>
        <li>Open Generate for the fair copy, Mock to pull a response, and Reading for the lint.</li>
      </ol>
      <p>
        To enable the optional server key for the model pass, set <code>DEVKIT_PROVIDER_KEY</code> and <code>DEVKIT_PROVIDER_HOST</code> to the key and its HTTPS hostname. The desk works without either setting. See <code>.env.example</code>. Never commit a real key.
      </p>
      <p>
        <Link to="/app">Open the desk</Link> when the dev server is running.
      </p>
    </>
  );
}

export function DocsContracts() {
  return (
    <>
      <h1>Contracts</h1>
      <p>
        Auto mode detects a Zod import, then an OpenAPI 3 document, then a JSON Schema. You can force the kind from the Contract page. Documents are limited to 200 KB. Zod source is limited to 20 KB.
      </p>
      <h2>OpenAPI</h2>
      <p>
        Devkit reads OpenAPI 3 paths, operations, parameters, JSON bodies, local <code>#/components/schemas</code> references, and servers. Remote <code>$ref</code> URLs are not fetched. That is deliberate: a reference must not become a server-side request.
      </p>
      <h2>Zod</h2>
      <p>
        The Zod reader uses a TypeScript parser and walks the syntax tree. It understands <code>z.object</code>, scalars, <code>z.array</code>, <code>z.enum</code>, <code>z.literal</code>, and the chains <code>optional</code>, <code>nullable</code>, <code>int</code>, <code>uuid</code>, <code>email</code>, <code>url</code>, and <code>datetime</code>. Literal <code>.min</code>, <code>.max</code>, <code>.regex</code>, and <code>.default</code> values are kept as metadata. <code>.refine</code> and any function argument are rejected and never called.
      </p>
      <p>
        OpenAPI <code>allOf</code> is merged for objects and local refs. <code>oneOf</code> and <code>anyOf</code> stay as a short union. A remote <code>$ref</code> is still not fetched.
      </p>
      <h2>JSON Schema</h2>
      <p>A standalone schema becomes one named type, plus any local <code>$defs</code>. It can be generated and mocked. It has no HTTP operations, so the client file stays a shell.</p>
    </>
  );
}

export function DocsGeneration() {
  return (
    <>
      <h1>Generation</h1>
      <p>
        Generate writes three files. <code>types.ts</code> holds interfaces. <code>schemas.ts</code> holds Zod 4 objects. <code>client.ts</code> holds a small <code>fetch</code> wrapper and one function per operation. Paths are assembled with <code>JSON.stringify</code> and <code>encodeURIComponent</code>. The generator inserts a space into any <code>*/</code> in titles, versions, and descriptions before putting them in comments.
      </p>
      <p>
        The model pass sends that draft, plus a short summary, to a provider you choose. The system prompt is fixed on the server. The reply is shown as text. Devkit does not evaluate it.
      </p>
      <h2>Providers</h2>
      <ul>
        <li>OpenAI, Anthropic, Groq, and OpenRouter, each pinned to its official HTTPS origin.</li>
        <li>A custom public HTTPS host, limited to <code>/v1/chat/completions</code>, after a DNS check that refuses private and loopback addresses.</li>
        <li>An in-browser model, when <code>LanguageModel</code> or the legacy <code>self.ai</code> prompt API is present.</li>
      </ul>
      <p>Without a key and without a browser model, the fair copy is the result. That is the product, not a fallback banner.</p>
    </>
  );
}

export function DocsMocking() {
  return (
    <>
      <h1>Mocking</h1>
      <p>
        The mock route accepts the parsed contract, not a script. It validates the contract with Zod, finds the operation or named schema, and walks the tree. Field names and formats choose ordinary values: an email looks like an email, an amount looks like money, an address looks like an address. Enums pick one of their values. Depth is capped. There is no expression language.
      </p>
      <p>
        The desk shows that walk immediately, and the same function runs again on <code>POST /api/mock/invoke</code> when you rehearse. A hold and a fault are applied in the browser after the round trip. They do not ask the server to sleep or to fail. The request inspector and the curl command describe the call the contract itself would make.
      </p>
    </>
  );
}

export function DocsReading() {
  return (
    <>
      <h1>Reading</h1>
      <p>The reading is a small rule set aimed at mistakes that show up in real specs. It is not a full Spectral ruleset. Load the faulty Harbor draft on the Reading page to see it fire.</p>
      <table>
        <thead>
          <tr><th>Rule</th><th>Level</th><th>What it means</th></tr>
        </thead>
        <tbody>
          <tr><td>https-only</td><td>error</td><td>A server URL is not HTTPS.</td></tr>
          <tr><td>server-private-host</td><td>error</td><td>The server host is loopback or otherwise non-public.</td></tr>
          <tr><td>missing-security</td><td>error</td><td>An operation inherits no security scheme.</td></tr>
          <tr><td>query-credential</td><td>error</td><td>A query parameter looks like a credential.</td></tr>
          <tr><td>undeclared-path-param</td><td>error</td><td>A <code>{"{param}"}</code> has no parameter declaration.</td></tr>
          <tr><td>auth-disabled</td><td>warn</td><td>Authentication is explicitly cleared on a non-health route.</td></tr>
          <tr><td>missing-error-response</td><td>warn</td><td>No 4xx or 5xx response is documented.</td></tr>
          <tr><td>secret-example</td><td>warn</td><td>A credential field carries an example value.</td></tr>
          <tr><td>public-health</td><td>note</td><td><code>GET /health</code> is explicitly public.</td></tr>
        </tbody>
      </table>
    </>
  );
}

export function DocsDomain() {
  return (
    <>
      <h1>Domain</h1>
      <p>
        The domain check is a mail-posture reading: MX, SPF from apex TXT, DMARC from <code>_dmarc</code>, and DKIM for the selectors you name or a short default list. It runs through Nitro so the browser is not asked to do DNS.
      </p>
      <p>
        Hostnames must be public DNS names. Loopback, link-local, unique-local, documentation, and <code>.example</code> names are refused before any lookup. If the name resolves only to a private address, the route stops and does not return the address. The route is rate limited.
      </p>
    </>
  );
}

export function DocsChain() {
  return (
    <>
      <h1>Chain</h1>
      <p>
        Some contracts name a settlement address or a transaction. The chain panel resolves those references against public read-only endpoints. Ethereum uses an allowlisted HTTPS JSON-RPC host. Bitcoin uses the Blockstream HTTP API. The method list is fixed: balance, code size, chain id, block number, transaction summary, receipt status. Calldata is dropped. There is no wallet, no key, and no send method.
      </p>
      <p>The client cannot choose the RPC URL. An optional <code>DEVKIT_ETH_RPC_URL</code> must already be on the allowlist.</p>
    </>
  );
}

export function DocsSecurity() {
  return (
    <>
      <h1>Security model</h1>
      <p>
        Every API body is Zod-validated. Responses rendered by the desk are validated again before they reach the page, and React renders them as text. The production content security policy does not allow inline scripts or <code>unsafe-eval</code>. WebAssembly is permitted with <code>wasm-unsafe-eval</code> so PGLite can run. Development adds <code>unsafe-inline</code> only because Vite’s React refresh injects an inline module; the production policy does not.
      </p>
      <p>
        Provider keys are not written to PGLite, to logs, or to the repository. Remembering a key encrypts it with AES-GCM under a non-extractable key in IndexedDB. The proxy refuses redirects, times out, and redacts the key from errors. See <code>SECURITY.md</code> for reporting a vulnerability.
      </p>
    </>
  );
}
