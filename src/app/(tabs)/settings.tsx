import { useState, type ReactNode } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import Constants from "expo-constants";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { clearCompletedEvents, useEvents } from "../../features/events/events.hooks";
import { useNow } from "../../features/countdown/countdown.hooks";
import { useSettings } from "../../features/settings/settings.store";
import { exportEvents, pickImportFile } from "../../features/backup/backup.service";
import { useBackupStore } from "../../features/backup/backup.store";
import { ImportFileError } from "../../features/backup/importValidation";
import { useSubscriptionStore } from "../../features/subscription/subscription.store";
import { PLANS, formatLimit } from "../../features/subscription/planConfig";
import { ScalePressable } from "../../components/ui/ScalePressable";
import { colors } from "../../theme";

type IconName = keyof typeof Ionicons.glyphMap;
type ExportFormat = "csv" | "xlsx" | "json";

const fail = (title: string, error: unknown) =>
  Alert.alert(title, error instanceof Error ? error.message : "Something went wrong. Please try again.");

export default function SettingsScreen() {
  const { use24Hour, setUse24Hour, showCompleted, setShowCompleted } = useSettings();
  const { data: events } = useEvents();
  const now = useNow();
  const completed = events.filter((e) => Date.parse(e.targetDate) <= now);
  const active = events.length - completed.length;

  const { status, isPro, info, offline } = useSubscriptionStore();
  const setPreview = useBackupStore((s) => s.setPreview);
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (label: string, failTitle: string, task: () => Promise<void>) => {
    if (busy) return;
    setBusy(label);
    try { await task(); } catch (error) { fail(failTitle, error); } finally { setBusy(null); }
  };

  const toggle = (set: (v: boolean) => Promise<void>) => (v: boolean) =>
    void set(v).catch((e) => fail("Could not save setting", e));

  const confirmClearCompleted = () => Alert.alert(
    "Clear completed events?",
    `${completed.length} finished ${completed.length === 1 ? "event" : "events"} will be deleted from this device. This cannot be undone. Export a backup first if you might want them back.`,
    [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete", style: "destructive",
        onPress: () => void run("clear", "Could not delete", async () => { await clearCompletedEvents(); }),
      },
    ],
  );

  const doExport = (format: ExportFormat) => run(`export-${format}`, "Export failed", async () => {
    const count = await exportEvents(format);
    Alert.alert(
      "Export ready",
      `${count} ${count === 1 ? "countdown" : "countdowns"} exported. This file is not encrypted: anyone who has it can read your countdowns, so store it somewhere you trust.`,
    );
  });

  const doImport = () => run("import", "Import failed", async () => {
    try {
      const preview = await pickImportFile();
      if (!preview) return; // cancelled
      setPreview(preview);
      router.push("/backup/import");
    } catch (error) {
      if (error instanceof ImportFileError) fail("Can't import this file", error);
      else throw error;
    }
  });

  const subscription = (() => {
    if (status === "unavailable") return { label: "Subscription unavailable", detail: "Billing isn't set up in this build." };
    if (status !== "ready") return { label: "Checking subscription…", detail: "Your countdowns are not affected." };
    if (isPro && info) {
      const detail = info.billingIssue ? "Payment issue: update your payment method in Google Play."
        : info.isLifetime ? "Lifetime access"
        : info.expirationDate ? `${info.willRenew ? "Renews" : "Ends"} ${new Date(info.expirationDate).toLocaleDateString()}`
        : "Active";
      return { label: "TickToo Pro", detail };
    }
    return {
      label: "Free plan",
      detail: `${active} of ${formatLimit(PLANS.free.maxActiveEvents)} active countdowns${offline ? " · offline" : ""}`,
    };
  })();

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <Text style={styles.title}>Settings</Text>

      <Section title="SUBSCRIPTION" delay={0}>
        <Row
          icon={isPro ? "star" : "star-outline"} label={subscription.label} detail={subscription.detail}
          onPress={() => router.push("/subscription")} right={<Chevron />}
          accessibilityLabel={`${subscription.label}. ${subscription.detail}. Open subscription`}
        />
      </Section>

      <Section title="PREFERENCES" delay={80}>
        <Row
          icon="time-outline" label="24-hour time" detail={use24Hour ? "18:30" : "6:30 PM"}
          right={<Toggle label="24-hour time" value={use24Hour} onChange={toggle(setUse24Hour)} />}
        />
        <Row
          icon="eye-outline" label="Show completed events" detail="In the Events list"
          right={<Toggle label="Show completed events" value={showCompleted} onChange={toggle(setShowCompleted)} />}
        />
      </Section>

      <Section title="DATA & BACKUP" delay={160}>
        <View style={styles.note}>
          <Ionicons name="information-circle-outline" size={16} color={colors.warning} />
          <Text style={styles.noteText}>
            Your countdowns are stored only on this phone. They are lost if you uninstall the app, clear its data or lose the
            device. Export a backup and keep it somewhere you control. Restoring a Pro purchase does not restore countdowns.
          </Text>
        </View>
        <Row icon="document-text-outline" label="Export to CSV" detail="Opens in Excel, Sheets and more" onPress={() => void doExport("csv")} right={busyOr(busy === "export-csv")} disabled={!!busy} />
        <Row icon="grid-outline" label="Export to Excel (.xlsx)" detail="One sheet, text cells" onPress={() => void doExport("xlsx")} right={busyOr(busy === "export-xlsx")} disabled={!!busy} />
        <Row icon="archive-outline" label="Export JSON backup" detail="Best for restoring on another phone" onPress={() => void doExport("json")} right={busyOr(busy === "export-json")} disabled={!!busy} />
        <Row icon="download-outline" label="Import from file" detail="CSV, Excel or JSON. You'll preview before anything is saved." onPress={() => void doImport()} right={busyOr(busy === "import")} disabled={!!busy} />
        <Row
          icon="trash-outline" label="Clear completed events"
          detail={completed.length === 0 ? "Nothing to clear" : `${completed.length} finished`}
          onPress={completed.length > 0 ? confirmClearCompleted : undefined}
          disabled={completed.length === 0 || !!busy}
        />
      </Section>

      <Section title="ABOUT" delay={240}>
        <Row icon="information-circle-outline" label="TickToo" detail={`Version ${Constants.expoConfig?.version ?? "1.0.0"} · works offline, no account needed`} />
      </Section>
    </ScrollView>
  );
}

