export type ComponentHealth = { status: "ok" | "down"; detail?: string; llmProvider?: string };
export type SystemHealth = {
  status: "ok" | "degraded" | "unreachable";
  components: Partial<Record<"api" | "db" | "ai", ComponentHealth>>;
};

/** Server-side: uses the internal Docker URL when set, else the public one. */
export function apiBaseUrl(): string {
  return process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
}

export async function fetchSystemHealth(fetchImpl: typeof fetch = fetch): Promise<SystemHealth> {
  try {
    const res = await fetchImpl(`${apiBaseUrl()}/api/v1/system/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { status: "unreachable", components: { api: { status: "down", detail: `HTTP ${res.status}` } } };
    return (await res.json()) as SystemHealth;
  } catch (e) {
    return { status: "unreachable", components: { api: { status: "down", detail: (e as Error).message } } };
  }
}
