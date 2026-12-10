import Link from "next/link";
import { notFound } from "next/navigation";
import { apiFetch, ApiError, getCurrentUser } from "@/lib/api";
import { LIFECYCLE, statusLabel, type KnowledgeCase, type SessionSummary } from "@/lib/types";
import { StatusBadge } from "@/components/StatusBadge";
import { archiveCaseAction } from "../actions";
import { ActionButton } from "../../sessions/ActionButton";
import { startSessionAction } from "../../sessions/actions";

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  let c: KnowledgeCase;
  try {
    c = await apiFetch<KnowledgeCase>(`/cases/${id}`);
  } catch (e) {
    if (e instanceof ApiError && (e.problem.status === 404 || e.problem.status === 400)) notFound();
    throw e;
  }
  const sessions = await apiFetch<SessionSummary[]>(`/cases/${id}/sessions`);
  const isManager = user.roles.includes("manager");
  const canInterview = isManager || user.id === c.expert.id;
  const hasActive = sessions.some((x) => x.status === "active");
  const canStart = canInterview && !hasActive && ["draft", "interviewing", "ready_for_extraction"].includes(c.status);
  const step = LIFECYCLE.indexOf(c.status);

  return (
    <article className="max-w-3xl">
      <Link href="/cases" className="text-sm text-slate-500 hover:text-slate-800">← All cases</Link>
      <div className="mt-3 flex items-start justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">{c.title}</h1>
        <StatusBadge status={c.status} />
      </div>
      <p className="mt-1 text-sm text-slate-500">{c.domain}</p>

      <ol className="mt-6 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {LIFECYCLE.map((s, i) => (
          <li key={s} className={c.status === "archived" ? "text-slate-400" : i < step ? "text-emerald-700" : i === step ? "font-semibold text-slate-900" : "text-slate-400"}>
            {i < step && c.status !== "archived" ? "✓ " : ""}{statusLabel(s)}
          </li>
        ))}
      </ol>

      <dl className="mt-8 space-y-6 text-sm">
        <div><dt className="font-medium text-slate-500">Objective</dt><dd className="mt-1 whitespace-pre-wrap">{c.objective}</dd></div>
        {c.contextNotes && <div><dt className="font-medium text-slate-500">Background notes</dt><dd className="mt-1 whitespace-pre-wrap">{c.contextNotes}</dd></div>}
        <div className="grid grid-cols-2 gap-6">
          <div><dt className="font-medium text-slate-500">Expert</dt><dd className="mt-1">{c.expert.name}</dd></div>
          <div><dt className="font-medium text-slate-500">Created by</dt><dd className="mt-1">{c.createdBy.name}</dd></div>
        </div>
      </dl>

      <section className="mt-10 border-t border-slate-200 pt-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Interviews</h2>
          {canStart && (
            <ActionButton action={startSessionAction.bind(null, c.id)} label={sessions.length ? "Start another interview" : "Start interview"} pendingLabel="Planning interview…" />
          )}
        </div>
        {sessions.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">No interviews yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white text-sm">
            {sessions.map((x) => (
              <li key={x.id}>
                <Link href={`/sessions/${x.id}`} className="flex items-center justify-between px-4 py-3 hover:bg-slate-50">
                  <span>{new Date(x.startedAt).toLocaleString()} · {x.turnCount} turns</span>
                  <span className="capitalize text-slate-500">{x.status}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {isManager && c.status !== "archived" && (
        <div className="mt-10 flex gap-3 border-t border-slate-200 pt-6">
          {c.status === "draft" && <Link href={`/cases/${c.id}/edit`} className="rounded-md border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50">Edit</Link>}
          <form action={archiveCaseAction.bind(null, c.id)}>
            <button className="rounded-md border border-red-200 px-4 py-2 text-sm text-red-700 hover:bg-red-50">Archive</button>
          </form>
        </div>
      )}
      <p className="mt-8 text-xs text-slate-400">Extraction and documents arrive in the next milestones.</p>
    </article>
  );
}
