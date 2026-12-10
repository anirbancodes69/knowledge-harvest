import { Controller, Get, Param, ParseUUIDPipe, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { Roles } from "../auth/auth.decorators";
import { ZodValidationPipe } from "../common/zod.pipe";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";

const summaryQuery = z.object({
  model: z.string().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

interface Row {
  workflow: string;
  model: string;
  prompt_version: string;
  calls: bigint;
  failed: bigint;
  cost_usd: Prisma.Decimal | null;
  input_tokens: bigint;
  output_tokens: bigint;
  cache_read_tokens: bigint;
  p50_ms: number | null;
  p95_ms: number | null;
  avg_ms: number | null;
}

@ApiTags("usage")
@ApiBearerAuth()
@Roles("manager")
@Controller()
export class UsageController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("cases/:id/usage")
  forCase(@Param("id", ParseUUIDPipe) id: string) {
    return this.rollup(Prisma.sql`case_id = ${id}::uuid`);
  }

  /** Per workflow + model + prompt version: calls, tokens, cost, latency percentiles. Used to compare models. */
  @Get("usage/summary")
  summary(@Query(new ZodValidationPipe(summaryQuery)) q: z.infer<typeof summaryQuery>) {
    const conds = [Prisma.sql`TRUE`];
    if (q.model) conds.push(Prisma.sql`model = ${q.model}`);
    if (q.from) conds.push(Prisma.sql`created_at >= ${q.from}`);
    if (q.to) conds.push(Prisma.sql`created_at < ${q.to}`);
    return this.rollup(Prisma.join(conds, " AND "));
  }

  private async rollup(where: Prisma.Sql) {
    const rows = await this.prisma.$queryRaw<Row[]>(Prisma.sql`
      SELECT workflow::text AS workflow, model, prompt_version,
             COUNT(*) AS calls,
             COUNT(*) FILTER (WHERE status <> 'succeeded') AS failed,
             SUM(cost_usd) AS cost_usd,
             SUM(input_tokens) AS input_tokens,
             SUM(output_tokens) AS output_tokens,
             SUM(cache_read_tokens) AS cache_read_tokens,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms) AS p50_ms,
             percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) AS p95_ms,
             AVG(latency_ms) AS avg_ms
      FROM ai_runs WHERE ${where}
      GROUP BY workflow, model, prompt_version
      ORDER BY workflow, model, prompt_version`);
    const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
    return rows.map((r) => ({
      workflow: r.workflow,
      model: r.model,
      promptVersion: r.prompt_version,
      calls: Number(r.calls),
      failedCalls: Number(r.failed),
      costUsd: num(r.cost_usd) ?? 0,
      inputTokens: Number(r.input_tokens),
      outputTokens: Number(r.output_tokens),
      cacheReadTokens: Number(r.cache_read_tokens),
      latencyMs: { avg: num(r.avg_ms) && Math.round(num(r.avg_ms)!), p50: num(r.p50_ms) && Math.round(num(r.p50_ms)!), p95: num(r.p95_ms) && Math.round(num(r.p95_ms)!) },
    }));
  }
}
