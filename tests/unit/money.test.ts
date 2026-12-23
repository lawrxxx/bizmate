import { describe, expect, it } from "vitest";
import { formatMoney, parseUsdc, toDecimalString } from "@/lib/money";
import { SERVICES, expandServices } from "@/lib/services";
import { buildTasks, latestDeliverables, priceFor, revisionServices } from "@/server/agents/coordinator";

describe("money", () => {
  it("parses exactly and round-trips", () => {
    expect(parseUsdc("12.5")).toBe(125_000_000n);
    expect(parseUsdc("0.0000001")).toBe(1n);
    expect(parseUsdc(toDecimalString(123_456_789_123n))).toBe(123_456_789_123n);
  });
  it.each(["", "-1", "1.12345678", "1e5", "1,000", "abc", "1.", ".5", "NaN"])("refuses %j", (s) => {
    expect(() => parseUsdc(s)).toThrow();
  });
  it("formats for people", () => {
    expect(formatMoney(150_000_000n)).toBe("15.00 test USDC");
    expect(formatMoney(500_000)).toBe("0.05 test USDC");
    expect(formatMoney(12_345_000_001n)).toBe("1,234.5000001 test USDC");
    expect(formatMoney(-5_000_000n)).toBe("−0.50 test USDC");
  });
});

describe("pricing and planning", () => {
  it("line items always add up and limits nest", () => {
    for (const s of [["website"], ["research"], ["design", "content"]] as const) {
      const p = priceFor(expandServices([...s]));
      expect(p.line_items.reduce((n, i) => n + BigInt(i.amount), 0n)).toBe(p.price);
      expect(p.paymentLimit <= p.spendLimit && p.spendLimit <= p.price).toBe(true);
    }
  });
  it("a website brings its groundwork with it", () => {
    expect(expandServices(["website"])).toEqual(["research", "content", "design", "website"]);
    expect(expandServices(["design"])).toEqual(["design"]);
  });
  it("orders the work: research, then words and look, then build, then handover", () => {
    const t = buildTasks(expandServices(["website"]), {});
    const by = Object.fromEntries(t.map((x) => [x.kind === "handover" ? "handover" : x.agent, x]));
    expect(by.research_analyst!.depends_on).toEqual([]);
    expect(by.content_strategist!.depends_on).toEqual([by.research_analyst!.id]);
    expect(by.graphic_designer!.depends_on).toEqual([by.research_analyst!.id]);
    expect(new Set(by.web_developer!.depends_on)).toEqual(new Set([by.content_strategist!.id, by.graphic_designer!.id]));
    expect(by.handover!.depends_on).toHaveLength(4);
  });
  it("does not wait for services that were not bought", () => {
    const [content] = buildTasks(["content"], {});
    expect(content!.depends_on).toEqual([]);
  });
  it("a change to the look also updates the website, and nothing outside the job runs", () => {
    expect(revisionServices(["design"], ["research", "content", "design", "website"])).toEqual(["design", "website"]);
    expect(revisionServices(["website", "design"], ["design"])).toEqual(["design"]);
  });
  it("shows only the newest round from each agent", () => {
    const d = [{ agent: "graphic_designer", revision: 0 }, { agent: "web_developer", revision: 0 }, { agent: "web_developer", revision: 1 }] as const;
    expect(latestDeliverables([...d])).toEqual([d[0], d[2]]);
  });
  it("has a price for every service", () => { for (const s of Object.values(SERVICES)) expect(s.price > 0n).toBe(true); });
});
