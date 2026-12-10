import { INestApplication } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import * as bcrypt from "bcryptjs";
import request from "supertest";
import { AuthModule } from "../src/auth/auth.module";
import { CasesModule } from "../src/cases/cases.module";
import { ProblemDetailsFilter } from "../src/common/problem-details.filter";
import { validateEnv } from "../src/config/env";
import { PrismaService } from "../src/prisma/prisma.service";
import { UsersController } from "../src/users/users.controller";
import { FakePrisma } from "./fake-prisma";

const PASSWORD = "correct-horse-battery";

describe("auth + cases (HTTP)", () => {
  let app: INestApplication;
  let db: FakePrisma;
  let http: ReturnType<typeof request>;
  const ids = {} as Record<string, string>;

  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: "postgresql://x:y@localhost:5432/z",
      REDIS_URL: "redis://localhost:6379",
      AI_SERVICE_URL: "http://localhost:8000",
      AI_SERVICE_TOKEN: "0123456789abcdef",
      JWT_SECRET: "test-jwt-secret-0123456789",
    });
    db = new FakePrisma();
    const hash = await bcrypt.hash(PASSWORD, 4);
    for (const [key, roles] of [["manager", ["manager"]], ["expert", ["expert"]], ["consumer", ["consumer"]]] as const) {
      ids[key] = db.addUser({ email: `${key}@example.com`, name: key, roles, passwordHash: hash }).id;
    }

    const mod = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }), AuthModule, CasesModule],
      controllers: [UsersController],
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
  });
  afterAll(() => app.close());

  const login = async (who: string) =>
    (await http.post("/api/v1/auth/login").send({ email: `${who}@example.com`, password: PASSWORD }).expect(201)).body.accessToken as string;
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const validCase = () => ({ title: "Kafka lag", domain: "Messaging", objective: "Capture consumer lag triage", expertId: ids.expert });

  describe("authentication", () => {
    it("rejects requests without a token, in problem+json", async () => {
      const res = await http.get("/api/v1/cases").expect(401);
      expect(res.headers["content-type"]).toContain("application/problem+json");
      expect(res.body).toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
    });

    it("rejects a garbage token", async () => {
      await http.get("/api/v1/cases").set(as("not.a.jwt")).expect(401);
    });

    it("logs in and returns the principal on /me", async () => {
      const token = await login("manager");
      const me = await http.get("/api/v1/me").set(as(token)).expect(200);
      expect(me.body).toMatchObject({ id: ids.manager, roles: ["manager"] });
      expect(me.body).not.toHaveProperty("passwordHash");
    });

    it("gives the same generic error for wrong password and unknown email", async () => {
      const a = await http.post("/api/v1/auth/login").send({ email: "manager@example.com", password: "nope" }).expect(401);
      const b = await http.post("/api/v1/auth/login").send({ email: "ghost@example.com", password: "nope" }).expect(401);
      expect(a.body.detail).toBe(b.body.detail);
    });

    it("validates the login body", async () => {
      await http.post("/api/v1/auth/login").send({ email: "not-an-email" }).expect(400);
    });
  });

  describe("authorization", () => {
    it("lets any authenticated user read cases but only managers create them", async () => {
      const consumer = await login("consumer");
      await http.get("/api/v1/cases").set(as(consumer)).expect(200);
      const res = await http.post("/api/v1/cases").set(as(consumer)).send(validCase()).expect(403);
      expect(res.body.code).toBe("FORBIDDEN");
    });

    it("exposes the user directory to managers only, without emails", async () => {
      await http.get("/api/v1/users").set(as(await login("expert"))).expect(403);
      const res = await http.get("/api/v1/users?role=expert").set(as(await login("manager"))).expect(200);
      expect(res.body).toEqual([{ id: ids.expert, name: "expert", roles: ["expert"] }]);
    });
  });

  describe("cases", () => {
    let manager: string;
    beforeAll(async () => {
      manager = await login("manager");
    });

    it("creates a draft case assigned to an expert", async () => {
      const res = await http.post("/api/v1/cases").set(as(manager)).send(validCase()).expect(201);
      expect(res.body).toMatchObject({ status: "draft", expert: { id: ids.expert }, createdBy: { id: ids.manager } });
    });

    it("rejects an expertId that is not an expert", async () => {
      const res = await http.post("/api/v1/cases").set(as(manager)).send({ ...validCase(), expertId: ids.consumer }).expect(400);
      expect(res.body.code).toBe("INVALID_EXPERT");
    });

    it("returns field-level validation errors", async () => {
      const res = await http.post("/api/v1/cases").set(as(manager)).send({ ...validCase(), title: "  ", expertId: "nope" }).expect(400);
      expect(res.body.code).toBe("VALIDATION_FAILED");
      expect(res.body.errors.map((e: any) => e.path).sort()).toEqual(["expertId", "title"]);
    });

    it("404s on unknown cases and 400s on malformed ids", async () => {
      await http.get("/api/v1/cases/00000000-0000-4000-8000-000000000000").set(as(manager)).expect(404);
      await http.get("/api/v1/cases/not-a-uuid").set(as(manager)).expect(400);
    });

    it("filters by status and rejects unknown statuses", async () => {
      await http.get("/api/v1/cases?status=archived").set(as(manager)).expect(200, []);
      await http.get("/api/v1/cases?status=bogus").set(as(manager)).expect(400);
    });

    it("edits drafts, then freezes the case once it leaves draft", async () => {
      const { id } = (await http.post("/api/v1/cases").set(as(manager)).send(validCase()).expect(201)).body;
      const edited = await http.patch(`/api/v1/cases/${id}`).set(as(manager)).send({ title: "New title" }).expect(200);
      expect(edited.body.title).toBe("New title");

      db.cases.find((c) => c.id === id)!.status = "interviewing"; // later milestones do this via sessions
      const res = await http.patch(`/api/v1/cases/${id}`).set(as(manager)).send({ title: "Too late" }).expect(409);
      expect(res.body.code).toBe("CASE_NOT_EDITABLE");
    });

    it("rejects an empty patch", async () => {
      const { id } = (await http.post("/api/v1/cases").set(as(manager)).send(validCase()).expect(201)).body;
      await http.patch(`/api/v1/cases/${id}`).set(as(manager)).send({}).expect(400);
    });

    it("archives a case once; a second archive is an invalid transition", async () => {
      const { id } = (await http.post("/api/v1/cases").set(as(manager)).send(validCase()).expect(201)).body;
      const ok = await http.post(`/api/v1/cases/${id}/archive`).set(as(manager)).expect(201);
      expect(ok.body.status).toBe("archived");
      const again = await http.post(`/api/v1/cases/${id}/archive`).set(as(manager)).expect(409);
      expect(again.body.code).toBe("INVALID_STATE_TRANSITION");
    });
  });
});
