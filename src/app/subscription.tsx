import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import type { PurchasesPackage } from "react-native-purchases";
import { ScalePressable } from "../components/ui/ScalePressable";
import { useNow } from "../features/countdown/countdown.hooks";
import { useEvents } from "../features/events/events.hooks";
import { PLANS, formatLimit } from "../features/subscription/planConfig";
import { openManageSubscription, presentPaywall } from "../features/subscription/purchases";
import { useSubscriptionStore, type ActionResult } from "../features/subscription/subscription.store";
import { colors } from "../theme";

export default function SubscriptionScreen() {
  const { status, isPro, info, packages, offeringsError, offline, busy, purchase, restore, loadOfferings, syncAfterExternalFlow } =
    useSubscriptionStore();
  const { data: events } = useEvents();
  const now = useNow();
  const activeCount = events.filter((e) => Date.parse(e.targetDate) > now).length;
  const [message, setMessage] = useState<ActionResult | null>(null);
  const [external, setExternal] = useState(false);

  const unavailable = status === "unavailable";
  const working = busy !== null || external;

  const report = (r: ActionResult) => { if (!(!r.ok && r.cancelled)) setMessage(r); };

  const showPaywall = async () => {
    setExternal(true);
    setMessage(null);
    const outcome = await presentPaywall();
    await syncAfterExternalFlow();
    setExternal(false);
    if (outcome === "unavailable") setMessage({ ok: false, message: "The plans screen isn't available right now. You can still choose a plan below." });
    else if (outcome === "error") setMessage({ ok: false, message: "Something went wrong. If you were charged, tap Restore purchases." });
    else if (outcome === "purchased" || outcome === "restored") {
      setMessage(useSubscriptionStore.getState().isPro
        ? { ok: true, message: "Thank you! Pro is now unlocked." }
        : { ok: false, message: "Google Play hasn't confirmed Pro yet. Try Restore purchases in a moment." });
    }
  };

  const manage = async () => {
    setExternal(true);
    try { await openManageSubscription(info?.managementURL ?? null); await syncAfterExternalFlow(); }
    catch { setMessage({ ok: false, message: "Couldn't open subscription management. Open Google Play → Payments & subscriptions." }); }
    finally { setExternal(false); }
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Text style={styles.title} accessibilityRole="header">TickToo Pro</Text>
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Close" hitSlop={12} style={styles.close}>
          <Ionicons name="close" size={22} color={colors.text} />
        </Pressable>
      </View>

      {unavailable ? (
        <Banner tone="warn" text="Purchases aren't available in this build (no RevenueCat key configured). Everything on the Free plan still works." />
      ) : isPro && info ? (
        <Banner
          tone="ok"
          text={
            info.isLifetime ? "You have lifetime Pro. Thank you!"
            : info.billingIssue ? "Pro is active, but Google Play couldn't charge your payment method. Update it in Google Play to avoid losing Pro."
            : info.expirationDate ? `Pro is active. ${info.willRenew ? "Renews" : "Ends"} on ${new Date(info.expirationDate).toLocaleDateString()}.`
            : "Pro is active."
          }
        />
      ) : null}
      {offline && !unavailable && <Banner tone="warn" text="You're offline. Showing the last known status; purchases need a connection." />}

      <View style={styles.card} accessible accessibilityLabel="Free versus Pro comparison">
        <View style={styles.tableRow}>
          <Text style={[styles.cell, styles.head]} />
          <Text style={[styles.cellNum, styles.head]}>FREE</Text>
          <Text style={[styles.cellNum, styles.head, { color: colors.primaryLight }]}>PRO</Text>
        </View>
        <Compare label="Active countdowns" free={formatLimit(PLANS.free.maxActiveEvents)} pro={formatLimit(PLANS.pro.maxActiveEvents)} />
        <Compare label="Create, edit, delete, sort, filter" free="✓" pro="✓" />
        <Compare label="Export & import (CSV, Excel, JSON)" free="✓" pro="✓" />
        <Compare label="Works offline, no account" free="✓" pro="✓" />
        <Text style={styles.fine}>
          {isPro ? "" : `You have ${activeCount} active. `}
          If Pro ever ends, your countdowns stay: you just can&apos;t add new ones past the Free limit.
        </Text>
      </View>

      {!isPro && !unavailable && (
        <>
          <Text style={styles.section}>CHOOSE A PLAN</Text>
          {packages === null && !offeringsError ? (
            <ActivityIndicator color={colors.primary} style={{ marginVertical: 18 }} />
          ) : offeringsError ? (
            <View style={styles.card}>
              <Text style={styles.muted}>{offeringsError}</Text>
              <Pressable onPress={() => void loadOfferings()} accessibilityRole="button" style={styles.link}><Text style={styles.linkText}>Try again</Text></Pressable>
            </View>
          ) : (
            packages?.map((pkg) => (
              <PackageCard key={pkg.identifier} pkg={pkg} disabled={working} loading={busy === "purchase"} onPress={async () => { setMessage(null); report(await purchase(pkg)); }} />
            ))
          )}
          <ScalePressable onPress={showPaywall} disabled={working} accessibilityRole="button" accessibilityLabel="See all plans" style={[styles.secondaryBtn, working && { opacity: 0.5 }]}>
            <Text style={styles.secondaryText}>See all plans</Text>
          </ScalePressable>
        </>
      )}

      {message && (
        <Text accessibilityLiveRegion="polite" style={[styles.message, { color: message.ok ? colors.success : colors.danger }]}>{message.message}</Text>
      )}

      {!unavailable && (
        <View style={styles.actions}>
          <ActionRow icon="refresh-outline" label="Restore purchases" detail="Already subscribed or bought Lifetime? Re-link it to this phone." loading={busy === "restore"} disabled={working}
            onPress={async () => { setMessage(null); report(await restore()); }} />
          <ActionRow icon="settings-outline" label="Manage subscription" detail="Cancel, change plan or update payment in Google Play." disabled={working} onPress={manage} />
        </View>
      )}

      <Text style={styles.fine}>
        Purchases are processed by Google Play and linked to the Google Play account on this phone. No TickToo account is needed.
        Restoring Pro doesn&apos;t restore countdowns; use Settings → Data & Backup for that.
      </Text>
      <Pressable onPress={() => void Linking.openURL("https://play.google.com/store/account/subscriptions")} accessibilityRole="link" style={styles.link}>
        <Text style={styles.linkText}>Google Play subscriptions</Text>
      </Pressable>
    </ScrollView>
  );
}

