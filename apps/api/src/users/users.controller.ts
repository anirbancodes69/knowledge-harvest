import { Controller, Get, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { z } from "zod";
import { Roles } from "../auth/auth.decorators";
import { ROLES } from "../auth/roles";
import { ZodValidationPipe } from "../common/zod.pipe";
import { PrismaService } from "../prisma/prisma.service";

const querySchema = z.object({ role: z.enum(ROLES).optional() });

@ApiTags("users")
@ApiBearerAuth()
@Controller("users")
export class UsersController {
  constructor(private readonly prisma: PrismaService) {}

  /** Minimal directory (id, name, roles) so managers can pick an expert. Never exposes email or hashes. */
  @Roles("manager")
  @Get()
  list(@Query(new ZodValidationPipe(querySchema)) q: z.infer<typeof querySchema>) {
    return this.prisma.user.findMany({
      where: q.role ? { roles: { has: q.role } } : undefined,
      select: { id: true, name: true, roles: true },
      orderBy: { name: "asc" },
    });
  }
}
