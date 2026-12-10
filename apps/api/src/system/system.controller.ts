import { Controller, Get } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Public } from "../auth/auth.decorators";
import { AiClient } from "../ai-client/ai-client.service";
import { PrismaService } from "../prisma/prisma.service";

type Component = { status: "ok" | "down"; detail?: string };

@ApiTags("system")
@Controller("system")
export class SystemController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiClient,
  ) {}

  /** Aggregated health for the status page. Public, so it reports state only and never error details. */
  @Public()
  @Get("health")
  async health() {
    const [db, ai] = await Promise.all([this.checkDb(), this.checkAi()]);
    const status = db.status === "ok" && ai.status === "ok" ? "ok" : "degraded";
    return { status, components: { api: { status: "ok" } as Component, db, ai } };
  }

  private async checkDb(): Promise<Component> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: "ok" };
    } catch {
      return { status: "down" };
    }
  }

  private async checkAi(): Promise<Component & { llmProvider?: string }> {
    try {
      const s = await this.ai.status();
      return { status: "ok", llmProvider: s.llm_provider };
    } catch {
      return { status: "down" };
    }
  }
}
