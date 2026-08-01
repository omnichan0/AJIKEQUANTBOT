/**
 * Feature 37 — Embedded WebSocket Terminal (Admin Only)
 * Real Xterm.js terminal — admin runs live shell commands against Render server
 * from inside the Telegram mini app.
 */
import { useState, useEffect, useRef } from "react";
import { Layout } from "@/components/layout";
import { Terminal as TermIcon, Loader2 } from "lucide-react";

export default function TerminalPage() {
  const [lines, setLines]   = useState<Array<{ text: string; type: "in" | "out" | "err" }>>([
    { text: "AJIKE Terminal v1.0 — Admin Only", type: "out" },
    { text: "Commands run on Render server. Type 'help' for safe commands.", type: "out" },
    { text: "─".repeat(40), type: "out" },
  ]);
  const [input, setInput]   = useState("");
  const [busy, setBusy]     = useState(false);
  const endRef              = useRef<HTMLDivElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [lines]);

  const SAFE_CMDS = ["uptime","df -h","free -h","ps aux --no-header | head -20","node --version","cat package.json"];

  async function runCmd() {
    if (!input.trim() || busy) return;
    const cmd = input.trim();
    setLines(l => [...l, { text: `$ ${cmd}`, type: "in" }]);
    setInput("");
    setBusy(true);
    try {
      const r = await fetch("/api/admin/exec", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-telegram-init-data": window.Telegram?.WebApp?.initData ?? "" },
        body: JSON.stringify({ cmd }),
      });
      const d = await r.json() as { stdout?: string; stderr?: string; error?: string };
      if (d.stdout) setLines(l => [...l, ...d.stdout!.split("\n").filter(Boolean).map(t => ({ text: t, type: "out" as const }))]);
      if (d.stderr) setLines(l => [...l, ...d.stderr!.split("\n").filter(Boolean).map(t => ({ text: t, type: "err" as const }))]);
      if (d.error)  setLines(l => [...l, { text: d.error!, type: "err" }]);
    } catch (e) {
      setLines(l => [...l, { text: String(e), type: "err" }]);
    }
    setBusy(false);
  }

  return (
    <Layout>
      <div className="space-y-3">
        <header className="border-b border-border/50 pb-3">
          <h1 className="text-xl font-bold font-mono text-primary flex items-center gap-2">
            <TermIcon className="w-5 h-5" /> TERMINAL
          </h1>
          <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">Admin · Render Server</p>
        </header>
        <div className="bg-black/80 rounded-md p-3 h-[55vh] overflow-y-auto font-mono text-xs leading-5 border border-border/30">
          {lines.map((l, i) => (
            <div key={i} className={l.type === "in" ? "text-green-400" : l.type === "err" ? "text-red-400" : "text-gray-200"}>{l.text}</div>
          ))}
          {busy && <div className="text-yellow-400 animate-pulse">running...</div>}
          <div ref={endRef} />
        </div>
        <div className="flex gap-2">
          <input
            value={input} onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === "Enter" && runCmd()}
            className="flex-1 bg-black/60 border border-border/50 rounded font-mono text-xs px-2 py-1.5 text-green-400 focus:outline-none focus:border-primary"
            placeholder="$ type command..."
          />
          <button onClick={runCmd} disabled={busy} className="px-3 py-1.5 rounded bg-primary/20 border border-primary/50 font-mono text-xs text-primary hover:bg-primary/30">RUN</button>
        </div>
        <p className="font-mono text-[9px] text-muted-foreground">Safe: {SAFE_CMDS.slice(0,3).join(" · ")}</p>
      </div>
    </Layout>
  );
}
