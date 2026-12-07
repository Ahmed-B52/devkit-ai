import { Link } from "@tanstack/react-router";
import { generate } from "../../shared/codegen/emit";
import { parseOpenApi } from "../../shared/parse/openapi";
import { HARBOR_OPENAPI } from "../../shared/specimen";
import { SiteFooter, SiteHeader } from "../components/ui";

const preview = generate(parseOpenApi(HARBOR_OPENAPI)).find((file) => file.name === "client.ts")?.contents ?? "";
const previewLines = preview.split("\n").slice(0, 26).join("\n");

export function HomePage() {
  return (
    <div className="min-h-screen" id="content">
      <div className="h-px bg-brass" />
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-6 pt-16 pb-20 md:pt-24">
        <p className="text-[0.68rem] tracking-[0.24em] text-brass uppercase">Devkit · a contract desk</p>
        <h1 className="mt-5 max-w-4xl font-serif text-[3.4rem] leading-[0.92] font-medium tracking-[-0.03em] md:text-[5.6rem]">
          A fair copy<br />of the contract.
        </h1>
        <p className="mt-8 max-w-xl text-lg leading-8 text-paper-dim">
          Paste an OpenAPI document, a JSON Schema, or a Zod module. Devkit writes the client, pulls a mock from the schema, and keeps the security reading, the domain, and any public chain address in the same margin.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link to="/app" className="bg-brass px-5 py-3 text-sm text-ink no-underline motion-safe:transition-colors hover:bg-brass-2">Open the desk</Link>
          <Link to="/docs/quickstart" className="border border-paper/20 px-5 py-3 text-sm text-paper no-underline motion-safe:transition-colors hover:border-brass">Quickstart</Link>
        </div>
        <ol className="mt-16 grid gap-px border border-paper/10 bg-paper/10 md:grid-cols-3">
          <li className="bg-ink px-6 py-7">
            <p className="font-mono text-xs text-brass">01</p>
            <h2 className="mt-3 font-serif text-2xl">No key required</h2>
            <p className="mt-2 text-sm leading-6 text-paper-dim">The fair copy is deterministic. A model can refine it. The desk still works if you never add one.</p>
          </li>
          <li className="bg-ink px-6 py-7">
            <p className="font-mono text-xs text-brass">02</p>
            <h2 className="mt-3 font-serif text-2xl">Nothing is executed</h2>
            <p className="mt-2 text-sm leading-6 text-paper-dim">Specs are parsed. Zod is read as syntax. Mocks walk the tree. Generated TypeScript is shown and downloaded.</p>
          </li>
          <li className="bg-ink px-6 py-7">
            <p className="font-mono text-xs text-brass">03</p>
            <h2 className="mt-3 font-serif text-2xl">Keys stay put</h2>
            <p className="mt-2 text-sm leading-6 text-paper-dim">A provider key lives in memory, or encrypted in this browser. The server forwards it only to the provider you chose.</p>
          </li>
        </ol>
        <section className="mt-16 grid items-start gap-10 border-t border-paper/10 pt-10 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <p className="text-[0.68rem] tracking-[0.22em] text-brass uppercase">Specimen · Harbor Ledger</p>
            <p className="mt-4 text-paper-dim">This is the generator, run on the included OpenAPI document. It is not a hand-typed sample.</p>
            <p className="mt-6 text-sm text-paper-dim">Press g then m inside the desk to open the mock. The proof updates before the server answers.</p>
          </div>
          <figure className="border border-paper/10 bg-ink-2">
            <figcaption className="border-b border-paper/10 px-4 py-2 font-mono text-[0.68rem] tracking-[0.16em] text-brass uppercase">client.ts</figcaption>
            <pre className="overflow-auto p-4 text-xs leading-5"><code>{previewLines}</code></pre>
          </figure>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
