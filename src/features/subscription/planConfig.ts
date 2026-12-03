/**
 * Single source of truth for plans, limits and feature flags.
 * Change a limit here and every gate in the app follows.
 *
 * NOTE: this is a practical consumer-app control, not tamper-proof authorization:
 * a modified APK can bypass local checks.
 */

/** The RevenueCat entitlement that unlocks Pro. Must match the dashboard exactly. */
export const ENTITLEMENT_ID = "countdown_days_pro";

/** Product identifiers configured in RevenueCat / Google Play (used only to order and label packages). */
export const PRODUCT_IDS = { monthly: "monthly", yearly: "yearly", lifetime: "lifetime" } as const;

export type PlanId = "free" | "pro";

export type PlanConfig = {
  /** Max countdowns that are still running. `Infinity` = unlimited. */
  maxActiveEvents: number;
};

export const PLANS: Record<PlanId, PlanConfig> = {
  free: { maxActiveEvents: 5 },
  pro: { maxActiveEvents: Number.POSITIVE_INFINITY },
};

/*
 * Proposed, NOT implemented (no such features exist in the app yet), so they are deliberately
 * absent from PLANS and from the paywall comparison: premium themes, extra customization, widgets.
 */

export const planFor = (isPro: boolean): PlanConfig => PLANS[isPro ? "pro" : "free"];

/** Whether another event may be created given how many are active now. */
export const canCreateEvent = (activeCount: number, isPro: boolean) =>
  activeCount < planFor(isPro).maxActiveEvents;

export const formatLimit = (limit: number) => (Number.isFinite(limit) ? String(limit) : "Unlimited");
