"use server";
import { redirect } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api";
import { setToken } from "@/lib/session";

export async function loginAction(_: { error?: string } | undefined, form: FormData) {
  try {
    const res = await apiFetch<{ accessToken: string }>("/auth/login", {
      method: "POST",
      auth: false,
      json: { email: String(form.get("email") ?? ""), password: String(form.get("password") ?? "") },
    });
    await setToken(res.accessToken);
  } catch (e) {
    if (e instanceof ApiError) return { error: e.problem.status === 401 ? "Invalid email or password." : e.problem.detail };
    return { error: "Cannot reach the server. Please try again." };
  }
  redirect("/cases");
}
