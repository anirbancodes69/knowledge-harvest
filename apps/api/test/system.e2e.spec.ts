import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AiClient } from "../src/ai-client/ai-client.service";
import { HealthController } from "../src/health.controller";
import { PrismaService } from "../src/prisma/prisma.service";
import { SystemController } from "../src/system/system.controller";

async function build(prisma: unknown, ai: unknown) {
  const mod = await Test.createTestingModule({
    controllers: [HealthController, SystemController],
    providers: [
      { provide: PrismaService, useValue: prisma },
      { provide: AiClient, useValue: ai },
    ],
  }).compile();
  const app = mod.createNestApplication();
  app.setGlobalPrefix("api/v1", { exclude: ["health"] });
  await app.init();
  return app;
}

describe("health endpoints", () => {
  let app: INestApplication;
  afterEach(() => app.close());

  it("GET /health is a plain liveness probe", async () => {
    app = await build({}, {});
    await request(app.getHttpServer()).get("/health").expect(200, { status: "ok" });
  });

  it("reports ok when db and ai are healthy", async () => {
    app = await build(
      { $queryRaw: jest.fn().mockResolvedValue([{ "?column?": 1 }]) },
      { status: jest.fn().mockResolvedValue({ status: "ok", llm_provider: "fake" }) },
    );
    const res = await request(app.getHttpServer()).get("/api/v1/system/health").expect(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.components.ai.llmProvider).toBe("fake");
  });

  it("reports degraded (not 500) when the ai service is down", async () => {
    app = await build(
      { $queryRaw: jest.fn().mockResolvedValue([]) },
      { status: jest.fn().mockRejectedValue(new Error("unreachable")) },
    );
    const res = await request(app.getHttpServer()).get("/api/v1/system/health").expect(200);
    expect(res.body.status).toBe("degraded");
    expect(res.body.components.ai.status).toBe("down");
    expect(res.body.components.db.status).toBe("ok");
  });
});
