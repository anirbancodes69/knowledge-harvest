import { Injectable } from "@nestjs/common";
import { AiWorkflow } from "../generated/prisma/client";
import type { AiRunInfo } from "../ai-client/ai-client.service";
import { PrismaService } from "../prisma/prisma.service";

export interface RunContext {
  caseId?: string;
  sessionId?: string;
}

/** Persists the provenance, tokens, cost and latency of every AI call, including failed ones. */
@Injectable()
export class AiRunsService {
  constructor(private readonly prisma: PrismaService) {}

  async record(workflow: AiWorkflow, run: AiRunInfo | undefined, ctx: RunContext, opts: { error?: string; latencyMs?: number } = {}) {
    const row = await this.prisma.aiRun.create({
      data: {
        workflow,
        model: run?.model ?? "unknown",
        promptVersion: run?.prompt_version ?? "unknown",
        status: run?.status ?? "failed",
        effort: run?.effort ?? "unknown",
        inputTokens: run?.input_tokens ?? 0,
        outputTokens: run?.output_tokens ?? 0,
        cacheReadTokens: run?.cache_read_tokens ?? 0,
        cacheCreationTokens: run?.cache_creation_tokens ?? 0,
        costUsd: run?.cost_usd ?? null,
        llmCalls: run?.llm_calls ?? 1,
        latencyMs: run?.latency_ms ?? opts.latencyMs ?? 0,
        fallbackUsed: run?.fallback_used ?? false,
        error: opts.error?.slice(0, 2000),
        caseId: ctx.caseId,
        sessionId: ctx.sessionId,
      },
    });
    return row.id;
  }
}
