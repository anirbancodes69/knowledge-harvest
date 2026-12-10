import { fetchSystemHealth, type ComponentHealth } from "@/lib/health";

export const dynamic = "force-dynamic";

const LABELS = { api: "API (NestJS)", db: "Database (Postgres + pgvector)", ai: "AI service (FastAPI)" } as const;

function Badge({ c }: { c?: ComponentHealth }) {
  const ok = c?.status === "ok";
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${ok ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>
      {ok ? "healthy" : "down"}
    </span>
  );
}

export default async function Home() {
  const health = await fetchSystemHealth();
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">Knowledge Harvest</h1>
      <p className="mt-2 text-slate-600">Expert-to-approved-knowledge platform. POC, milestone M0.</p>

      <section className="mt-10 rounded-lg border border-slate-200 bg-white">
        <header className="border-b border-slate-200 px-4 py-3 text-sm font-medium">
          System status: <span className="font-semibold">{health.status}</span>
        </header>
        <ul className="divide-y divide-slate-100">
          {(Object.keys(LABELS) as (keyof typeof LABELS)[]).map((k) => (
            <li key={k} className="flex items-center justify-between px-4 py-3">
              <div>
                <div className="text-sm font-medium">{LABELS[k]}</div>
                {health.components[k]?.detail && <div className="text-xs text-slate-500">{health.components[k]?.detail}</div>}
                {k === "ai" && health.components.ai?.llmProvider && (
                  <div className="text-xs text-slate-500">LLM provider: {health.components.ai.llmProvider}</div>
                )}
              </div>
              <Badge c={health.components[k]} />
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
