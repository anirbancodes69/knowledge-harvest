import { z } from "zod";
import { CaseStatus } from "../generated/prisma/client";

const text = (max: number) => z.string().trim().min(1).max(max);

export const createCaseSchema = z.object({
  title: text(200),
  domain: text(200),
  objective: text(4000),
  contextNotes: z.string().trim().max(8000).optional(),
  expertId: z.string().uuid(),
});
export type CreateCaseDto = z.infer<typeof createCaseSchema>;

export const updateCaseSchema = createCaseSchema.partial().refine((v) => Object.keys(v).length > 0, "Nothing to update");
export type UpdateCaseDto = z.infer<typeof updateCaseSchema>;

export const listCasesQuerySchema = z.object({ status: z.nativeEnum(CaseStatus).optional() });
export type ListCasesQuery = z.infer<typeof listCasesQuerySchema>;