const busyOr = (busy: boolean) => (busy ? <ActivityIndicator color={colors.primary} /> : <Chevron />);

function Section({ title, delay, children }: { title: string; delay: number; children: ReactNode }) {
  return (
    <Animated.View entering={FadeInDown.delay(delay).springify().damping(16)} style={styles.section}>
      <Text style={styles.sectionTitle} accessibilityRole="header">{title}</Text>
      <View style={styles.card}>{children}</View>
    </Animated.View>
  );
}

function Row({ icon, label, detail, right, onPress, disabled, accessibilityLabel }: {
  icon: IconName; label: string; detail?: string; right?: ReactNode; onPress?: () => void; disabled?: boolean; accessibilityLabel?: string;
}) {
  const content = (
    <View style={[styles.row, disabled && { opacity: 0.45 }]}>
      <View style={styles.iconBox}><Ionicons name={icon} size={18} color={colors.primaryLight} /></View>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowLabel}>{label}</Text>
        {detail ? <Text style={styles.rowDetail}>{detail}</Text> : null}
      </View>
      {right}
    </View>
  );
  return onPress && !disabled ? (
    <ScalePressable onPress={onPress} pressedScale={0.98} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? `${label}. ${detail ?? ""}`}>
      {content}
    </ScalePressable>
  ) : content;
}

const Toggle = ({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) => (
  <Switch accessibilityLabel={label} value={value} onValueChange={onChange} trackColor={{ false: colors.border, true: colors.primary }} thumbColor="#fff" />
);
const Chevron = () => <Ionicons name="chevron-forward" size={18} color={colors.subtle} />;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingTop: 60, paddingBottom: 40 },
  title: { color: colors.text, fontSize: 28, fontWeight: "900", marginBottom: 6 },
  section: { marginTop: 22 },
  sectionTitle: { color: colors.muted, fontSize: 10, fontWeight: "800", letterSpacing: 1.2, marginBottom: 8, marginLeft: 4 },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 18, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13, paddingHorizontal: 14, minHeight: 56 },
  iconBox: { width: 34, height: 34, borderRadius: 10, backgroundColor: colors.surfaceRaised, alignItems: "center", justifyContent: "center" },
  rowLabel: { color: colors.text, fontSize: 14, fontWeight: "700" },
  rowDetail: { color: colors.muted, fontSize: 11, marginTop: 2 },
  note: { flexDirection: "row", gap: 10, padding: 14, borderBottomWidth: 1, borderBottomColor: colors.border },
  noteText: { flex: 1, color: colors.muted, fontSize: 11, lineHeight: 16 },
});
