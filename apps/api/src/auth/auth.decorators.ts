import { createParamDecorator, ExecutionContext, SetMetadata } from "@nestjs/common";
import type { AuthUser, Role } from "./roles";

export const IS_PUBLIC = "isPublic";
export const ROLES_KEY = "roles";

/** Skip authentication (login, liveness). Everything else requires a valid JWT. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Require at least one of the given roles. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user,
);
