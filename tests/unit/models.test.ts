import { APICallError } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isUnavailable } from "@/server/agents/llm";

afterEach(() => vi.unstubAllEnvs());
const failure = (statusCode?: number) => new APICallError({ message: "x", url: "https://model.example", requestBodyValues: {}, statusCode });

describe("falling back to another model", () => {
  it("happens when a model is overloaded, over its limit, retired or silent", () => {
    for (const code of [undefined, 404, 408, 429, 500, 503]) expect(isUnavailable(failure(code))).toBe(true);
    expect(isUnavailable(new DOMException("too slow", "TimeoutError"))).toBe(true);
  });
  it("does not hide a bad key, a bad request or a bad answer", () => {
    for (const code of [400, 401, 403]) expect(isUnavailable(failure(code))).toBe(false);
    expect(isUnavailable(new Error("The model gave an empty answer"))).toBe(false);
  });
  it("uses the names in order, and there is always more than one for Google", async () => {
    const names = async (model: string) => {
      vi.stubEnv("LLM_PROVIDER", "google"); vi.stubEnv("LLM_API_KEY", "x"); vi.stubEnv("LLM_MODEL", model);
      vi.resetModules(); // settings are read once
      return (await import("@/server/agents/llm")).modelNames();
    };
    expect((await names("")).length).toBeGreaterThan(1);
    expect(await names("first, second")).toEqual(["first", "second"]);
  });
});
