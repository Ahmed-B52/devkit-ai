import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useDesk } from "../lib/store";

export function Wordmark() {
  return (
    <Link to="/" className="font-serif text-xl tracking-tight text-paper no-underline">
      Devkit
    </Link>
  );
}

export function SiteHeader() {
  return (
    <header className="border-b border-paper/10">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Wordmark />
        <nav className="flex gap-6 text-sm text-paper-dim">
          <Link to="/docs" className="hover:text-paper">Docs</Link>
          <Link to="/app" className="text-brass hover:text-brass-2">Open the desk</Link>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-paper/10">
      <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-3 px-6 py-6 text-sm text-paper-dim">
        <p>Local-first. No wallets. Generated code is shown, never run.</p>
        <p>MIT</p>
      </div>
    </footer>
  );
}

const appNav = [
  ["/app", "Desk", "d"],
  ["/app/contract", "Contract", "c"],
  ["/app/generate", "Generate", "f"],
  ["/app/mock", "Mock", "m"],
  ["/app/lint", "Reading", "r"],
  ["/app/domain", "Domain", "o"],
  ["/app/chain", "Chain", "h"],
] as const;

export function AppFrame({ children }: { children: ReactNode }) {
  const reparse = useDesk((state) => state.reparse);
  const navigate = useNavigate();
  const [help, setHelp] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    void reparse();
  }, [reparse]);
  useEffect(() => {
    let chord = false;
    let timer = 0;
    function onKey(event: KeyboardEvent) {
      const target = event.target;
      const typing = target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
      if (event.key === "Escape") {
        setHelp(false);
        return;
      }
      if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "?") {
        event.preventDefault();
        setHelp((open) => !open);
        return;
      }
      if (!chord && event.key === "g") {
        chord = true;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          chord = false;
        }, 800);
        return;
      }
      if (chord) {
        const match = appNav.find((item) => item[2] === event.key);
        chord = false;
        if (match) {
          event.preventDefault();
          void navigate({ to: match[0] });
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.clearTimeout(timer);
    };
  }, [navigate]);
  useEffect(() => {
    if (help) closeRef.current?.focus();
  }, [help]);
  return (
    <div className="min-h-screen md:grid md:grid-cols-[240px_1fr]">
      <aside className="border-b border-paper/10 md:min-h-screen md:border-r md:border-b-0">
        <div className="px-6 py-7">
          <Wordmark />
          <p className="mt-2 text-[0.68rem] tracking-[0.22em] text-brass uppercase">Contract desk</p>
        </div>
        <nav aria-label="Desk" className="flex gap-1 overflow-x-auto px-3 pb-4 md:block md:px-3">
          {appNav.map(([to, label, key]) => (
            <Link
              key={to}
              to={to}
              activeOptions={{ exact: true }}
              className="flex items-baseline justify-between px-3 py-2 text-sm text-paper-dim motion-safe:transition-colors"
              activeProps={{ className: "flex items-baseline justify-between px-3 py-2 text-sm text-brass motion-safe:transition-colors" }}
            >
              <span>{label}</span>
              <span className="font-mono text-[0.65rem] text-paper/40">g {key}</span>
            </Link>
          ))}
        </nav>
        <div className="hidden px-6 py-6 md:block">
          <button type="button" className="text-xs tracking-[0.14em] text-paper-dim uppercase" onClick={() => setHelp(true)} aria-keyshortcuts="?">
            Shortcuts
          </button>
        </div>
      </aside>
      <div id="content" className="px-6 py-10 md:px-12 md:py-12">{children}</div>
      {help ? (
        <div className="fixed inset-0 z-20 flex items-end justify-center bg-ink/80 px-4 py-8 md:items-center" role="presentation" onClick={() => setHelp(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="shortcut-title" className="w-full max-w-md border border-paper/15 bg-ink-2 p-6" onClick={(event) => event.stopPropagation()}>
            <h2 id="shortcut-title" className="font-serif text-3xl">Shortcuts</h2>
            <p className="mt-2 text-sm text-paper-dim">Press g, then a letter. These do nothing while you are typing.</p>
            <ul className="mt-4 space-y-2 text-sm">
              {appNav.map(([to, label, key]) => (
                <li key={to} className="flex justify-between border-b border-paper/10 py-1">
                  <span>{label}</span>
                  <span className="font-mono text-brass">g {key}</span>
                </li>
              ))}
            </ul>
            <button ref={closeRef} type="button" className="mt-5 bg-brass px-4 py-2 text-sm text-ink" onClick={() => setHelp(false)}>Close</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function PageIntro({ kicker, title, children }: { kicker: string; title: string; children?: ReactNode }) {
  return (
    <header className="max-w-3xl">
      <p className="text-[0.68rem] tracking-[0.22em] text-brass uppercase">{kicker}</p>
      <h1 className="mt-3 font-serif text-4xl leading-none font-medium tracking-tight md:text-5xl">{title}</h1>
      {children ? <div className="mt-4 max-w-2xl text-sm leading-6 text-paper-dim">{children}</div> : null}
    </header>
  );
}

export function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-8 max-w-xl border border-dashed border-paper/20 px-6 py-8">
      <h2 className="font-serif text-2xl">{title}</h2>
      <div className="mt-2 text-sm leading-6 text-paper-dim">{children}</div>
    </div>
  );
}

export function CodeBlock({ code, label }: { code: string; label?: string }) {
  return (
    <figure className="mt-4 overflow-hidden border border-paper/10 bg-ink-2">
      {label ? <figcaption className="border-b border-paper/10 px-4 py-2 text-xs tracking-[0.14em] text-brass uppercase">{label}</figcaption> : null}
      <pre className="max-h-[32rem] overflow-auto p-4 text-sm leading-6"><code className="font-mono text-paper">{code}</code></pre>
    </figure>
  );
}

export function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="block">
      <label htmlFor={id} className="mb-1 block text-sm text-paper-dim">{label}</label>
      {children}
    </div>
  );
}

export const inputClass = "w-full border border-paper/15 bg-ink-2 px-3 py-2 text-paper outline-none";

export function Button({ children, onClick, type = "button", tone = "brass" }: { children: ReactNode; onClick?: () => void; type?: "button" | "submit"; tone?: "brass" | "ghost" }) {
  const toneClass = tone === "brass" ? "bg-brass text-ink hover:bg-brass-2" : "border border-paper/20 text-paper hover:border-brass";
  return (
    <button type={type} onClick={onClick} className={`px-4 py-2 text-sm tracking-wide ${toneClass}`}>
      {children}
    </button>
  );
}

export function Notice({ children, tone = "paper" }: { children: ReactNode; tone?: "paper" | "moss" | "clay" }) {
  const color = tone === "moss" ? "text-moss" : tone === "clay" ? "text-clay" : "text-paper-dim";
  return <p className={`mt-3 text-sm ${color}`}>{children}</p>;
}

export function downloadText(filename: string, contents: string) {
  const blob = new Blob([contents], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  URL.revokeObjectURL(url);
}
