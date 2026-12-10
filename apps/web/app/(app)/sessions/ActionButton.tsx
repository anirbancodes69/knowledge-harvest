"use client";
import { useActionState } from "react";
import type { ChatState } from "./actions";

/** A button bound to a server action that surfaces the error message beneath it. */
export function ActionButton({
  action, label, pendingLabel, variant = "primary",
}: { action: (s?: ChatState) => Promise<ChatState>; label: string; pendingLabel: string; variant?: "primary" | "secondary" }) {
  const [state, run, pending] = useActionState((s: ChatState | undefined) => action(s), undefined);
  const cls = variant === "primary" ? "bg-slate-900 text-white" : "border border-slate-300 hover:bg-slate-50";
  return (
    <form action={run} className="inline-block">
      <button disabled={pending} className={`rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50 ${cls}`}>
        {pending ? pendingLabel : label}
      </button>
      {state?.error && <p role="alert" className="mt-2 max-w-md text-sm text-red-700">{state.error}</p>}
    </form>
  );
}
