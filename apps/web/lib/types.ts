export const ROLES = ["manager", "expert", "reviewer", "consumer"] as const;
export type Role = (typeof ROLES)[number];

export type CaseStatus =
  | "draft" | "interviewing" | "ready_for_extraction" | "extracting" | "knowledge_review" | "documenting" | "archived";

export const CASE_STATUSES: CaseStatus[] = [
  "draft", "interviewing", "ready_for_extraction", "extracting", "knowledge_review", "documenting", "archived",
];

/** Linear lifecycle shown as a stepper on the case page (archived is a side exit). */
export const LIFECYCLE: CaseStatus[] = CASE_STATUSES.filter((s) => s !== "archived");

export interface User { id: string; email: string; name: string; roles: Role[] }
export interface UserSummary { id: string; name: string; roles?: Role[] }

export interface KnowledgeCase {
  id: string;
  title: string;
  domain: string;
  objective: string;
  contextNotes: string | null;
  status: CaseStatus;
  expert: UserSummary;
  createdBy: UserSummary;
  createdAt: string;
  updatedAt: string;
}

export interface Problem { status: number; detail: string; code: string; errors?: { path: string; message: string }[] }

export const statusLabel = (s: CaseStatus) => s.replace(/_/g, " ");

export type CoverageStatus = "not_started" | "partial" | "covered";
export interface Topic { topic_id: string; title: string; goal: string }

export interface RunView {
  model: string; effort: string; promptVersion: string; latencyMs: number; costUsd: number | null;
  inputTokens: number; outputTokens: number; cacheReadTokens: number; llmCalls: number; fallbackUsed: boolean;
}
export interface TurnView {
  id: string; seq: number; speaker: "interviewer" | "expert"; content: string; createdAt: string;
  meta: { topic_id?: string; intent?: string; rationale?: string; suggest_wrap_up?: boolean };
  aiRun?: RunView; // managers only
}
export interface SessionView {
  id: string; caseId: string; status: "active" | "completed" | "abandoned";
  plan: Topic[]; coverage: Record<string, CoverageStatus>;
  startedAt: string; endedAt: string | null; turns: TurnView[];
  awaitingFollowUp: boolean; suggestWrapUp: boolean;
  usage?: { calls: number; costUsd: number; latencyMs: number; inputTokens: number; outputTokens: number }; // managers only
}
export interface SessionSummary { id: string; status: SessionView["status"]; startedAt: string; endedAt: string | null; turnCount: number }
