import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { providers, buildRefineMessages } from "../../shared/ai/complete";
import { StatusError } from "../../shared/errors";
import { mockContract } from "../../shared/mock/generate";
import { deskCurl, faultStatuses, problemDocument, requestView, type FaultStatus } from "../../shared/mock/preview";
import { Button, CodeBlock, EmptyState, Field, Notice, PageIntro, downloadText, inputClass } from "../components/ui";
import { aiResponseSchema, aiStatusSchema, chainResponseSchema, domainResponseSchema, getJson, mockResponseSchema, postJson } from "../lib/api";
import { browserModelAvailable, completeInBrowser } from "../lib/browser-model";
import { getSessionKey, openSecret, sealSecret, setSessionKey, browserStore, forgetSecret } from "../lib/keys";
import { useDesk } from "../lib/store";

async function rememberReading(kind: "lint" | "domain" | "chain" | "mock", summary: string, payload: unknown): Promise<string> {
  const dbModule = await import("../lib/db");
  const db = await dbModule.getDb();
  const text = JSON.stringify(payload);
  await dbModule.insertReading(db, { kind, summary: summary.slice(0, 500), payload: text.slice(0, 200_000) });
  return dbModule.persistenceMode() === "indexeddb" ? "Saved in this browser." : "Saved for this session only.";
}

