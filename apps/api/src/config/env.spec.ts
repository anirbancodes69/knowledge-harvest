import { validateEnv } from "./env";

const valid = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  REDIS_URL: "redis://localhost:6379",
  AI_SERVICE_URL: "http://localhost:8000",
  AI_SERVICE_TOKEN: "0123456789abcdef",
  JWT_SECRET: "0123456789abcdef",
};

describe("validateEnv", () => {
  it("accepts a valid config and applies defaults", () => {
    const env = validateEnv(valid);
    expect(env.API_PORT).toBe(4000);
    expect(env.CORS_ORIGIN).toBe("http://localhost:3000");
  });

  it("coerces API_PORT from string", () => {
    expect(validateEnv({ ...valid, API_PORT: "5000" }).API_PORT).toBe(5000);
  });

  it("fails fast with a readable message on missing/short secrets", () => {
    expect(() => validateEnv({ ...valid, AI_SERVICE_TOKEN: "short" })).toThrow(/AI_SERVICE_TOKEN/);
    const { DATABASE_URL: _omit, ...rest } = valid;
    expect(() => validateEnv(rest)).toThrow(/DATABASE_URL/);
  });
});
