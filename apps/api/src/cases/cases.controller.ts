import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentUser, Roles } from "../auth/auth.decorators";
import type { AuthUser } from "../auth/roles";
import { ZodValidationPipe } from "../common/zod.pipe";
import {
  createCaseSchema,
  listCasesQuerySchema,
  updateCaseSchema,
  type CreateCaseDto,
  type ListCasesQuery,
  type UpdateCaseDto,
} from "./cases.schemas";
import { CasesService } from "./cases.service";

@ApiTags("cases")
@ApiBearerAuth()
@Controller("cases")
export class CasesController {
  constructor(private readonly cases: CasesService) {}

  @Get()
  list(@Query(new ZodValidationPipe(listCasesQuerySchema)) q: ListCasesQuery) {
    return this.cases.list(q.status);
  }

  @Get(":id")
  get(@Param("id", ParseUUIDPipe) id: string) {
    return this.cases.get(id);
  }

  @Roles("manager")
  @Post()
  create(@Body(new ZodValidationPipe(createCaseSchema)) dto: CreateCaseDto, @CurrentUser() user: AuthUser) {
    return this.cases.create(dto, user.id);
  }

  @Roles("manager")
  @Patch(":id")
  update(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodValidationPipe(updateCaseSchema)) dto: UpdateCaseDto) {
    return this.cases.update(id, dto);
  }

  @Roles("manager")
  @Post(":id/archive")
  archive(@Param("id", ParseUUIDPipe) id: string) {
    return this.cases.transition(id, "archived");
  }
}