type Kind = "monthly" | "yearly" | "lifetime" | "other";

/** Works for RevenueCat's standard packages and for custom ones named after the product ids. */
function kindOf(pkg: PurchasesPackage): Kind {
  const hint = `${pkg.identifier} ${pkg.product.identifier}`.toLowerCase();
  if (pkg.packageType === "LIFETIME" || hint.includes("lifetime")) return "lifetime";
  if (pkg.packageType === "ANNUAL" || /annual|year/.test(hint)) return "yearly";
  if (pkg.packageType === "MONTHLY" || hint.includes("month")) return "monthly";
  return "other";
}

const KIND_TEXT: Record<Kind, { name?: string; sub: string }> = {
  monthly: { name: "Monthly", sub: "Billed monthly" },
  yearly: { name: "Yearly", sub: "Billed yearly" },
  lifetime: { name: "Lifetime", sub: "One-time purchase" },
  other: { sub: "" },
};

function PackageCard({ pkg, onPress, disabled, loading }: { pkg: PurchasesPackage; onPress: () => void; disabled: boolean; loading: boolean }) {
  const kind = KIND_TEXT[kindOf(pkg)];
  const name = kind.name ?? pkg.product.title;
  const sub = kind.sub || pkg.product.description;
  return (
    <ScalePressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={`${name}, ${pkg.product.priceString}. ${sub}`} style={[styles.package, disabled && { opacity: 0.6 }]}>
      <View style={{ flex: 1 }}>
        <Text style={styles.packageName}>{name}</Text>
        {sub ? <Text style={styles.muted}>{sub}</Text> : null}
      </View>
      {loading ? <ActivityIndicator color={colors.primary} /> : <Text style={styles.price}>{pkg.product.priceString}</Text>}
    </ScalePressable>
  );
}

