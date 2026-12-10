import { statusLabel, type CaseStatus } from "@/lib/types";

const STYLE: Record<CaseStatus, string> = {
  draft: "bg-slate-100 text-slate-700",
  interviewing: "bg-blue-100 text-blue-800",
  ready_for_extraction: "bg-indigo-100 text-indigo-800",
  extracting: "bg-violet-100 text-violet-800",
  knowledge_review: "bg-amber-100 text-amber-800",
  documenting: "bg-emerald-100 text-emerald-800",
  archived: "bg-zinc-200 text-zinc-600",
};

export function StatusBadge({ status }: { status: CaseStatus }) {
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${STYLE[status]}`}>{statusLabel(status)}</span>;
}
