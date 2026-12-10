"use client";
import { useActionState, useEffect, useRef } from "react";
import { answerAction } from "../actions";

export function AnswerForm({ sessionId }: { sessionId: string }) {
  const [state, action, pending] = useActionState(answerAction.bind(null, sessionId), undefined);
  const ref = useRef<HTMLFormElement>(null);
  // Clear the box only after a successful exchange.
  useEffect(() => {
    if (state && !state.error) ref.current?.reset();
  }, [state]);

  return (
    <form ref={ref} action={action} className="space-y-2">
      <textarea
        name="content" required rows={4} maxLength={8000} disabled={pending}
        placeholder="Type your answer. Concrete examples are the most useful."
        className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
      />
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      <button disabled={pending} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
        {pending ? "Interviewer is thinking…" : "Send answer"}
      </button>
    </form>
  );
}
