import { notFound } from "next/navigation";
import { apiFetch, getCurrentUser } from "@/lib/api";
import type { UserSummary } from "@/lib/types";
import { createCaseAction } from "../actions";
import { CaseForm } from "../CaseForm";

export default async function NewCasePage() {
  const user = await getCurrentUser();
  if (!user.roles.includes("manager")) notFound();
  const experts = await apiFetch<UserSummary[]>("/users?role=expert");
  return (
    <div className="max-w-2xl">
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">New knowledge case</h1>
      <CaseForm action={createCaseAction} experts={experts} submitLabel="Create case" cancelHref="/cases" />
    </div>
  );
}
