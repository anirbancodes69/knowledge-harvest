import { ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { AiClient, AiWorkflowFailure, type NextQuestionResponse } from "../ai-client/ai-client.service";
import { AiRunsService } from "../ai-runs/ai-runs.service";
import type { AuthUser } from "../auth/roles";
import { CasesService } from "../cases/cases.service";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";

type Coverage = Record<string, "not_started" | "partial" | "covered">;
interface Topic { topic_id: string; title: string; goal: string }

const turnInclude = { aiRun: true } as const;

@Injectable()
export class InterviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cases: CasesService,
    private readonly ai: AiClient,
    private readonly runs: AiRunsService,
  ) {}

  // ---------------------------------------------------------------- start
  /** Plans the interview with the AI first, then creates session + opening question + case transition atomically. */
  async start(caseId: string, user: AuthUser) {
    const c = await this.cases.get(caseId);
    this.assertCanRun(user, c.expertId);
    if (!["draft", "ready_for_extraction", "interviewing"].includes(c.status)) {
      throw new ConflictException({ message: `Cannot start an interview while the case is '${c.status}'`, code: "CASE_STATE_BLOCKS_INTERVIEW" });
    }
    const active = await this.prisma.interviewSession.findFirst({ where: { caseId, status: "active" } });
    if (active) throw new ConflictException({ message: "This case already has an active interview", code: "SESSION_ALREADY_ACTIVE" });

    const plan = await this.callAi("interview_plan", { caseId }, () =>
      this.ai.interviewPlan({
        case: { title: c.title, domain: c.domain, objective: c.objective, context_notes: c.contextNotes },
        expert: { name: c.expert.name },
      }),
    );
    const coverage: Coverage = Object.fromEntries(plan.value.topics.map((t) => [t.topic_id, "not_started"]));

    try {
      const sessionId = await this.prisma.$transaction(async (tx) => {
        const session = await tx.interviewSession.create({
          data: { caseId, plan: plan.value.topics as unknown as Prisma.InputJsonValue, coverage },
        });
        await tx.interviewTurn.create({
          data: {
            sessionId: session.id,
            seq: 1,
            speaker: "interviewer",
            content: plan.value.opening_question.text,
            meta: { topic_id: plan.value.opening_question.topic_id, intent: plan.value.opening_question.intent },
            aiRunId: plan.runId,
          },
        });
        await tx.aiRun.update({ where: { id: plan.runId }, data: { sessionId: session.id } });
        if (c.status !== "interviewing") await this.cases.transition(caseId, "interviewing", tx);
        return session.id;
      });
      return this.get(sessionId, user);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        throw new ConflictException({ message: "This case already has an active interview", code: "SESSION_ALREADY_ACTIVE" });
      }
      throw e;
    }
  }

  // ---------------------------------------------------------------- read
  async get(sessionId: string, user: AuthUser) {
    const s = await this.prisma.interviewSession.findUnique({
      where: { id: sessionId },
      include: { turns: { orderBy: { seq: "asc" }, include: turnInclude } },
    });
    if (!s) throw new NotFoundException({ message: "Session not found", code: "SESSION_NOT_FOUND" });

    const manager = user.roles.includes("manager");
    const turns = s.turns.map((t) => {
      const meta = (t.meta ?? {}) as Record<string, unknown>;
      // The interviewer's rationale is for managers only; cost/latency likewise.
      const { rationale, ...publicMeta } = meta;
      return {
        id: t.id,
        seq: t.seq,
        speaker: t.speaker,
        content: t.content,
        createdAt: t.createdAt,
        meta: manager ? meta : publicMeta,
        ...(manager && t.aiRun ? { aiRun: toRunView(t.aiRun) } : {}),
      };
    });
    const last = s.turns.at(-1);
    const lastInterviewerMeta = [...s.turns].reverse().find((t) => t.speaker === "interviewer")?.meta as { suggest_wrap_up?: boolean } | null;
    const usage = manager
      ? await this.prisma.aiRun.aggregate({ where: { sessionId }, _sum: { costUsd: true, latencyMs: true, inputTokens: true, outputTokens: true }, _count: true })
      : undefined;

    return {
      id: s.id,
      caseId: s.caseId,
      status: s.status,
      plan: s.plan as unknown as Topic[],
      coverage: s.coverage as unknown as Coverage,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      turns,
      awaitingFollowUp: s.status === "active" && last?.speaker === "expert",
      suggestWrapUp: lastInterviewerMeta?.suggest_wrap_up ?? false,
      ...(usage
        ? {
            usage: {
              calls: usage._count,
              costUsd: usage._sum.costUsd ? Number(usage._sum.costUsd) : 0,
              latencyMs: usage._sum.latencyMs ?? 0,
              inputTokens: usage._sum.inputTokens ?? 0,
              outputTokens: usage._sum.outputTokens ?? 0,
            },
          }
        : {}),
    };
  }

  async listForCase(caseId: string) {
    await this.cases.get(caseId);
    const rows = await this.prisma.interviewSession.findMany({
      where: { caseId },
      orderBy: { startedAt: "desc" },
      include: { _count: { select: { turns: true } } },
    });
    return rows.map((s) => ({ id: s.id, status: s.status, startedAt: s.startedAt, endedAt: s.endedAt, turnCount: s._count.turns }));
  }

  // ---------------------------------------------------------------- answer
  /**
   * Saves the expert's answer FIRST, then asks the AI for the follow-up. If the AI fails the answer
   * is already persisted and `followUp` can be retried; nothing the expert said is ever lost.
   */
  async answer(sessionId: string, content: string, user: AuthUser) {
    const { session, case: c } = await this.loadActive(sessionId);
    if (user.id !== c.expertId) throw new ForbiddenException({ message: "Only the assigned expert can answer", code: "NOT_ASSIGNED_EXPERT" });

    const last = await this.lastTurn(sessionId);
    if (last?.speaker !== "interviewer") {
      throw new ConflictException({ message: "Waiting for the interviewer's follow-up; retry it instead of sending another answer", code: "AWAITING_FOLLOW_UP" });
    }
    try {
      await this.prisma.interviewTurn.create({ data: { sessionId, seq: last.seq + 1, speaker: "expert", content } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        throw new ConflictException({ message: "Another answer was just submitted", code: "TURN_CONFLICT" });
      }
      throw e;
    }
    return this.generateFollowUp(session.id, user);
  }

  /** Retry after an AI failure: generates the interviewer follow-up for the pending expert turn. */
  async followUp(sessionId: string, user: AuthUser) {
    const { session, case: c } = await this.loadActive(sessionId);
    this.assertCanRun(user, c.expertId);
    const last = await this.lastTurn(sessionId);
    if (last?.speaker !== "expert") {
      throw new ConflictException({ message: "No answer is waiting for a follow-up", code: "NOTHING_PENDING" });
    }
    return this.generateFollowUp(session.id, user);
  }

  private async generateFollowUp(sessionId: string, user: AuthUser) {
    const s = await this.prisma.interviewSession.findUniqueOrThrow({
      where: { id: sessionId },
      include: { turns: { orderBy: { seq: "asc" } } },
    });
    const c = await this.cases.get(s.caseId);
    const plan = s.plan as unknown as Topic[];
    const previous = s.coverage as unknown as Coverage;
    const lastSeq = s.turns.at(-1)!.seq;

    const next = await this.callAi("next_question", { caseId: s.caseId, sessionId }, () =>
      this.ai.nextQuestion({
        case: { title: c.title, domain: c.domain, objective: c.objective, context_notes: c.contextNotes },
        plan,
        coverage: previous,
        transcript: s.turns.map((t) => ({ seq: t.seq, speaker: t.speaker, content: t.content })),
      }),
    );
    const q: NextQuestionResponse = next.value;

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.interviewTurn.create({
          data: {
            sessionId,
            seq: lastSeq + 1,
            speaker: "interviewer",
            content: q.question.text,
            meta: { topic_id: q.question.topic_id, intent: q.question.intent, rationale: q.question.rationale, suggest_wrap_up: q.suggest_wrap_up },
            aiRunId: next.runId,
          },
        });
        await tx.interviewSession.update({ where: { id: sessionId }, data: { coverage: q.coverage } });
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        throw new ConflictException({ message: "A follow-up was already generated", code: "TURN_CONFLICT" });
      }
      throw e;
    }
    return this.get(sessionId, user);
  }

  // ---------------------------------------------------------------- complete
  async complete(sessionId: string, user: AuthUser) {
    const { session, case: c } = await this.loadActive(sessionId);
    this.assertCanRun(user, c.expertId);
    const answers = await this.prisma.interviewTurn.count({ where: { sessionId, speaker: "expert" } });
    if (answers === 0) {
      throw new ConflictException({ message: "The expert has not answered anything yet", code: "NO_ANSWERS" });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.interviewSession.update({ where: { id: session.id }, data: { status: "completed", endedAt: new Date() } });
      if (c.status === "interviewing") await this.cases.transition(c.id, "ready_for_extraction", tx);
    });
    return this.get(sessionId, user);
  }

  // ---------------------------------------------------------------- helpers
  private assertCanRun(user: AuthUser, expertId: string) {
    if (!user.roles.includes("manager") && user.id !== expertId) {
      throw new ForbiddenException({ message: "Only a manager or the assigned expert can do this", code: "FORBIDDEN" });
    }
  }

  private async loadActive(sessionId: string) {
    const session = await this.prisma.interviewSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new NotFoundException({ message: "Session not found", code: "SESSION_NOT_FOUND" });
    if (session.status !== "active") {
      throw new ConflictException({ message: `Session is ${session.status}`, code: "SESSION_NOT_ACTIVE" });
    }
    return { session, case: await this.cases.get(session.caseId) };
  }

  private lastTurn(sessionId: string) {
    return this.prisma.interviewTurn.findFirst({ where: { sessionId }, orderBy: { seq: "desc" } });
  }

  /** Runs an AI call, records the run (success or failure) and maps failures to HTTP errors. */
  private async callAi<T extends { ai_run: Parameters<AiRunsService["record"]>[1] }>(
    workflow: "interview_plan" | "next_question",
    ctx: { caseId: string; sessionId?: string },
    fn: () => Promise<T>,
  ): Promise<{ value: T; runId: string }> {
    const started = Date.now();
    try {
      const value = await fn();
      return { value, runId: await this.runs.record(workflow, value.ai_run, ctx) };
    } catch (e) {
      if (e instanceof AiWorkflowFailure) {
        await this.runs.record(workflow, e.aiRun, ctx, { error: `${e.code}: ${e.message}`, latencyMs: Date.now() - started });
        const body = { message: e.code === "AI_REFUSED" ? "The AI declined to continue this request." : "The AI could not produce a valid response. Your answer is saved; please retry.", code: e.code };
        if (e.code === "AI_REFUSED") throw new ConflictException(body);
        throw new ServiceUnavailableException(body);
      }
      await this.runs.record(workflow, undefined, ctx, { error: (e as Error).message, latencyMs: Date.now() - started });
      throw e;
    }
  }
}

function toRunView(r: { model: string; effort: string; promptVersion: string; latencyMs: number; costUsd: Prisma.Decimal | null; inputTokens: number; outputTokens: number; cacheReadTokens: number; llmCalls: number; fallbackUsed: boolean }) {
  return {
    model: r.model,
    effort: r.effort,
    promptVersion: r.promptVersion,
    latencyMs: r.latencyMs,
    costUsd: r.costUsd === null ? null : Number(r.costUsd),
    inputTokens: r.inputTokens,
    outputTokens: r.outputTokens,
    cacheReadTokens: r.cacheReadTokens,
    llmCalls: r.llmCalls,
    fallbackUsed: r.fallbackUsed,
  };
}
