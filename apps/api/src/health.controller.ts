import { Controller, Get } from "@nestjs/common";
import { Public } from "./auth/auth.decorators";

/** Unauthenticated liveness probe for Docker health checks (outside /api/v1). */
@Public()
@Controller("health")
export class HealthController {
  @Get()
  live() {
    return { status: "ok" };
  }
}
