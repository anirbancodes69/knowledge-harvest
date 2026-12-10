import "server-only";
import { cookies } from "next/headers";

const COOKIE = "kh_token";
const MAX_AGE = 60 * 60 * 8; // keep in step with the api's JWT_EXPIRES_IN (8h)

export async function getToken(): Promise<string | undefined> {
  return (await cookies()).get(COOKIE)?.value;
}

/** httpOnly so the JWT is never readable by browser JavaScript. */
export async function setToken(token: string) {
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "true",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function clearToken() {
  (await cookies()).delete(COOKIE);
}
