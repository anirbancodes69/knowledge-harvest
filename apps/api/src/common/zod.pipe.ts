import { BadRequestException, PipeTransform } from "@nestjs/common";
import type { ZodType } from "zod";

export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const r = this.schema.safeParse(value);
    if (r.success) return r.data;
    throw new BadRequestException({
      message: "Validation failed",
      code: "VALIDATION_FAILED",
      errors: r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
}
