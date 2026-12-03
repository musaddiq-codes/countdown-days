import { describe, expect, it } from "vitest";
import { ENTITLEMENT_ID, PLANS, canCreateEvent, formatLimit, planFor } from "../planConfig";

describe("planConfig", () => {
  it("uses the agreed entitlement id", () => {
    expect(ENTITLEMENT_ID).toBe("countdown_days_pro");
  });

  it("Free allows 5 active events; Pro is unlimited", () => {
    expect(PLANS.free.maxActiveEvents).toBe(5);
    expect(canCreateEvent(4, false)).toBe(true);
    expect(canCreateEvent(5, false)).toBe(false);
    expect(canCreateEvent(50_000, true)).toBe(true);
    expect(planFor(true)).toBe(PLANS.pro);
    expect(formatLimit(PLANS.pro.maxActiveEvents)).toBe("Unlimited");
    expect(formatLimit(5)).toBe("5");
  });
});
