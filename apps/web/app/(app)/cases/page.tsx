import Link from "next/link";
import { apiFetch, getCurrentUser } from "@/lib/api";
import { CASE_STATUSES, statusLabel, type CaseStatus, type KnowledgeCase } from "@/lib/types";
import { StatusBadge } from "@/components/StatusBadge";

export default async function CasesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const valid = CASE_STATUSES.includes(status as CaseStatus) ? (status as CaseStatus) : undefined;
  const [user, cases] = await Promise.all([
    getCurrentUser(),
    apiFetch<KnowledgeCase[]>(`/cases${valid ? `?status=${valid}` : ""}`),
  ]);
  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-xs capitalize ${active ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 hover:bg-slate-50"}`;

  return (
    <>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Knowledge cases</h1>
        {user.roles.includes("manager") && (
          <Link href="/cases/new" className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white">New case</Link>
        )}
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <Link href="/cases" className={chip(!valid)}>All</Link>
        {CASE_STATUSES.map((s) => <Link key={s} href={`/cases?status=${s}`} className={chip(valid === s)}>{statusLabel(s)}</Link>)}
      </div>

      {cases.length === 0 ? (
        <p className="mt-10 rounded-lg border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
          No cases{valid ? ` with status “${statusLabel(valid)}”` : " yet"}.
        </p>
      ) : (
        <ul className="mt-6 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {cases.map((c) => (
            <li key={c.id}>
              <Link href={`/cases/${c.id}`} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-slate-50">
                <div className="min-w-0">
                  <div className="truncate font-medium">{c.title}</div>
                  <div className="truncate text-xs text-slate-500">{c.domain} · Expert: {c.expert.name}</div>
                </div>
                <StatusBadge status={c.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
