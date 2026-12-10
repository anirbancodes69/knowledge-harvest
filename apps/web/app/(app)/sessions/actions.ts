"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import type { SessionView } from "@/lib/types";

export interface ChatState { error?: string; code?: string }

function toState(e: unknown): ChatState {
  if (e instanceof ApiError) return { error: e.problem.detail, code: e.problem.code };
  return { error: "Something went wrong. Please try again." };
}

export async function startSessionAction(caseId: string, _?: ChatState): Promise<ChatState> {
  let id: string;
  try {
    id = (await apiFetch<SessionView>(`/cases/${caseId}/sessions`, { method: "POST" })).id;
  } catch (e) {
    return toState(e);
  }
  revalidatePath(`/cases/${caseId}`);
  redirect(`/sessions/${id}`);
}

export async function answerAction(sessionId: string, _: ChatState | undefined, form: FormData): Promise<ChatState> {
  try {
    await apiFetch(`/sessions/${sessionId}/turns`, { method: "POST", json: { content: String(form.get("content") ?? "") } });
  } catch (e) {
    revalidatePath(`/sessions/${sessionId}`); // the answer may be saved even though the follow-up failed
    return toState(e);
  }
  revalidatePath(`/sessions/${sessionId}`);
  return {};
}

export async function followUpAction(sessionId: string, _?: ChatState): Promise<ChatState> {
  try {
    await apiFetch(`/sessions/${sessionId}/follow-up`, { method: "POST" });
  } catch (e) {
    return toState(e);
  }
  revalidatePath(`/sessions/${sessionId}`);
  return {};
}

export async function completeSessionAction(sessionId: string, caseId: string, _?: ChatState): Promise<ChatState> {
  try {
    await apiFetch(`/sessions/${sessionId}/complete`, { method: "POST" });
  } catch (e) {
    return toState(e);
  }
  revalidatePath(`/sessions/${sessionId}`);
  revalidatePath(`/cases/${caseId}`);
  redirect(`/cases/${caseId}`);
}