function ActionRow({ icon, label, detail, onPress, disabled, loading }: { icon: keyof typeof Ionicons.glyphMap; label: string; detail: string; onPress: () => void; disabled: boolean; loading?: boolean }) {
  return (
    <ScalePressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={`${label}. ${detail}`} pressedScale={0.98} style={[styles.actionRow, disabled && { opacity: 0.6 }]}>
      <Ionicons name={icon} size={20} color={colors.primaryLight} />
      <View style={{ flex: 1 }}>
        <Text style={styles.actionLabel}>{label}</Text>
        <Text style={styles.muted}>{detail}</Text>
      </View>
      {loading ? <ActivityIndicator color={colors.primary} /> : <Ionicons name="chevron-forward" size={18} color={colors.subtle} />}
    </ScalePressable>
  );
}

function Compare({ label, free, pro }: { label: string; free: string; pro: string }) {
  return (
    <View style={styles.tableRow}>
      <Text style={styles.cell}>{label}</Text>
      <Text style={styles.cellNum}>{free}</Text>
      <Text style={[styles.cellNum, { color: colors.text, fontWeight: "800" }]}>{pro}</Text>
    </View>
  );
}

function Banner({ tone, text }: { tone: "ok" | "warn"; text: string }) {
  return (
    <View style={[styles.banner, { borderColor: tone === "ok" ? colors.success : colors.warning }]} accessibilityLiveRegion="polite">
      <Text style={styles.bannerText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingTop: 30, paddingBottom: 40, gap: 14 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { color: colors.text, fontSize: 28, fontWeight: "900" },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  banner: { borderWidth: 1, borderRadius: 14, padding: 14, backgroundColor: colors.surface },
  bannerText: { color: colors.text, fontSize: 13, lineHeight: 18 },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 18, padding: 16, gap: 10 },
  tableRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 26 },
  cell: { flex: 1, color: colors.text, fontSize: 13 },
  cellNum: { width: 76, textAlign: "center", color: colors.muted, fontSize: 13 },
  head: { color: colors.muted, fontSize: 10, fontWeight: "800", letterSpacing: 1 },
  fine: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  muted: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  section: { color: colors.muted, fontSize: 10, fontWeight: "800", letterSpacing: 1.2, marginTop: 6 },
  package: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: colors.surfaceRaised, borderColor: colors.primary, borderWidth: 1, borderRadius: 16, padding: 16, minHeight: 64 },
  packageName: { color: colors.text, fontSize: 16, fontWeight: "800" },
  price: { color: colors.primaryLight, fontSize: 16, fontWeight: "900" },
  secondaryBtn: { borderColor: colors.border, borderWidth: 1, borderRadius: 14, padding: 15, alignItems: "center", minHeight: 52, justifyContent: "center" },
  secondaryText: { color: colors.primaryLight, fontWeight: "800" },
  message: { fontSize: 13, fontWeight: "700", lineHeight: 18 },
  actions: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 18, overflow: "hidden" },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16, minHeight: 64 },
  actionLabel: { color: colors.text, fontSize: 14, fontWeight: "700" },
  link: { alignItems: "center", padding: 12, minHeight: 44, justifyContent: "center" },
  linkText: { color: colors.primaryLight, fontWeight: "700", fontSize: 12 },
});
