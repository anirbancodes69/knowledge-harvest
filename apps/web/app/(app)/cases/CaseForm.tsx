"use client";
import Link from "next/link";
import { useActionState } from "react";
import type { KnowledgeCase, UserSummary } from "@/lib/types";
import type { FormState } from "./actions";

type Props = {
  action: (s: FormState | undefined, f: FormData) => Promise<FormState>;
  experts: UserSummary[];
  initial?: KnowledgeCase;
  submitLabel: string;
  cancelHref: string;
};

const input = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm";

export function CaseForm({ action, experts, initial, submitLabel, cancelHref }: Props) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const err = (k: string) => state?.fieldErrors?.[k] && <p className="mt-1 text-xs text-red-700">{state.fieldErrors[k]}</p>;
  return (
    <form action={formAction} className="space-y-5">
      <label className="block text-sm font-medium">Title
        <input name="title" defaultValue={initial?.title} required maxLength={200} placeholder="e.g. Kafka consumer lag triage" className={input} />
        {err("title")}
      </label>
      <label className="block text-sm font-medium">Domain / system
        <input name="domain" defaultValue={initial?.domain} required maxLength={200} placeholder="e.g. Order processing platform" className={input} />
        {err("domain")}
      </label>
      <label className="block text-sm font-medium">Objective
        <span className="block text-xs font-normal text-slate-500">What knowledge should this capture? It shapes the interview plan.</span>
        <textarea name="objective" defaultValue={initial?.objective} required rows={4} maxLength={4000} className={input} />
        {err("objective")}
      </label>
      <label className="block text-sm font-medium">Background notes <span className="font-normal text-slate-500">(optional)</span>
        <textarea name="contextNotes" defaultValue={initial?.contextNotes ?? ""} rows={3} maxLength={8000} className={input} />
        {err("contextNotes")}
      </label>
      <label className="block text-sm font-medium">Expert
        <select name="expertId" defaultValue={initial?.expert.id ?? ""} required className={input}>
          <option value="" disabled>Select an expert…</option>
          {experts.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        {err("expertId")}
      </label>
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      <div className="flex gap-3">
        <button disabled={pending} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          {pending ? "Saving…" : submitLabel}
        </button>
        <Link href={cancelHref} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancel</Link>
      </div>
    </form>
  );
}
