import { ConflictException } from "@nestjs/common";
import { CaseStatus } from "../generated/prisma/client";

/**
 * Allowed case status transitions. Later milestones drive most of these
 * (sessions, extraction, documents); M1 owns the rules and the `archive` action.
 */
export const CASE_TRANSITIONS: Record<CaseStatus, readonly CaseStatus[]> = {
  draft: ["interviewing", "archived"],
  interviewing: ["ready_for_extraction", "archived"],
  ready_for_extraction: ["interviewing", "extracting", "archived"], // new session, or start extraction
  extracting: ["knowledge_review", "ready_for_extraction", "archived"], // success, or job failure
  knowledge_review: ["documenting", "ready_for_extraction", "archived"], // generate docs, or re-extract
  documenting: ["knowledge_review", "archived"],
  archived: [],
};

export function canTransition(from: CaseStatus, to: CaseStatus): boolean {
  return CASE_TRANSITIONS[from].includes(to);
}

export class InvalidStateTransitionError extends ConflictException {
  constructor(from: CaseStatus, to: CaseStatus) {
    super({ message: `Cannot move case from '${from}' to '${to}'`, code: "INVALID_STATE_TRANSITION" });
  }
}

export function assertTransition(from: CaseStatus, to: CaseStatus): void {
  if (!canTransition(from, to)) throw new InvalidStateTransitionError(from, to);
}
