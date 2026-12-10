import Link from "next/link";
import { notFound } from "next/navigation";
import { apiFetch, ApiError, getCurrentUser } from "@/lib/api";
import type { CoverageStatus, SessionView } from "@/lib/types";
import { ActionButton } from "../ActionButton";
import { completeSessionAction, followUpAction } from "../actions";
import { AnswerForm } from "./AnswerForm";

const DOT: Record<CoverageStatus, string> = { not_started: "bg-slate-200", partial: "bg-amber-400", covered: "bg-emerald-500" };
const LABEL: Record<CoverageStatus, string> = { not_started: "not started", partial: "partial", covered: "covered" };

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  let s: SessionView;
  try {
    s = await apiFetch<SessionView>(`/sessions/${id}`);
  } catch (e) {
    if (e instanceof ApiError && [400, 404].includes(e.problem.status)) notFound();
    throw e;
  }
  const manager = user.roles.includes("manager");
  const active = s.status === "active";
  const lastTurn = s.turns.at(-1);
  const waitingOnExpert = active && lastTurn?.speaker === "interviewer";
  const covered = s.plan.filter((t) => s.coverage[t.topic_id] === "covered").length;

  return (
    <div>
      <Link href={`/cases/${s.caseId}`} className="text-sm text-slate-500 hover:text-slate-800">← Case</Link>
      <div className="mt-3 flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Expert interview</h1>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium capitalize">{s.status}</span>
      </div>

      <div className="mt-6 grid gap-8 md:grid-cols-[1fr_260px]">
        <section>
          <ol className="space-y-4">
            {s.turns.map((t) => (
              <li key={t.id} className={t.speaker === "expert" ? "ml-10" : "mr-10"}>
                <div className={`rounded-lg px-4 py-3 text-sm ${t.speaker === "expert" ? "bg-slate-900 text-white" : "border border-slate-200 bg-white"}`}>
                  <div className={`mb-1 text-xs font-medium ${t.speaker === "expert" ? "text-slate-300" : "text-slate-500"}`}>
                    {t.speaker === "expert" ? "Expert" : "Interviewer"}
                  </div>
                  <p className="whitespace-pre-wrap">{t.content}</p>
                </div>
                {manager && t.speaker === "interviewer" && (
                  <div className="mt-1 space-y-0.5 px-1 text-xs text-slate-400">
                    {t.meta.rationale && <p><span className="font-medium">Why:</span> {t.meta.rationale}</p>}
                    {t.aiRun && (
                      <p>
                        {t.aiRun.model} · {t.aiRun.effort} effort · {(t.aiRun.latencyMs / 1000).toFixed(1)}s ·{" "}
                        {t.aiRun.inputTokens + t.aiRun.outputTokens} tok · {t.aiRun.costUsd === null ? "cost n/a" : `$${t.aiRun.costUsd.toFixed(4)}`}
                        {t.aiRun.llmCalls > 1 ? " · retried" : ""}{t.aiRun.fallbackUsed ? " · fallback model" : ""}
                      </p>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ol>

          {s.awaitingFollowUp && (
            <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm">
              <p className="font-medium text-amber-900">The follow-up question could not be generated.</p>
              <p className="mt-1 text-amber-800">Your answer is saved. Try again to get the next question.</p>
              <div className="mt-3"><ActionButton action={followUpAction.bind(null, s.id)} label="Retry follow-up" pendingLabel="Retrying…" /></div>
            </div>
          )}

          {waitingOnExpert && (
            <div className="mt-6">
              {s.suggestWrapUp && (
                <p className="mb-3 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                  All topics look covered. You can keep answering or complete the interview.
                </p>
              )}
              {user.id && user.roles.includes("expert") ? <AnswerForm sessionId={s.id} /> : <p className="text-sm text-slate-500">Waiting for the expert to answer.</p>}
            </div>
          )}

          {active && (
            <div className="mt-8 border-t border-slate-200 pt-5">
              <ActionButton action={completeSessionAction.bind(null, s.id, s.caseId)} label="Complete interview" pendingLabel="Completing…" variant="secondary" />
            </div>
          )}
          {!active && <p className="mt-8 text-sm text-slate-500">This interview is {s.status}. The transcript is read-only.</p>}
        </section>

        <aside className="space-y-6 text-sm">
          <div>
            <h2 className="font-medium">Topic coverage <span className="font-normal text-slate-500">({covered}/{s.plan.length})</span></h2>
            <ul className="mt-3 space-y-3">
              {s.plan.map((t) => (
                <li key={t.topic_id} className="flex gap-2">
                  <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${DOT[s.coverage[t.topic_id] ?? "not_started"]}`} />
                  <div>
                    <div>{t.title}</div>
                    <div className="text-xs text-slate-500">{LABEL[s.coverage[t.topic_id] ?? "not_started"]}</div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          {manager && s.usage && (
            <div className="rounded-md border border-slate-200 bg-white p-3 text-xs text-slate-600">
              <h2 className="mb-1 text-sm font-medium text-slate-900">AI usage</h2>
              <p>{s.usage.calls} calls · ${s.usage.costUsd.toFixed(4)}</p>
              <p>{s.usage.inputTokens.toLocaleString()} in / {s.usage.outputTokens.toLocaleString()} out tokens</p>
              <p>{(s.usage.latencyMs / 1000).toFixed(1)}s total AI time</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
