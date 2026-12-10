import { INestApplication } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import * as bcrypt from "bcryptjs";
import request from "supertest";
import { AiClient, AiWorkflowFailure, type AiRunInfo } from "../src/ai-client/ai-client.service";
import { AiRunsModule } from "../src/ai-runs/ai-runs.module";
import { AuthModule } from "../src/auth/auth.module";
import { CasesModule } from "../src/cases/cases.module";
import { ProblemDetailsFilter } from "../src/common/problem-details.filter";
import { validateEnv } from "../src/config/env";
import { InterviewsController } from "../src/interviews/interviews.controller";
import { InterviewsService } from "../src/interviews/interviews.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { FakePrisma } from "./fake-prisma";

const PASSWORD = "correct-horse-battery";
const TOPICS = ["t1", "t2", "t3", "t4"].map((id) => ({ topic_id: id, title: `Topic ${id}`, goal: `Goal ${id}` }));
const run = (over: Partial<AiRunInfo> = {}): AiRunInfo => ({
  model: "claude-opus-5-5", prompt_version: "x@1", status: "succeeded", effort: "low",
  input_tokens: 100, output_tokens: 20, cache_read_tokens: 0, cache_creation_tokens: 0,
  cost_usd: 0.0012, llm_calls: 1, latency_ms: 800, stop_reason: "end_turn", fallback_used: false, ...over,
});
const nextQ = (text = "Why that threshold?", wrap = false) => ({
  question: { text, topic_id: "t1", intent: "why", rationale: "Probe the rule of thumb" },
  coverage: { t1: "partial", t2: "not_started", t3: "not_started", t4: "not_started" },
  suggest_wrap_up: wrap,
  ai_run: run(),
});

