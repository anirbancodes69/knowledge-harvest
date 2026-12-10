"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import type { KnowledgeCase } from "@/lib/types";

export interface FormState { error?: string; fieldErrors?: Record<string, string> }

function body(form: FormData) {
  const contextNotes = String(form.get("contextNotes") ?? "").trim();
  return {
    title: String(form.get("title") ?? ""),
    domain: String(form.get("domain") ?? ""),
    objective: String(form.get("objective") ?? ""),
    expertId: String(form.get("expertId") ?? ""),
    ...(contextNotes ? { contextNotes } : {}),
  };
}

function toState(e: unknown): FormState {
  if (e instanceof ApiError) {
    const fieldErrors = Object.fromEntries((e.problem.errors ?? []).map((x) => [x.path, x.message]));
    return { error: e.problem.errors ? "Please fix the highlighted fields." : e.problem.detail, fieldErrors };
  }
  return { error: "Something went wrong. Please try again." };
}

export async function createCaseAction(_: FormState | undefined, form: FormData): Promise<FormState> {
  let id: string;
  try {
    id = (await apiFetch<KnowledgeCase>("/cases", { method: "POST", json: body(form) })).id;
  } catch (e) {
    return toState(e);
  }
  revalidatePath("/cases");
  redirect(`/cases/${id}`);
}

export async function updateCaseAction(id: string, _: FormState | undefined, form: FormData): Promise<FormState> {
  try {
    await apiFetch(`/cases/${id}`, { method: "PATCH", json: body(form) });
  } catch (e) {
    return toState(e);
  }
  revalidatePath("/cases");
  redirect(`/cases/${id}`);
}

export async function archiveCaseAction(id: string) {
  try {
    await apiFetch(`/cases/${id}/archive`, { method: "POST" });
  } catch (e) {
    // Already archived or modified concurrently: fall through and show the current state.
    if (!(e instanceof ApiError && e.problem.status === 409)) throw e;
  }
  revalidatePath("/cases");
  redirect(`/cases/${id}`);
}
