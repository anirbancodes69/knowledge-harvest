import "server-only";
import { redirect } from "next/navigation";
import { apiBaseUrl } from "./health";
import { getToken } from "./session";
import type { Problem, User } from "./types";

export class ApiError extends Error {
  constructor(public problem: Problem) {
    super(problem.detail);
  }
}

/** Calls the NestJS api with the session token. 401 sends the user to /login. */
export async function apiFetch<T>(path: string, init: RequestInit & { json?: unknown; auth?: boolean } = {}): Promise<T> {
  const { json, auth = true, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (json !== undefined) headers.set("Content-Type", "application/json");
  if (auth) {
    const token = await getToken();
    if (!token) redirect("/login");
    headers.set("Authorization", `Bearer ${token}`);
  }
  const res = await fetch(`${apiBaseUrl()}/api/v1${path}`, {
    ...rest,
    headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
    cache: "no-store",
  });
  if (res.status === 401 && auth) redirect("/login");
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as Partial<Problem>;
    throw new ApiError({
      status: res.status,
      detail: body.detail ?? res.statusText,
      code: body.code ?? "ERROR",
      errors: body.errors,
    });
  }
  return (await res.json()) as T;
}

export const getCurrentUser = () => apiFetch<User>("/me");
