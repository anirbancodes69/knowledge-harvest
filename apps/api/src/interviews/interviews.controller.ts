import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser, Roles } from "../auth/auth.decorators";
import type { AuthUser } from "../auth/roles";
import { ZodValidationPipe } from "../common/zod.pipe";
import { turnSchema, type TurnDto } from "./interviews.schemas";
import { InterviewsService } from "./interviews.service";

@ApiTags("interviews")
@ApiBearerAuth()
@Controller()
export class InterviewsController {
  constructor(private readonly interviews: InterviewsService) {}

  /** Plans the interview and returns the session with the opening question. */
  @Roles("manager", "expert")
  @Post("cases/:id/sessions")
  start(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.interviews.start(id, user);
  }

  @Get("cases/:id/sessions")
  list(@Param("id", ParseUUIDPipe) id: string) {
    return this.interviews.listForCase(id);
  }

  @Get("sessions/:id")
  get(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.interviews.get(id, user);
  }

  /** Saves the expert's answer, then returns the session including the AI's follow-up question. */
  @Roles("expert")
  @Post("sessions/:id/turns")
  answer(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(turnSchema)) dto: TurnDto, @CurrentUser() user: AuthUser) {
    return this.interviews.answer(id, dto.content, user);
  }

  /** Retries the AI follow-up after a failure. */
  @Roles("manager", "expert")
  @Post("sessions/:id/follow-up")
  followUp(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.interviews.followUp(id, user);
  }

  @Roles("manager", "expert")
  @Post("sessions/:id/complete")
  complete(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.interviews.complete(id, user);
  }
}