export function DeskPage() {
  const contract = useDesk((state) => state.contract);
  const findings = useDesk((state) => state.findings);
  const error = useDesk((state) => state.error);
  const [fingerprint, setFingerprint] = useState("");
  const loadSaved = useDesk((state) => state.loadSaved);
  const [projects, setProjects] = useState<{ id: string; name: string; source_kind: "openapi" | "json-schema" | "zod"; source: string }[]>([]);
  const [readings, setReadings] = useState<{ id: string; kind: string; summary: string; created_at: string }[]>([]);
  const [persistence, setPersistence] = useState("checking");
  const source = useDesk((state) => state.source);

  useEffect(() => {
    let cancelled = false;
    void crypto.subtle.digest("SHA-256", new TextEncoder().encode(source)).then((buffer) => {
      if (cancelled) return;
      const hex = [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
      setFingerprint(hex.slice(0, 12));
    });
    return () => {
      cancelled = true;
    };
  }, [source]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const dbModule = await import("../lib/db");
        const db = await dbModule.getDb();
        const rows = await dbModule.listProjects(db);
        const notes = await dbModule.listReadings(db);
        if (!cancelled) {
          setProjects(rows);
          setReadings(notes);
          setPersistence(dbModule.persistenceMode() === "indexeddb" ? "saved in this browser" : "memory only for this session");
        }
      } catch {
        if (!cancelled) setPersistence("memory only for this session");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const errors = findings.filter((finding) => finding.severity === "error").length;
  return (
    <section>
      <p className="text-xs tracking-[0.18em] text-brass uppercase">Desk</p>
      <h1 className="mt-2 font-serif text-4xl font-medium tracking-tight">{contract?.title ?? "No contract loaded"}</h1>
      {error ? <Notice tone="clay">{error}</Notice> : null}
      <dl className="mt-8 grid gap-6 sm:grid-cols-3">
        <div>
          <dt className="text-sm text-paper-dim">Version</dt>
          <dd className="font-serif text-2xl">{contract?.version ?? "—"}</dd>
        </div>
        <div>
          <dt className="text-sm text-paper-dim">Operations</dt>
          <dd className="font-serif text-2xl">{contract?.operations.length ?? 0}</dd>
        </div>
        <div>
          <dt className="text-sm text-paper-dim">Reading</dt>
          <dd className="font-serif text-2xl">{errors === 0 ? "Clear" : `${errors} errors`}</dd>
        </div>
      </dl>
      <p className="mt-6 text-sm text-paper-dim">Fingerprint {fingerprint || "…"} · {persistence}</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link to="/app/generate" className="bg-brass px-4 py-2 text-sm text-ink no-underline">Fair copy</Link>
        <Link to="/app/mock" className="border border-paper/20 px-4 py-2 text-sm no-underline">Pull a mock</Link>
        <Link to="/app/lint" className="border border-paper/20 px-4 py-2 text-sm no-underline">Read the notes</Link>
      </div>
      <h2 className="mt-12 font-serif text-2xl">Saved readings</h2>
      {readings.length === 0 ? (
        <EmptyState title="No readings stored">
          Save a lint note, or run a domain or chain check. Those results are written to the readings table in this browser.
        </EmptyState>
      ) : (
        <ul className="mt-3 space-y-2 text-sm">
          {readings.map((reading) => (
            <li key={reading.id} className="border-b border-paper/10 py-2">
              <span className="text-brass">{reading.kind}</span> {reading.summary}
              <span className="block text-xs text-paper-dim">{reading.created_at}</span>
            </li>
          ))}
        </ul>
      )}
      <h2 className="mt-12 font-serif text-2xl">Saved in this browser</h2>
      {projects.length === 0 ? (
        <EmptyState title="Nothing is saved yet">
          Open Contract, keep the Harbor specimen or paste your own, and save it. The list appears here the next time the desk mounts.
        </EmptyState>
      ) : (
        <ul className="mt-3 space-y-2 text-sm">
          {projects.map((project) => (
            <li key={project.id}>
              <button type="button" className="text-left text-brass" onClick={() => loadSaved(project.source, project.source_kind)}>
                {project.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ContractPage() {
  const source = useDesk((state) => state.source);
  const kind = useDesk((state) => state.kind);
  const contract = useDesk((state) => state.contract);
  const error = useDesk((state) => state.error);
  const setSource = useDesk((state) => state.setSource);
  const setKind = useDesk((state) => state.setKind);
  const load = useDesk((state) => state.load);
  const [name, setName] = useState("Harbor Ledger");
  const [note, setNote] = useState("");

  async function save() {
    if (!contract) return;
    try {
      const dbModule = await import("../lib/db");
      const db = await dbModule.getDb();
      await dbModule.insertProject(db, { name, sourceKind: contract.kind, source });
      setNote(dbModule.persistenceMode() === "indexeddb" ? "Saved in this browser." : "Saved for this session only.");
    } catch (caught) {
      setNote(caught instanceof Error ? caught.message : "Could not save.");
    }
  }

  return (
    <section>
      <p className="text-xs tracking-[0.18em] text-brass uppercase">Contract</p>
      <h1 className="mt-2 font-serif text-4xl">The document on the desk</h1>
      <div className="mt-6 flex flex-wrap gap-2">
        <Button tone="ghost" onClick={() => load("harbor")}>Harbor</Button>
        <Button tone="ghost" onClick={() => load("faulty")}>Faulty draft</Button>
        <Button tone="ghost" onClick={() => load("zod")}>Zod sample</Button>
        <Button tone="ghost" onClick={() => load("json")}>JSON Schema</Button>
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-[160px_1fr]">
        <Field id="kind" label="Kind">
          <select id="kind" className={inputClass} value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
            <option value="auto">Auto</option>
            <option value="openapi">OpenAPI</option>
            <option value="json-schema">JSON Schema</option>
            <option value="zod">Zod</option>
          </select>
        </Field>
        <Field id="source" label="Source">
          <textarea id="source" className={`${inputClass} min-h-72 font-mono text-sm`} value={source} onChange={(event) => setSource(event.target.value)} spellCheck={false} />
        </Field>
      </div>
      {error ? <Notice tone="clay">{error}</Notice> : <Notice tone="moss">{contract ? `${contract.operations.length} operations, ${contract.schemas.length} schemas.` : "Reading…"}</Notice>}
      {contract?.warnings.slice(0, 6).map((warning) => <Notice key={warning}>{warning}</Notice>)}
      <div className="mt-6 flex flex-wrap items-end gap-3">
        <Field id="project-name" label="Save as">
          <input id="project-name" className={inputClass} value={name} onChange={(event) => setName(event.target.value)} maxLength={120} />
        </Field>
        <Button onClick={() => void save()}>Save in this browser</Button>
      </div>
      {note ? <Notice>{note}</Notice> : null}
      <ul className="mt-8 space-y-2 text-sm">
        {contract?.operations.map((operation) => (
          <li key={operation.id} className="border-b border-paper/10 py-2">
            <span className="text-brass">{operation.method.toUpperCase()}</span> {operation.path}
            <span className="text-paper-dim"> · {operation.summary}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function GeneratePage() {
  const files = useDesk((state) => state.files);
  const contract = useDesk((state) => state.contract);
  const modelDraft = useDesk((state) => state.modelDraft);
  const setModelDraft = useDesk((state) => state.setModelDraft);
  const [active, setActive] = useState<"types.ts" | "schemas.ts" | "client.ts">("client.ts");
  const [provider, setProvider] = useState("openai");
  const [model, setModel] = useState("gpt-4.1-mini");
  const [host, setHost] = useState("");
  const [keyInput, setKeyInput] = useState("");
  const [remember, setRemember] = useState(false);
  const [useServerKey, setUseServerKey] = useState(false);
  const [serverKey, setServerKey] = useState(false);
  const [browserReady, setBrowserReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    void getJson("/api/ai/status", aiStatusSchema).then((status) => setServerKey(status.serverKey)).catch(() => setServerKey(false));
    void browserModelAvailable().then(setBrowserReady);
    void browserStore()
      .then((store) => openSecret(store, "provider"))
      .then((stored) => {
        if (stored) setSessionKey(stored);
      })
      .catch(() => undefined);
  }, []);

  const current = files.find((file) => file.name === active);
  async function refine() {
    if (!contract || !current) return;
    setBusy(true);
    setMessage("");
    try {
      if (provider === "browser") {
        const summary = `${contract.title} ${contract.version}`;
        const text = await completeInBrowser(buildRefineMessages(summary, current.contents)[0]?.content ?? current.contents);
        setModelDraft(text);
        setMessage("Local model draft. It is text only.");
        return;
      }
      const key = keyInput.trim() || getSessionKey();
      if (key) setSessionKey(key);
      if (remember && key) {
        const store = await browserStore();
        await sealSecret(store, "provider", key);
      }
      const summary = `${contract.title} ${contract.version}`;
      const result = await postJson("/api/ai/complete", {
        provider,
        model,
        host: provider === "custom" ? host : undefined,
        useServerKey,
        messages: buildRefineMessages(summary, current.contents),
      }, aiResponseSchema, key);
      setModelDraft(result.text);
      setKeyInput("");
      setMessage("Model draft received. Review it before use. Devkit did not run it.");
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "The model pass failed.");
    } finally {
      setBusy(false);
    }
  }

  async function forget() {
    setSessionKey(null);
    setKeyInput("");
    try {
      const store = await browserStore();
      await forgetSecret(store, "provider");
      setMessage("The remembered key was removed from this browser.");
    } catch {
      setMessage("The in-memory key was cleared.");
    }
  }

  return (
    <section>
      <p className="text-xs tracking-[0.18em] text-brass uppercase">Generate</p>
      <h1 className="mt-2 font-serif text-4xl">Fair copy</h1>
      <p className="mt-3 max-w-2xl text-sm text-paper-dim">This file is produced by the deterministic generator. A model can refine the draft. Neither result is executed.</p>
      <div className="mt-4 flex gap-2">
        {(["types.ts", "schemas.ts", "client.ts"] as const).map((name) => (
          <Button key={name} tone={active === name ? "brass" : "ghost"} onClick={() => setActive(name)}>{name}</Button>
        ))}
      </div>
      <CodeBlock code={current?.contents ?? "Load a contract first."} label={active} />
      {current ? <div className="mt-3"><Button tone="ghost" onClick={() => downloadText(active, current.contents)}>Download</Button></div> : null}
      <h2 className="mt-10 font-serif text-2xl">Model pass</h2>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Field id="provider" label="Provider">
          <select id="provider" className={inputClass} value={provider} onChange={(event) => {
            const next = event.target.value;
            setProvider(next);
            const preset = providers.find((item) => item.id === next);
            if (preset) setModel(preset.model);
          }}>
            <option value="browser">In-browser model {browserReady ? "" : "(not detected)"}</option>
            {providers.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </Field>
        <Field id="model" label="Model">
          <input id="model" className={inputClass} value={model} onChange={(event) => setModel(event.target.value)} autoComplete="off" />
        </Field>
        {provider === "custom" ? (
          <Field id="host" label="Public host">
            <input id="host" className={inputClass} value={host} onChange={(event) => setHost(event.target.value)} placeholder="api.example.net" autoComplete="off" />
          </Field>
        ) : null}
        {provider !== "browser" ? (
          <Field id="provider-key" label="Provider key">
            <input id="provider-key" className={inputClass} type="password" value={keyInput} onChange={(event) => setKeyInput(event.target.value)} autoComplete="off" spellCheck={false} />
          </Field>
        ) : null}
      </div>
      {provider !== "browser" ? (
        <div className="mt-3 flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} /> Remember on this device</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={useServerKey} onChange={(event) => setUseServerKey(event.target.checked)} disabled={!serverKey} /> Use server key {serverKey ? "" : "(not configured)"}</label>
        </div>
      ) : null}
      <div className="mt-4 flex gap-2">
        <Button onClick={() => void refine()}>{busy ? "Working…" : "Refine draft"}</Button>
        <Button tone="ghost" onClick={() => void forget()}>Forget key</Button>
      </div>
      {message ? <Notice>{message}</Notice> : <Notice>No key is required for the fair copy above.</Notice>}
      {modelDraft ? <CodeBlock code={modelDraft} label="Model draft" /> : null}
    </section>
  );
}

export function MockPage() {
  const contract = useDesk((state) => state.contract);
  const [target, setTarget] = useState("operation:listInvoices");
  const [seed, setSeed] = useState(1);
  const [hold, setHold] = useState(0);
  const [fault, setFault] = useState<"none" | "timeout" | FaultStatus>("none");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [rehearsal, setRehearsal] = useState("");
  useEffect(() => {
    const ids = new Set((contract?.operations ?? []).map((operation) => `operation:${operation.id}`));
    for (const schema of contract?.schemas ?? []) ids.add(`schema:${schema.name}`);
    if (!ids.has(target)) {
      const first = ids.values().next().value;
      if (first) setTarget(first);
    }
  }, [contract, target]);

  const preview = useMemo(() => {
    if (!contract) return null;
    const [kind, id] = target.split(":");
    if (!id) return null;
    try {
      if (kind === "schema") {
        return { response: mockContract(contract, { schemaName: id }, seed), request: null as ReturnType<typeof requestView> | null };
      }
      const operation = contract.operations.find((item) => item.id === id);
      if (!operation) return null;
      return { response: mockContract(contract, { operationId: id }, seed), request: requestView(contract, operation, seed) };
    } catch (caught) {
      return caught instanceof StatusError && caught.status === 400 ? { error: caught.message } : null;
    }
  }, [contract, seed, target]);
  const proof = preview?.response ? preview : null;
  const previewError = preview?.error;

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
    } catch {
      setCopied("Clipboard unavailable. Select the command instead.");
    }
  }

  async function rehearse() {
    if (!contract || !proof) return;
    setBusy(true);
    setError("");
    setRehearsal("");
    const [kind, id] = target.split(":");
    const body = kind === "schema" ? { contract, schemaName: id, seed } : { contract, operationId: id, seed };
    const started = performance.now();
    try {
      if (fault === "timeout") {
        await wait(hold || 800);
        setRehearsal("Local timeout. The server was not asked to stall, and no contract code ran.");
        return;
      }
      const result = await postJson("/api/mock/invoke", body, mockResponseSchema);
      const serverMs = Math.round(performance.now() - started);
      if (hold > 0) await wait(hold);
      if (typeof fault === "number") {
        setRehearsal(`${JSON.stringify({ ...problemDocument(fault), note: "Client-side fault after a real mock round trip." }, null, 2)}\n\nServer ${serverMs} ms, then a ${hold} ms hold.`);
        return;
      }
      setRehearsal(`${JSON.stringify(result, null, 2)}\n\nServer ${serverMs} ms${hold ? `, then a ${hold} ms hold` : ""}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The server mock failed.");
    } finally {
      setBusy(false);
    }
  }

  if (!contract) {
    return (
      <section>
        <PageIntro kicker="Mock" title="Press proof" />
        <EmptyState title="Load a contract first">
          The proof is a walk of the schema. Open Contract and keep Harbor, or paste a document.
        </EmptyState>
      </section>
    );
  }

  return (
    <section>
      <PageIntro kicker="Mock" title="Press proof">
        The response on the left updates as you change the seed. It uses the same walker the server uses. Latency and faults are rehearsed in the browser; they are not a sleep or an error forced on the API.
      </PageIntro>
      <form
        className="mt-8 grid gap-4 md:grid-cols-4"
        onSubmit={(event) => { event.preventDefault(); void rehearse(); }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            void rehearse();
          }
        }}
      >
        <Field id="operation" label="Operation">
          <select id="operation" className={inputClass} value={target} onChange={(event) => setTarget(event.target.value)}>
            {contract.operations.map((operation) => <option key={operation.id} value={`operation:${operation.id}`}>{operation.method.toUpperCase()} {operation.path}</option>)}
            {contract.schemas.map((schema) => <option key={schema.name} value={`schema:${schema.name}`}>{schema.name} schema</option>)}
          </select>
        </Field>
        <Field id="seed" label="Seed">
          <input id="seed" className={inputClass} type="number" min={0} max={1000000} value={seed} onChange={(event) => setSeed(Number(event.target.value))} />
        </Field>
        <Field id="hold" label="Hold">
          <select id="hold" className={inputClass} value={hold} onChange={(event) => setHold(Number(event.target.value))}>
            <option value={0}>None</option>
            <option value={80}>80 ms</option>
            <option value={240}>240 ms</option>
            <option value={800}>800 ms</option>
          </select>
        </Field>
        <Field id="fault" label="Fault">
          <select id="fault" className={inputClass} value={String(fault)} onChange={(event) => {
            const value = event.target.value;
            if (value === "none" || value === "timeout") setFault(value);
            else setFault(Number(value) as FaultStatus);
          }}>
            <option value="none">None</option>
            <option value="timeout">Timeout</option>
            {faultStatuses.map((status) => <option key={status} value={status}>{status}</option>)}
          </select>
        </Field>
        <div className="md:col-span-4">
          <Button type="submit">{busy ? "Rehearsing…" : "Rehearse on the server"}</Button>
          <span className="ml-3 text-xs text-paper-dim">Cmd or Ctrl and Enter also rehearses.</span>
        </div>
      </form>
      {previewError ? <Notice tone="clay">{previewError}</Notice> : !proof ? <EmptyState title="That target is not in the contract">Choose an operation from the list.</EmptyState> : (
        <div className="mt-8 grid gap-6 xl:grid-cols-2">
          <div>
            <h2 className="font-serif text-2xl">Request</h2>
            {proof.request ? (
              <>
                <p className="mt-3 font-mono text-sm text-brass">{proof.request.method} {proof.request.url}</p>
                <ul className="mt-3 text-sm">
                  {proof.request.headers.map((header) => <li key={header.name} className="font-mono text-paper-dim">{header.name}: {header.value}</li>)}
                </ul>
                {proof.request.body ? <CodeBlock code={proof.request.body} label="Body" /> : <p className="mt-3 text-sm text-paper-dim">No body.</p>}
                <CodeBlock code={proof.request.curl} label="curl" />
                <Button tone="ghost" onClick={() => void copy(proof.request?.curl ?? "", "Copied the API curl.")}>Copy curl</Button>
              </>
            ) : <p className="mt-3 text-sm text-paper-dim">Schema proofs have a body and no HTTP request.</p>}
            <CodeBlock code={deskCurl(window.location.origin, { operationId: target.startsWith("operation:") ? target.slice("operation:".length) : undefined, schemaName: target.startsWith("schema:") ? target.slice("schema:".length) : undefined, seed, contract })} label="Desk route" />
          </div>
          <div aria-live="polite">
            <h2 className="font-serif text-2xl">Response</h2>
            <p className="mt-2 text-xs tracking-[0.14em] text-moss uppercase">Instant · status {proof.response.status}</p>
            <CodeBlock code={JSON.stringify(proof.response.body, null, 2)} label={proof.response.note} />
            {error ? <Notice tone="clay">{error}</Notice> : null}
            {rehearsal ? <CodeBlock code={rehearsal} label="Server rehearsal" /> : <p className="mt-3 text-sm text-paper-dim">The server rehearsal appears here after you ask for it.</p>}
            {copied ? <Notice tone="moss">{copied}</Notice> : null}
          </div>
        </div>
      )}
    </section>
  );
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

export function LintPage() {
  const findings = useDesk((state) => state.findings);
  const load = useDesk((state) => state.load);
  const [note, setNote] = useState("");
  return (
    <section>
      <p className="text-xs tracking-[0.18em] text-brass uppercase">Reading</p>
      <h1 className="mt-2 font-serif text-4xl">Margin notes</h1>
      <div className="mt-4 flex gap-2">
        <Button tone="ghost" onClick={() => load("faulty")}>Load the faulty draft</Button>
        <Button onClick={() => void rememberReading("lint", `${findings.length} notes`, findings).then(setNote).catch((caught: unknown) => setNote(caught instanceof Error ? caught.message : "Could not save."))}>Save this reading</Button>
      </div>
      {note ? <Notice>{note}</Notice> : null}
      <ul className="mt-6 space-y-3">
        {findings.length === 0 ? <li><EmptyState title="The margin is clear">No error or warning on this contract. Load the faulty draft if you want to see the rules fire.</EmptyState></li> : null}
        {findings.map((finding, index) => (
          <li key={`${finding.id}-${finding.location}-${index}`} className="border-b border-paper/10 pb-3">
            <p className={finding.severity === "error" ? "text-clay" : finding.severity === "warn" ? "text-brass" : "text-moss"}>{finding.severity} · {finding.id}</p>
            <p className="text-sm">{finding.message}</p>
            <p className="text-xs text-paper-dim">{finding.location}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function DomainPage() {
  const [host, setHost] = useState("github.com");
  const [selectors, setSelectors] = useState("google");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");

  async function check() {
    setError("");
    try {
      const dkimSelectors = selectors.split(",").map((item) => item.trim()).filter(Boolean);
      const result = await postJson("/api/domain/check", { host, dkimSelectors }, domainResponseSchema);
      setOutput(JSON.stringify(result, null, 2));
      void rememberReading("domain", `${result.host}: ${result.mx.length} MX, SPF ${result.spf.present ? "yes" : "no"}`, result).catch(() => undefined);
    } catch (caught) {
      setOutput("");
      setError(caught instanceof Error ? caught.message : "Lookup failed.");
    }
  }

  return (
    <section>
      <p className="text-xs tracking-[0.18em] text-brass uppercase">Domain</p>
      <h1 className="mt-2 font-serif text-4xl">Mail posture</h1>
      <p className="mt-3 max-w-2xl text-sm text-paper-dim">MX, SPF, DMARC, and DKIM for a public hostname. Private and documentation names are refused.</p>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Field id="host" label="Hostname">
          <input id="host" className={inputClass} value={host} onChange={(event) => setHost(event.target.value)} autoComplete="off" />
        </Field>
        <Field id="selectors" label="DKIM selectors">
          <input id="selectors" className={inputClass} value={selectors} onChange={(event) => setSelectors(event.target.value)} />
        </Field>
      </div>
      <div className="mt-4"><Button onClick={() => void check()}>Check domain</Button></div>
      {error ? <Notice tone="clay">{error}</Notice> : null}
      {output ? <CodeBlock code={output} label="DNS summary" /> : null}
    </section>
  );
}

export function ChainPage() {
  const [chain, setChain] = useState<"ethereum" | "bitcoin">("ethereum");
  const [kind, setKind] = useState<"address" | "transaction">("address");
  const [value, setValue] = useState("0x0000000000000000000000000000000000000000");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");

  async function lookup() {
    setError("");
    try {
      const result = await postJson("/api/chain/lookup", { chain, kind, value }, chainResponseSchema);
      setOutput(JSON.stringify(result, null, 2));
      void rememberReading("chain", `${result.chain} ${result.kind} ${result.value}`, result).catch(() => undefined);
    } catch (caught) {
      setOutput("");
      setError(caught instanceof Error ? caught.message : "Lookup failed.");
    }
  }

  return (
    <section>
      <p className="text-xs tracking-[0.18em] text-brass uppercase">Chain</p>
      <h1 className="mt-2 font-serif text-4xl">Read-only lookup</h1>
      <p className="mt-3 max-w-2xl text-sm text-paper-dim">Public chain data only. Devkit cannot sign, send, or store a wallet key.</p>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <Field id="chain" label="Chain">
          <select id="chain" className={inputClass} value={chain} onChange={(event) => setChain(event.target.value as "ethereum" | "bitcoin")}>
            <option value="ethereum">Ethereum</option>
            <option value="bitcoin">Bitcoin</option>
          </select>
        </Field>
        <Field id="chain-kind" label="Kind">
          <select id="chain-kind" className={inputClass} value={kind} onChange={(event) => setKind(event.target.value as "address" | "transaction")}>
            <option value="address">Address</option>
            <option value="transaction">Transaction</option>
          </select>
        </Field>
        <Field id="chain-value" label="Value">
          <input id="chain-value" className={inputClass} value={value} onChange={(event) => setValue(event.target.value)} spellCheck={false} autoComplete="off" />
        </Field>
      </div>
      <div className="mt-4"><Button onClick={() => void lookup()}>Look up</Button></div>
      {error ? <Notice tone="clay">{error}</Notice> : null}
      {output ? <CodeBlock code={output} label="Summary" /> : null}
    </section>
  );
}
