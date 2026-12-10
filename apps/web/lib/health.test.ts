import { describe, expect, it } from "vitest";
import { fetchSystemHealth } from "./health";

describe("fetchSystemHealth", () => {
  it("returns the api payload on success", async () => {
    const body = { status: "ok", components: { api: { status: "ok" } } };
    const f = (async () => new Response(JSON.stringify(body))) as unknown as typeof fetch;
    expect(await fetchSystemHealth(f)).toEqual(body);
  });

  it("reports unreachable instead of throwing when the api is down", async () => {
    const f = (async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;
    const h = await fetchSystemHealth(f);
    expect(h.status).toBe("unreachable");
    expect(h.components.api?.detail).toContain("ECONNREFUSED");
  });

  it("reports unreachable on non-2xx", async () => {
    const f = (async () => new Response("", { status: 502 })) as unknown as typeof fetch;
    expect((await fetchSystemHealth(f)).status).toBe("unreachable");
  });
});
