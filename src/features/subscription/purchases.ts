import { Linking, Platform } from "react-native";
import Purchases, {
  LOG_LEVEL,
  PURCHASES_ERROR_CODE,
  type CustomerInfo,
  type PurchasesError,
  type PurchasesOffering,
  type PurchasesPackage,
} from "react-native-purchases";
import RevenueCatUI, { PAYWALL_RESULT } from "react-native-purchases-ui";
import { ENTITLEMENT_ID } from "./planConfig";

/**
 * Thin wrapper around the RevenueCat SDK. Everything billing-related goes through here so
 * screens and stores never touch the SDK directly.
 *
 *  - Anonymous RevenueCat user (no login): Restore Purchases ties purchases to the Google Play account.
 *  - Only the PUBLIC SDK key is read from EXPO_PUBLIC_REVENUECAT_API_KEY. Never ship a secret key.
 *  - Pro status is whatever the `countdown_days_pro` entitlement says; nothing is persisted by us.
 */

const API_KEY = process.env.EXPO_PUBLIC_REVENUECAT_API_KEY?.trim();
const ANDROID_PACKAGE = "com.omnix.timeleft";

let configured = false;

/** Safe to call more than once. Returns false when billing cannot be used (no key / unsupported platform). */
export function configurePurchases(): boolean {
  if (configured) return true;
  if (!API_KEY || Platform.OS === "web") return false;
  try {
    if (__DEV__) void Purchases.setLogLevel(LOG_LEVEL.DEBUG);
    Purchases.configure({ apiKey: API_KEY }); // no appUserID => anonymous user
    configured = true;
  } catch (error) {
    console.warn("[purchases] configure failed:", describeError(error).message);
  }
  return configured;
}

export const isPurchasesConfigured = () => configured;

/** What the UI needs to know about the Pro entitlement. Derived from RevenueCat, never stored by us. */
export type ProInfo = {
  isPro: boolean;
  productIdentifier: string | null;
  /** null for lifetime purchases. */
  expirationDate: string | null;
  willRenew: boolean;
  isLifetime: boolean;
  /** Google Play reported a payment problem (grace period / billing retry): access continues while the entitlement is active. */
  billingIssue: boolean;
  managementURL: string | null;
};

export function toProInfo(info: CustomerInfo): ProInfo {
  const ent = info.entitlements.active[ENTITLEMENT_ID];
  return {
    isPro: !!ent,
    productIdentifier: ent?.productIdentifier ?? null,
    expirationDate: ent?.expirationDate ?? null,
    willRenew: ent?.willRenew ?? false,
    isLifetime: !!ent && ent.expirationDate === null,
    billingIssue: !!ent?.billingIssueDetectedAt,
    managementURL: info.managementURL,
  };
}

export type PurchasesFailure = { message: string; offline: boolean; cancelled: boolean };

export function describeError(error: unknown): PurchasesFailure {
  const e = error as Partial<PurchasesError> | undefined;
  const code = e?.code;
  if (code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR || e?.userCancelled) {
    return { message: "Purchase cancelled.", offline: false, cancelled: true };
  }
  if (code === PURCHASES_ERROR_CODE.NETWORK_ERROR || code === PURCHASES_ERROR_CODE.OFFLINE_CONNECTION_ERROR) {
    return { message: "You appear to be offline. Check your connection and try again.", offline: true, cancelled: false };
  }
  switch (code) {
    case PURCHASES_ERROR_CODE.PRODUCT_ALREADY_PURCHASED_ERROR:
      return { message: "You already own this. Try Restore Purchases.", offline: false, cancelled: false };
    case PURCHASES_ERROR_CODE.PURCHASE_NOT_ALLOWED_ERROR:
    case PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR:
      return { message: "This purchase is not allowed or is still pending. It will unlock when Google Play confirms it.", offline: false, cancelled: false };
    case PURCHASES_ERROR_CODE.STORE_PROBLEM_ERROR:
      return { message: "Google Play had a problem. Please try again in a moment.", offline: false, cancelled: false };
    default:
      return { message: e?.message || "Something went wrong. Please try again.", offline: false, cancelled: false };
  }
}

export const getCustomerInfo = () => Purchases.getCustomerInfo();
export const restorePurchases = () => Purchases.restorePurchases();

export async function getCurrentOffering(): Promise<PurchasesOffering | null> {
  const offerings = await Purchases.getOfferings();
  return offerings.current ?? null;
}

export async function purchasePackage(pkg: PurchasesPackage): Promise<CustomerInfo> {
  const { customerInfo } = await Purchases.purchasePackage(pkg);
  return customerInfo;
}

/** Subscribes to customer-info changes (purchases, renewals, expiry). Returns an unsubscribe function. */
export function subscribeToCustomerInfo(listener: (info: CustomerInfo) => void): () => void {
  Purchases.addCustomerInfoUpdateListener(listener);
  return () => { Purchases.removeCustomerInfoUpdateListener(listener); };
}

export type PaywallOutcome = "purchased" | "restored" | "cancelled" | "error" | "unavailable";

/** Shows the RevenueCat Paywall configured in the dashboard (current offering). */
export async function presentPaywall(): Promise<PaywallOutcome> {
  try {
    const result = await RevenueCatUI.presentPaywall();
    switch (result) {
      case PAYWALL_RESULT.PURCHASED: return "purchased";
      case PAYWALL_RESULT.RESTORED: return "restored";
      case PAYWALL_RESULT.CANCELLED: return "cancelled";
      case PAYWALL_RESULT.NOT_PRESENTED: return "unavailable";
      default: return "error";
    }
  } catch {
    return "unavailable";
  }
}

/** Opens Customer Center; falls back to the Google Play subscription page if it cannot be shown. */
export async function openManageSubscription(managementURL: string | null): Promise<void> {
  try {
    await RevenueCatUI.presentCustomerCenter();
    return;
  } catch {
    // Customer Center needs a configured dashboard and a development/production build.
  }
  const url = managementURL ?? `https://play.google.com/store/account/subscriptions?package=${ANDROID_PACKAGE}`;
  await Linking.openURL(url);
}
