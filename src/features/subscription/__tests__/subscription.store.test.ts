import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  configure: true,
  getCustomerInfo: vi.fn(),
  restore: vi.fn(),
  purchase: vi.fn(),
  offering: vi.fn(),
  listener: null as null | ((info: unknown) => void),
}));

vi.mock("react-native", () => ({ Linking: { openURL: vi.fn() }, Platform: { OS: "android" } }));
vi.mock("react-native-purchases-ui", () => ({ default: {}, PAYWALL_RESULT: {} }));
vi.mock("react-native-purchases", () => ({
  default: {}, LOG_LEVEL: {},
  PURCHASES_ERROR_CODE: {
    PURCHASE_CANCELLED_ERROR: "CANCELLED", NETWORK_ERROR: "NETWORK", OFFLINE_CONNECTION_ERROR: "OFFLINE",
    PRODUCT_ALREADY_PURCHASED_ERROR: "OWNED", PURCHASE_NOT_ALLOWED_ERROR: "NOT_ALLOWED",
    PAYMENT_PENDING_ERROR: "PENDING", STORE_PROBLEM_ERROR: "STORE",
  },
}));

// The store talks to the SDK only through ./purchases, so that is the seam we fake.
vi.mock("../purchases", async () => {
  const actual = await vi.importActual<typeof import("../purchases")>("../purchases");
  return {
    ...actual,
    configurePurchases: () => h.configure,
    getCustomerInfo: () => h.getCustomerInfo(),
    restorePurchases: () => h.restore(),
    purchasePackage: (p: unknown) => h.purchase(p),
    getCurrentOffering: () => h.offering(),
    subscribeToCustomerInfo: (l: (info: unknown) => void) => { h.listener = l; return () => { h.listener = null; }; },
  };
});

const info = (active: boolean, extra: Record<string, unknown> = {}) => ({
  entitlements: {
    active: active
      ? { countdown_days_pro: { productIdentifier: "yearly", expirationDate: "2030-01-01T00:00:00Z", willRenew: true, billingIssueDetectedAt: null, ...extra } }
      : {},
  },
  managementURL: "https://play.google.com/store/account/subscriptions",
});

async function freshStore() {
  vi.resetModules();
  return (await import("../subscription.store")).useSubscriptionStore;
}

beforeEach(() => {
  h.configure = true;
  h.getCustomerInfo.mockReset();
  h.restore.mockReset();
  h.purchase.mockReset();
  h.offering.mockReset().mockResolvedValue({ availablePackages: [{ identifier: "$rc_monthly" }] });
  h.listener = null;
});

describe("subscription store (RevenueCat is the only authority)", () => {
  it("is Free and 'unavailable' when billing is not configured, without crashing", async () => {
    h.configure = false;
    const store = await freshStore();
    await store.getState().init();
    expect(store.getState()).toMatchObject({ status: "unavailable", isPro: false });
  });

  it("derives Pro from the countdown_days_pro entitlement only", async () => {
    h.getCustomerInfo.mockResolvedValue(info(true));
    const store = await freshStore();
    await store.getState().init();
    expect(store.getState()).toMatchObject({ status: "ready", isPro: true });
    expect(store.getState().info).toMatchObject({ productIdentifier: "yearly", willRenew: true, isLifetime: false });
  });

  it("treats an entitlement with no expiry as lifetime", async () => {
    h.getCustomerInfo.mockResolvedValue(info(true, { expirationDate: null, willRenew: false }));
    const store = await freshStore();
    await store.getState().init();
    expect(store.getState().info?.isLifetime).toBe(true);
  });

  it("a cancelled-but-unexpired subscription is still Pro (willRenew=false)", async () => {
    h.getCustomerInfo.mockResolvedValue(info(true, { willRenew: false }));
    const store = await freshStore();
    await store.getState().init();
    expect(store.getState().isPro).toBe(true);
    expect(store.getState().info?.willRenew).toBe(false);
  });

  it("surfaces a billing issue while keeping access", async () => {
    h.getCustomerInfo.mockResolvedValue(info(true, { billingIssueDetectedAt: "2030-01-01T00:00:00Z" }));
    const store = await freshStore();
    await store.getState().init();
    expect(store.getState()).toMatchObject({ isPro: true });
    expect(store.getState().info?.billingIssue).toBe(true);
  });

  it("drops Pro when the entitlement expires (listener update)", async () => {
    h.getCustomerInfo.mockResolvedValue(info(true));
    const store = await freshStore();
    await store.getState().init();
    h.listener?.(info(false));
    expect(store.getState().isPro).toBe(false);
  });

  it("offline refresh keeps the last known state and flags offline; it never invents Pro", async () => {
    h.getCustomerInfo.mockResolvedValueOnce(info(true));
    const store = await freshStore();
    await store.getState().init();
    h.getCustomerInfo.mockRejectedValueOnce({ code: "NETWORK", message: "offline" });
    await store.getState().refresh();
    expect(store.getState()).toMatchObject({ isPro: true, offline: true });

    const store2 = await freshStore();
    h.getCustomerInfo.mockRejectedValue({ code: "NETWORK", message: "offline" });
    await store2.getState().init();
    expect(store2.getState()).toMatchObject({ isPro: false, offline: true, status: "ready" });
  });

  it("only reports purchase success once the SDK confirms the entitlement", async () => {
    h.getCustomerInfo.mockResolvedValue(info(false));
    const store = await freshStore();
    await store.getState().init();

    h.purchase.mockResolvedValueOnce(info(false)); // store says done, entitlement not active yet
    const pending = await store.getState().purchase({} as never);
    expect(pending.ok).toBe(false);
    expect(store.getState().isPro).toBe(false);

    h.purchase.mockResolvedValueOnce(info(true));
    const ok = await store.getState().purchase({} as never);
    expect(ok.ok).toBe(true);
    expect(store.getState().isPro).toBe(true);
    expect(store.getState().busy).toBeNull();
  });

  it("a cancelled purchase is not an error and changes nothing", async () => {
    h.getCustomerInfo.mockResolvedValue(info(false));
    const store = await freshStore();
    await store.getState().init();
    h.purchase.mockRejectedValueOnce({ code: "CANCELLED", userCancelled: true, message: "x" });
    const r = await store.getState().purchase({} as never);
    expect(r).toMatchObject({ ok: false, cancelled: true });
    expect(store.getState().isPro).toBe(false);
  });

  it("restore: reports no-purchase, success, and offline separately", async () => {
    h.getCustomerInfo.mockResolvedValue(info(false));
    const store = await freshStore();
    await store.getState().init();

    h.restore.mockResolvedValueOnce(info(false));
    expect((await store.getState().restore()).message).toMatch(/No active Pro purchase/);

    h.restore.mockRejectedValueOnce({ code: "NETWORK", message: "x" });
    expect((await store.getState().restore()).message).toMatch(/offline/i);

    h.restore.mockResolvedValueOnce(info(true));
    expect(await store.getState().restore()).toMatchObject({ ok: true });
    expect(store.getState().isPro).toBe(true);
  });

  it("loads packages from the current offering", async () => {
    h.getCustomerInfo.mockResolvedValue(info(false));
    const store = await freshStore();
    await store.getState().init();
    await store.getState().loadOfferings();
    expect(store.getState().packages).toHaveLength(1);

    h.offering.mockResolvedValueOnce(null);
    await store.getState().loadOfferings();
    expect(store.getState().offeringsError).toMatch(/No subscription plans/);
  });
});
