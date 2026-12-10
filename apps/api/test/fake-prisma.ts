import { randomUUID } from "node:crypto";
import { Prisma } from "../src/generated/prisma/client";

type Row = Record<string, any>;

/** Minimal in-memory stand-in for the PrismaService methods the M1 code uses. */
export class FakePrisma {
  users: Row[] = [];
  cases: Row[] = [];

  user = {
    findUnique: async ({ where }: any) =>
      this.users.find((u) => (where.id ? u.id === where.id : u.email === where.email)) ?? null,
    findMany: async ({ where, select }: any = {}) => {
      let rows = this.users;
      if (where?.roles?.has) rows = rows.filter((u) => u.roles.includes(where.roles.has));
      return rows.map((u) => (select ? Object.fromEntries(Object.keys(select).map((k) => [k, u[k]])) : u));
    },
  };

  knowledgeCase = {
    findMany: async ({ where }: any = {}) =>
      this.cases.filter((c) => !where?.status || c.status === where.status).map((c) => this.withRels(c)),
    findUnique: async ({ where }: any) => {
      const c = this.cases.find((c) => c.id === where.id);
      return c ? this.withRels(c) : null;
    },
    create: async ({ data }: any) => {
      const c = { id: randomUUID(), status: "draft", contextNotes: null, createdAt: new Date(), updatedAt: new Date(), ...data };
      this.cases.push(c);
      return this.withRels(c);
    },
    update: async ({ where, data }: any) => {
      const c = this.cases.find((c) => c.id === where.id)!;
      Object.assign(c, data, { updatedAt: new Date() });
      return this.withRels(c);
    },
    updateMany: async ({ where, data }: any) => {
      const hits = this.cases.filter((c) => c.id === where.id && c.status === where.status);
      hits.forEach((c) => Object.assign(c, data));
      return { count: hits.length };
    },
  };

  sessions: Row[] = [];
  turns: Row[] = [];
  runs: Row[] = [];

  /** No rollback: good enough for tests, which only need the happy path to commit. */
  $transaction = async (fn: (tx: this) => Promise<any>) => fn(this);

  interviewSession = {
    create: async ({ data }: any) => {
      const s = { id: randomUUID(), status: "active", startedAt: new Date(), endedAt: null, createdAt: new Date(), ...data };
      this.sessions.push(s);
      return s;
    },
    findUnique: async ({ where, include }: any) => {
      const s = this.sessions.find((s) => s.id === where.id);
      if (!s) return null;
      return include?.turns ? { ...s, turns: this.turnsOf(s.id, true) } : s;
    },
    findUniqueOrThrow: async (args: any) => (await this.interviewSession.findUnique(args))!,
    findFirst: async ({ where }: any) => this.sessions.find((s) => s.caseId === where.caseId && s.status === where.status) ?? null,
    findMany: async ({ where }: any) =>
      this.sessions.filter((s) => s.caseId === where.caseId).map((s) => ({ ...s, _count: { turns: this.turnsOf(s.id).length } })),
    update: async ({ where, data }: any) => {
      const s = this.sessions.find((s) => s.id === where.id)!;
      Object.assign(s, data);
      return s;
    },
  };

  interviewTurn = {
    create: async ({ data }: any) => {
      if (this.turns.some((t) => t.sessionId === data.sessionId && t.seq === data.seq)) {
        throw new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" });
      }
      const t = { id: randomUUID(), createdAt: new Date(), meta: null, aiRunId: null, ...data };
      this.turns.push(t);
      return t;
    },
    findFirst: async ({ where }: any) => this.turnsOf(where.sessionId).at(-1) ?? null,
    count: async ({ where }: any) =>
      this.turns.filter((t) => t.sessionId === where.sessionId && (!where.speaker || t.speaker === where.speaker)).length,
  };

  aiRun = {
    create: async ({ data }: any) => {
      const r = { id: randomUUID(), createdAt: new Date(), ...data };
      this.runs.push(r);
      return r;
    },
    update: async ({ where, data }: any) => Object.assign(this.runs.find((r) => r.id === where.id)!, data),
    aggregate: async ({ where }: any) => {
      const rs = this.runs.filter((r) => r.sessionId === where.sessionId);
      const sum = (k: string) => rs.reduce((a, r) => a + Number(r[k] ?? 0), 0);
      return { _count: rs.length, _sum: { costUsd: sum("costUsd"), latencyMs: sum("latencyMs"), inputTokens: sum("inputTokens"), outputTokens: sum("outputTokens") } };
    },
  };

  private turnsOf(sessionId: string, withRun = false) {
    return this.turns
      .filter((t) => t.sessionId === sessionId)
      .sort((a, b) => a.seq - b.seq)
      .map((t) => (withRun ? { ...t, aiRun: this.runs.find((r) => r.id === t.aiRunId) ?? null } : t));
  }

  addUser(u: Row) {
    const row = { id: randomUUID(), ...u };
    this.users.push(row);
    return row;
  }

  private withRels(c: Row) {
    const pick = (id: string) => {
      const u = this.users.find((u) => u.id === id);
      return u ? { id: u.id, name: u.name } : null;
    };
    return { ...c, expert: pick(c.expertId), createdBy: pick(c.createdById) };
  }
}
