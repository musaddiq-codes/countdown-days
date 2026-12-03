import { create } from "zustand";
import type { CustomerInfo, PurchasesPackage } from "react-native-purchases";
import {
  configurePurchases, describeError, getCurrentOffering, getCustomerInfo, purchasePackage, restorePurchases,
  subscribeToCustomerInfo, toProInfo, type ProInfo,
} from "./purchases";

/**
 * Transient, in-memory entitlement state. RevenueCat is the authority (and keeps its own offline cache);
 * we never persist `isPro` ourselves.
 */
type Status = "idle" | "loading" | "ready" | "unavailable";
type Busy = "purchase" | "restore" | null;

export type ActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string; cancelled?: boolean };

type SubscriptionState = {
  status: Status;
  isPro: boolean;
  info: ProInfo | null;
  /** Packages of the current offering, or null until loaded. */
  packages: PurchasesPackage[] | null;
  offeringsError: string | null;
  /** The last refresh failed because the device is offline (cached info, if any, is still shown). */
  offline: boolean;
  busy: Busy;

  init: () => Promise<void>;
  refresh: () => Promise<void>;
  loadOfferings: () => Promise<void>;
  purchase: (pkg: PurchasesPackage) => Promise<ActionResult>;
  restore: () => Promise<ActionResult>;
  /** Call after the RevenueCat Paywall / Customer Center closes. */
  syncAfterExternalFlow: () => Promise<void>;
};

let unsubscribe: (() => void) | null = null;
let refreshing: Promise<void> | null = null;

export const useSubscriptionStore = create<SubscriptionState>((set, get) => {
  const apply = (customerInfo: CustomerInfo) => {
    const info = toProInfo(customerInfo);
    set({ info, isPro: info.isPro, status: "ready", offline: false });
  };

  return {
    status: "idle",
    isPro: false,
    info: null,
    packages: null,
    offeringsError: null,
    offline: false,
    busy: null,

    init: async () => {
      if (get().status !== "idle") return;
      if (!configurePurchases()) {
        set({ status: "unavailable" });
        return;
      }
      set({ status: "loading" });
      unsubscribe?.();
      unsubscribe = subscribeToCustomerInfo(apply);
      await get().refresh();
      void get().loadOfferings();
    },

    refresh: () => {
      if (get().status === "unavailable" || get().status === "idle") return Promise.resolve();
      // Coalesce overlapping refreshes (launch + foreground events).
      refreshing ??= (async () => {
        try {
          apply(await getCustomerInfo());
        } catch (error) {
          const failure = describeError(error);
          // Keep whatever we already know (RevenueCat's cache); never invent Pro.
          set({ status: "ready", offline: failure.offline });
        } finally {
          refreshing = null;
        }
      })();
      return refreshing;
    },

    loadOfferings: async () => {
      if (get().status === "unavailable" || get().status === "idle") return;
      try {
        const offering = await getCurrentOffering();
        set({
          packages: offering?.availablePackages ?? [],
          offeringsError: offering ? null : "No subscription plans are available right now.",
        });
      } catch (error) {
        set({ packages: null, offeringsError: describeError(error).message });
      }
    },

    purchase: async (pkg) => {
      if (get().busy) return { ok: false, message: "Another action is in progress." };
      set({ busy: "purchase" });
      try {
        const customerInfo = await purchasePackage(pkg);
        apply(customerInfo);
        // Only claim success once the SDK confirms the entitlement is active.
        return get().isPro
          ? { ok: true, message: "Thank you! Pro is now unlocked." }
          : { ok: false, message: "Purchase completed but Pro is not active yet. Try Restore Purchases in a moment." };
      } catch (error) {
        const failure = describeError(error);
        return { ok: false, message: failure.message, cancelled: failure.cancelled };
      } finally {
        set({ busy: null });
      }
    },

    restore: async () => {
      if (get().busy) return { ok: false, message: "Another action is in progress." };
      set({ busy: "restore" });
      try {
        apply(await restorePurchases());
        return get().isPro
          ? { ok: true, message: "Purchases restored. Pro is active." }
          : { ok: false, message: "No active Pro purchase was found for this Google Play account." };
      } catch (error) {
        return { ok: false, message: describeError(error).message };
      } finally {
        set({ busy: null });
      }
    },

    syncAfterExternalFlow: () => get().refresh(),
  };
});