describe("interviews (HTTP)", () => {
  let app: INestApplication;
  let db: FakePrisma;
  let http: ReturnType<typeof request>;
  let ai: { interviewPlan: jest.Mock; nextQuestion: jest.Mock };
  const ids = {} as Record<string, string>;
  const tokens = {} as Record<string, string>;
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });

  async function newCase() {
    const res = await http.post("/api/v1/cases").set(as("manager")).send({
      title: "Kafka lag", domain: "Messaging", objective: "Capture lag triage", expertId: ids.expert,
    }).expect(201);
    return res.body.id as string;
  }
  function startSession(caseId: string, who = "manager") {
    return http.post(`/api/v1/cases/${caseId}/sessions`).set(as(who));
  }

  beforeEach(async () => {
    Object.assign(process.env, {
      DATABASE_URL: "postgresql://x:y@localhost:5432/z", REDIS_URL: "redis://localhost:6379",
      AI_SERVICE_URL: "http://localhost:8000", AI_SERVICE_TOKEN: "0123456789abcdef", JWT_SECRET: "test-jwt-secret-0123456789",
    });
    db = new FakePrisma();
    const hash = await bcrypt.hash(PASSWORD, 4);
    for (const [key, roles] of [["manager", ["manager"]], ["expert", ["expert"]], ["expert2", ["expert"]], ["consumer", ["consumer"]]] as const) {
      ids[key] = db.addUser({ email: `${key}@example.com`, name: key, roles, passwordHash: hash }).id;
    }
    ai = {
      interviewPlan: jest.fn().mockResolvedValue({
        topics: TOPICS,
        opening_question: { text: "Tell me about the last lag incident?", topic_id: "t1", intent: "orient" },
        ai_run: run({ prompt_version: "interview_plan@1", effort: "medium", latency_ms: 3000 }),
      }),
      nextQuestion: jest.fn().mockResolvedValue(nextQ()),
    };
    const mod = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }), AuthModule, CasesModule, AiRunsModule],
      controllers: [InterviewsController],
      providers: [InterviewsService, { provide: AiClient, useValue: ai }],
    })
      .useMocker((t) => (t === PrismaService ? db : undefined))
      .overrideProvider(PrismaService)
      .useValue(db)
      .compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix("api/v1");
    app.useGlobalFilters(new ProblemDetailsFilter());
    await app.init();
    http = request(app.getHttpServer());
    for (const who of ["manager", "expert", "expert2", "consumer"]) {
      tokens[who] = (await http.post("/api/v1/auth/login").send({ email: `${who}@example.com`, password: PASSWORD })).body.accessToken;
    }
  });
  afterEach(() => app.close());

  describe("starting", () => {
    it("plans, stores the opening question as turn 1, and moves the case to interviewing", async () => {
      const caseId = await newCase();
      const res = await startSession(caseId).expect(201);
      expect(res.body.status).toBe("active");
      expect(res.body.plan).toHaveLength(4);
      expect(res.body.coverage).toEqual({ t1: "not_started", t2: "not_started", t3: "not_started", t4: "not_started" });
      expect(res.body.turns).toHaveLength(1);
      expect(res.body.turns[0]).toMatchObject({ seq: 1, speaker: "interviewer", content: "Tell me about the last lag incident?" });
      expect((await http.get(`/api/v1/cases/${caseId}`).set(as("manager"))).body.status).toBe("interviewing");
      // the plan call is recorded and linked to the new session
      expect(db.runs).toHaveLength(1);
      expect(db.runs[0]).toMatchObject({ workflow: "interview_plan", sessionId: res.body.id, caseId, status: "succeeded" });
    });

    it("passes case and expert context to the AI service", async () => {
      await startSession(await newCase()).expect(201);
      expect(ai.interviewPlan).toHaveBeenCalledWith({
        case: { title: "Kafka lag", domain: "Messaging", objective: "Capture lag triage", context_notes: null },
        expert: { name: "expert" },
      });
    });

    it("allows only one active session per case", async () => {
      const caseId = await newCase();
      await startSession(caseId).expect(201);
      const again = await startSession(caseId).expect(409);
      expect(again.body.code).toBe("SESSION_ALREADY_ACTIVE");
    });

    it("limits who can start: manager or the assigned expert only", async () => {
      const caseId = await newCase();
      await startSession(caseId, "consumer").expect(403);
      expect((await startSession(caseId, "expert2").expect(403)).body.code).toBe("FORBIDDEN");
      await startSession(caseId, "expert").expect(201);
    });

    it("leaves no session behind and records a failed run when planning fails", async () => {
      ai.interviewPlan.mockRejectedValue(new AiWorkflowFailure(422, "AI_VALIDATION_FAILED", "bad plan", run({ status: "validation_failed", llm_calls: 2 })));
      const caseId = await newCase();
      const res = await startSession(caseId).expect(503);
      expect(res.body.code).toBe("AI_VALIDATION_FAILED");
      expect(db.sessions).toHaveLength(0);
      expect((await http.get(`/api/v1/cases/${caseId}`).set(as("manager"))).body.status).toBe("draft");
      expect(db.runs[0]).toMatchObject({ status: "validation_failed", llmCalls: 2 });
    });

    it("refuses to start on archived cases", async () => {
      const caseId = await newCase();
      await http.post(`/api/v1/cases/${caseId}/archive`).set(as("manager")).expect(201);
      expect((await startSession(caseId).expect(409)).body.code).toBe("CASE_STATE_BLOCKS_INTERVIEW");
    });
  });

  describe("answering", () => {
    let sessionId: string;
    beforeEach(async () => {
      sessionId = (await startSession(await newCase()).expect(201)).body.id;
    });
    const answer = (who: string, content = "Lag hit 50k; I restarted the consumer.") =>
      http.post(`/api/v1/sessions/${sessionId}/turns`).set(as(who)).send({ content });

    it("saves the answer, appends the AI follow-up and updates coverage", async () => {
      const res = await answer("expert").expect(201);
      expect(res.body.turns.map((t: any) => [t.seq, t.speaker])).toEqual([[1, "interviewer"], [2, "expert"], [3, "interviewer"]]);
      expect(res.body.turns[2].content).toBe("Why that threshold?");
      expect(res.body.coverage.t1).toBe("partial");
      expect(res.body.awaitingFollowUp).toBe(false);
    });

    it("sends the full ordered transcript and previous coverage to the AI", async () => {
      await answer("expert").expect(201);
      const arg = ai.nextQuestion.mock.calls[0][0];
      expect(arg.transcript).toEqual([
        { seq: 1, speaker: "interviewer", content: "Tell me about the last lag incident?" },
        { seq: 2, speaker: "expert", content: "Lag hit 50k; I restarted the consumer." },
      ]);
      expect(arg.plan).toHaveLength(4);
      expect(arg.coverage.t1).toBe("not_started");
    });

    it("preserves the expert's words verbatim, without trimming interior whitespace or markup", async () => {
      const text = "Check <lag> first.\n\n  Then restart: `kubectl rollout restart` ✔";
      await answer("expert", text).expect(201);
      expect(db.turns.find((t) => t.speaker === "expert")!.content).toBe(text);
    });

    it("only the assigned expert may answer", async () => {
      await answer("expert2").expect(403);
      await answer("manager").expect(403); // role guard
      await answer("consumer").expect(403);
      expect(db.turns).toHaveLength(1);
    });

    it("rejects empty and oversized answers", async () => {
      await answer("expert", "   ").expect(400);
      await answer("expert", "x".repeat(8001)).expect(400);
    });

    it("hides interviewer rationale and AI cost from non-managers, shows them to managers", async () => {
      await answer("expert").expect(201);
      const expertView = (await http.get(`/api/v1/sessions/${sessionId}`).set(as("expert"))).body;
      const managerView = (await http.get(`/api/v1/sessions/${sessionId}`).set(as("manager"))).body;
      expect(JSON.stringify(expertView)).not.toMatch(/rationale|Probe the rule|costUsd|aiRun|usage/);
      expect(managerView.turns[2].meta.rationale).toBe("Probe the rule of thumb");
      expect(managerView.turns[2].aiRun).toMatchObject({ model: "claude-opus-5-5", latencyMs: 800, costUsd: 0.0012 });
      expect(managerView.usage).toMatchObject({ calls: 2 });
    });

    it("records every next_question run", async () => {
      await answer("expert").expect(201);
      expect(db.runs.map((r) => r.workflow)).toEqual(["interview_plan", "next_question"]);
    });
  });

  describe("AI failures never lose an answer", () => {
    let sessionId: string;
    beforeEach(async () => {
      sessionId = (await startSession(await newCase()).expect(201)).body.id;
    });

    it("keeps the answer, reports the error, and lets the follow-up be retried", async () => {
      ai.nextQuestion.mockRejectedValueOnce(new AiWorkflowFailure(503, "AI_UPSTREAM_ERROR", "overloaded", run({ status: "failed", cost_usd: 0 })));
      const fail = await http.post(`/api/v1/sessions/${sessionId}/turns`).set(as("expert")).send({ content: "My answer" }).expect(503);
      expect(fail.body.code).toBe("AI_UPSTREAM_ERROR");
      expect(db.turns.map((t) => t.speaker)).toEqual(["interviewer", "expert"]);

      const pending = (await http.get(`/api/v1/sessions/${sessionId}`).set(as("expert"))).body;
      expect(pending.awaitingFollowUp).toBe(true);

      // A second answer is rejected: the retry path is the follow-up endpoint.
      const dup = await http.post(`/api/v1/sessions/${sessionId}/turns`).set(as("expert")).send({ content: "Again" }).expect(409);
      expect(dup.body.code).toBe("AWAITING_FOLLOW_UP");

      const ok = await http.post(`/api/v1/sessions/${sessionId}/follow-up`).set(as("expert")).expect(201);
      expect(ok.body.awaitingFollowUp).toBe(false);
      expect(ok.body.turns).toHaveLength(3);
      expect(db.runs.map((r) => r.status)).toEqual(["succeeded", "failed", "succeeded"]);
    });

    it("maps a refusal to 409 AI_REFUSED", async () => {
      ai.nextQuestion.mockRejectedValueOnce(new AiWorkflowFailure(409, "AI_REFUSED", "declined", run({ status: "refused" })));
      const res = await http.post(`/api/v1/sessions/${sessionId}/turns`).set(as("expert")).send({ content: "x" }).expect(409);
      expect(res.body.code).toBe("AI_REFUSED");
    });

    it("records a failed run even when the AI service is unreachable", async () => {
      ai.nextQuestion.mockRejectedValueOnce(new Error("ECONNREFUSED"));
      await http.post(`/api/v1/sessions/${sessionId}/turns`).set(as("expert")).send({ content: "x" }).expect(500);
      expect(db.runs.at(-1)).toMatchObject({ status: "failed", model: "unknown" });
    });

    it("follow-up with nothing pending is a conflict", async () => {
      const res = await http.post(`/api/v1/sessions/${sessionId}/follow-up`).set(as("expert")).expect(409);
      expect(res.body.code).toBe("NOTHING_PENDING");
    });
  });

  describe("completing", () => {
    it("needs at least one answer, then closes the session and readies the case", async () => {
      const caseId = await newCase();
      const sessionId = (await startSession(caseId).expect(201)).body.id;
      const early = await http.post(`/api/v1/sessions/${sessionId}/complete`).set(as("expert")).expect(409);
      expect(early.body.code).toBe("NO_ANSWERS");

      await http.post(`/api/v1/sessions/${sessionId}/turns`).set(as("expert")).send({ content: "Answer" }).expect(201);
      const done = await http.post(`/api/v1/sessions/${sessionId}/complete`).set(as("expert")).expect(201);
      expect(done.body.status).toBe("completed");
      expect(done.body.endedAt).not.toBeNull();
      expect((await http.get(`/api/v1/cases/${caseId}`).set(as("manager"))).body.status).toBe("ready_for_extraction");

      // read-only afterwards
      const late = await http.post(`/api/v1/sessions/${sessionId}/turns`).set(as("expert")).send({ content: "More" }).expect(409);
      expect(late.body.code).toBe("SESSION_NOT_ACTIVE");
    });

    it("a new interview can follow a completed one", async () => {
      const caseId = await newCase();
      const first = (await startSession(caseId).expect(201)).body.id;
      await http.post(`/api/v1/sessions/${first}/turns`).set(as("expert")).send({ content: "A" }).expect(201);
      await http.post(`/api/v1/sessions/${first}/complete`).set(as("expert")).expect(201);
      await startSession(caseId).expect(201);
      expect((await http.get(`/api/v1/cases/${caseId}`).set(as("manager"))).body.status).toBe("interviewing");
      const list = (await http.get(`/api/v1/cases/${caseId}/sessions`).set(as("consumer")).expect(200)).body;
      expect(list.map((s: any) => s.status).sort()).toEqual(["active", "completed"]);
    });

    it("unknown or malformed session ids", async () => {
      await http.get("/api/v1/sessions/00000000-0000-4000-8000-000000000000").set(as("manager")).expect(404);
      await http.get("/api/v1/sessions/nope").set(as("manager")).expect(400);
    });
  });
});
