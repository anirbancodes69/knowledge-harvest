import { CaseStatus } from "../generated/prisma/client";
import { assertTransition, canTransition, CASE_TRANSITIONS, InvalidStateTransitionError } from "./case-state";

const ALL = Object.values(CaseStatus);

describe("case state machine", () => {
  it("defines transitions for every status", () => {
    expect(Object.keys(CASE_TRANSITIONS).sort()).toEqual([...ALL].sort());
  });

  it("allows the happy path", () => {
    const path: CaseStatus[] = ["draft", "interviewing", "ready_for_extraction", "extracting", "knowledge_review", "documenting"];
    for (let i = 0; i < path.length - 1; i++) expect(canTransition(path[i], path[i + 1])).toBe(true);
  });

  it("allows archiving from every status except archived itself", () => {
    for (const s of ALL.filter((s) => s !== "archived")) expect(canTransition(s, "archived")).toBe(true);
  });

  it("treats archived as terminal", () => {
    for (const s of ALL) expect(canTransition("archived", s)).toBe(false);
  });

  it("rejects self-transitions and skipping steps", () => {
    for (const s of ALL) expect(canTransition(s, s)).toBe(false);
    expect(canTransition("draft", "extracting")).toBe(false);
    expect(canTransition("interviewing", "documenting")).toBe(false);
  });

  it("allows going back for a new session or a failed extraction", () => {
    expect(canTransition("ready_for_extraction", "interviewing")).toBe(true);
    expect(canTransition("extracting", "ready_for_extraction")).toBe(true);
  });

  it("assertTransition throws a coded 409", () => {
    expect(() => assertTransition("draft", "documenting")).toThrow(InvalidStateTransitionError);
    try {
      assertTransition("draft", "documenting");
    } catch (e: any) {
      expect(e.getStatus()).toBe(409);
      expect(e.getResponse().code).toBe("INVALID_STATE_TRANSITION");
    }
  });
});
