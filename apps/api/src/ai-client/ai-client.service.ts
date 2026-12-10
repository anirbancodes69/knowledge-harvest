import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { AiComponents } from "@kh/contracts";
import type { Env } from "../config/env";

type S = AiComponents["schemas"];
export type AiServiceStatus = S["ServiceStatus"];
export type AiRunInfo = S["AiRun"];
export type PlanRequest = S["PlanRequest"];
export type PlanResponse = S["PlanResponse"];
export type NextQuestionRequest = S["NextQuestionRequest"];
export type NextQuestionResponse = S["NextQuestionResponse"];

/** The AI service answered with a workflow failure. Failed calls still bill, so the run travels along. */
export class AiWorkflowFailure extends Error {
  constructor(
    public readonly httpStatus: number,
    public readonly code: string,
    message: string,
    public readonly aiRun?: AiRunInfo,
  ) {
    super(message);
  }
}

/**
 * The ONLY place in the api that calls the AI service. Adds the service token, enforces a timeout,
 * and maps failures to AiWorkflowFailure (workflow errors) or ServiceUnavailable (transport).
 */
@Injectable()
export class AiClient {
  private readonly baseUrl: string;
  private readonly token: string;

  constructor(config: ConfigService<Env, true>) {
    this.baseUrl = config.get("AI_SERVICE_URL");
    this.token = config.get("AI_SERVICE_TOKEN");
  }

  status(timeoutMs = 3000) {
    return this.request<AiServiceStatus>("GET", "/v1/status", undefined, timeoutMs);
  }

  interviewPlan(body: PlanRequest) {
    return this.request<PlanResponse>("POST", "/v1/interview/plan", body, 120_000);
  }

  nextQuestion(body: NextQuestionRequest) {
    return this.request<NextQuestionResponse>("POST", "/v1/interview/next-question", body, 120_000);
  }

  private async request<T>(method: string, path: string, body?: unknown, timeoutMs = 30_000): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new ServiceUnavailableException({
        message: `AI service unreachable: ${(e as Error).message}`,
        code: "AI_UNAVAILABLE",
      });
    }
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { detail?: unknown; code?: string; ai_run?: AiRunInfo };
      if (err.code) {
        throw new AiWorkflowFailure(res.status, err.code, String(err.detail ?? err.code), err.ai_run);
      }
      throw new ServiceUnavailableException({ message: `AI service returned ${res.status}`, code: "AI_UNAVAILABLE" });
    }
    return (await res.json()) as T;
  }
}
