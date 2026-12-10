export const ROLES = ["manager", "expert", "reviewer", "consumer"] as const;
export type Role = (typeof ROLES)[number];

/** Authenticated principal attached to the request by JwtAuthGuard. */
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  roles: Role[];
}
