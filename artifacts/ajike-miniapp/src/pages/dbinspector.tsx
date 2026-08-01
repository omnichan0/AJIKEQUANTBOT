/**
 * Feature 39 — Database Inspector (Admin Only)
 * Shows live Postgres table row counts, recent activity, and read-only SQL runner.
 */
import { useState, useEffect } from "react";
import { Layout } from "@/components/layout";
import { Database, Loader2, Play } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

interface TableStat { table: string; rows: number; lastUpdated: string; }

export default function DbInspectorPage() {
  const [tables, setTables]   = useState<TableStat[]>([]);
  const [sql, setSql]         = useState("SELECT count(*) FROM users;");
  const [result, setResult]   = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(true);
  const initData = window.Telegram?.WebApp?.initData ?? "";

  useEffect(() => {
    fetch("/api/admin/db-stats", { headers: { "x-telegram-init-data": initData } })
      .then(r => r.json()).then(d => setTables(d.tables ?? [])).finally(() => setLoading(false));
  }, []);

  async function runSql() {
    setRunning(true); setResult(null);
    const r = await fetch("/api/admin/db-query", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-telegram-init-data": initData },
      body: JSON.stringify({ sql }),
    });
    const d = await r.json() as { rows?: any[]; error?: string };
    setResult(d.error ? `ERROR: ${d.error}` : JSON.stringify(d.rows, null, 2));
    setRunning(false);
  }

  return (
    <Layout>
      <div className="space-y-4">
        <header className="border-b border-border/50 pb-3">
          <h1 className="text-xl font-bold font-mono text-primary flex items-center gap-2">
            <Database className="w-5 h-5" /> DB INSPECTOR
          </h1>
          <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-widest">Admin · Read-Only SQL</p>
        </header>
        {loading ? <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-primary" /></div> : (
          <div className="grid grid-cols-2 gap-1.5">
            {tables.map(t => (
              <div key={t.table} className="bg-card/20 border border-border/30 rounded p-2">
                <p className="font-mono text-[9px] text-muted-foreground uppercase">{t.table}</p>
                <p className="font-mono text-xs font-bold">{t.rows.toLocaleString()} rows</p>
              </div>
            ))}
          </div>
        )}
        <div className="space-y-2">
          <p className="font-mono text-[10px] text-muted-foreground uppercase">Read-Only SQL (SELECT only)</p>
          <textarea value={sql} onChange={e => setSql(e.target.value)} rows={3}
            className="w-full bg-black/60 border border-border/50 rounded font-mono text-[10px] p-2 text-green-400 focus:outline-none focus:border-primary resize-none" />
          <button onClick={runSql} disabled={running}
            className="flex items-center gap-1 px-3 py-1.5 rounded bg-primary/20 border border-primary/50 font-mono text-xs text-primary hover:bg-primary/30">
            <Play className="w-3 h-3" />{running ? "Running..." : "Run Query"}
          </button>
          {result && (
            <pre className="bg-black/60 border border-border/30 rounded p-2 font-mono text-[9px] text-gray-300 max-h-32 overflow-auto whitespace-pre-wrap">{result}</pre>
          )}
        </div>
      </div>
    </Layout>
  );
}
