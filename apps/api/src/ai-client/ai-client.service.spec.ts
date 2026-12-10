import { ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AiClient } from "./ai-client.service";

const config = {
  get: (k: string) => ({ AI_SERVICE_URL: "http://ai:8000", AI_SERVICE_TOKEN: "tok-0123456789abcdef" })[k],
} as unknown as ConfigService<any, true>;

describe("AiClient", () => {
  afterEach(() => jest.restoreAllMocks());

  it("sends the bearer token and returns parsed status", async () => {
    const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ status: "ok", llm_provider: "fake" }), { status: 200 }),
    );
    const res = await new AiClient(config).status();
    expect(res.llm_provider).toBe("fake");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://ai:8000/v1/status");
    expect((init!.headers as Record<string, string>).Authorization).toBe("Bearer tok-0123456789abcdef");
  });

  it("maps non-2xx to ServiceUnavailable", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue(new Response("nope", { status: 401 }));
    await expect(new AiClient(config).status()).rejects.toThrow(ServiceUnavailableException);
  });

  it("maps network failure to ServiceUnavailable", async () => {
    jest.spyOn(global, "fetch").mockRejectedValue(new Error("ECONNREFUSED"));
    await expect(new AiClient(config).status()).rejects.toThrow(/unreachable/);
  });
});
