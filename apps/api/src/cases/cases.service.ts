import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { CaseStatus, Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { assertTransition } from "./case-state";
import type { CreateCaseDto, UpdateCaseDto } from "./cases.schemas";

const include = {
  expert: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
} as const;

@Injectable()
export class CasesService {
  constructor(private readonly prisma: PrismaService) {}

  list(status?: CaseStatus) {
    return this.prisma.knowledgeCase.findMany({
      where: status ? { status } : undefined,
      include,
      orderBy: { updatedAt: "desc" },
    });
  }

  async get(id: string) {
    const c = await this.prisma.knowledgeCase.findUnique({ where: { id }, include });
    if (!c) throw new NotFoundException({ message: "Case not found", code: "CASE_NOT_FOUND" });
    return c;
  }

  async create(dto: CreateCaseDto, createdById: string) {
    await this.assertIsExpert(dto.expertId);
    return this.prisma.knowledgeCase.create({ data: { ...dto, createdById }, include });
  }

  /** Cases are editable only while in `draft`; after the first interview starts they are frozen. */
  async update(id: string, dto: UpdateCaseDto) {
    const existing = await this.get(id);
    if (existing.status !== "draft") {
      throw new ConflictException({
        message: `Case is '${existing.status}'; only draft cases can be edited`,
        code: "CASE_NOT_EDITABLE",
      });
    }
    if (dto.expertId) await this.assertIsExpert(dto.expertId);
    return this.prisma.knowledgeCase.update({ where: { id }, data: dto, include });
  }

  /**
   * Moves a case to a new status if the state machine allows it. The update is conditional on the
   * status we read, so two concurrent transitions cannot both succeed.
   */
  async transition(id: string, to: CaseStatus, db: Prisma.TransactionClient | PrismaService = this.prisma) {
    const existing = await this.get(id);
    assertTransition(existing.status, to);
    const { count } = await db.knowledgeCase.updateMany({
      where: { id, status: existing.status },
      data: { status: to },
    });
    if (count === 0) {
      throw new ConflictException({ message: "Case status changed concurrently; retry", code: "CONCURRENT_MODIFICATION" });
    }
    return this.get(id);
  }

  private async assertIsExpert(userId: string) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { roles: true } });
    if (!u || !u.roles.includes("expert")) {
      throw new BadRequestException({ message: "expertId must reference a user with the expert role", code: "INVALID_EXPERT" });
    }
  }
}
