import { notFound, redirect } from "next/navigation";
import { apiFetch, ApiError, getCurrentUser } from "@/lib/api";
import type { KnowledgeCase, UserSummary } from "@/lib/types";
import { updateCaseAction } from "../../actions";
import { CaseForm } from "../../CaseForm";

export default async function EditCasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user.roles.includes("manager")) notFound();
  let c: KnowledgeCase;
  try {
    c = await apiFetch<KnowledgeCase>(`/cases/${id}`);
  } catch (e) {
    if (e instanceof ApiError && (e.problem.status === 404 || e.problem.status === 400)) notFound();
    throw e;
  }
  if (c.status !== "draft") redirect(`/cases/${id}`); // frozen once interviewing starts
  const experts = await apiFetch<UserSummary[]>("/users?role=expert");
  return (
    <div className="max-w-2xl">
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">Edit case</h1>
      <CaseForm action={updateCaseAction.bind(null, id)} experts={experts} initial={c} submitLabel="Save changes" cancelHref={`/cases/${id}`} />
    </div>
  );
}
