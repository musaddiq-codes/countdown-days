import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { commitImport, type DuplicatePolicy, type ImportSummary } from "../../features/backup/import.service";
import { useBackupStore } from "../../features/backup/backup.store";
import { useEventStore } from "../../features/events/events.store";
import { ScalePressable } from "../../components/ui/ScalePressable";
import { colors } from "../../theme";

const FORMAT_LABEL = { csv: "CSV", xlsx: "Excel (.xlsx)", json: "JSON backup" } as const;
const MAX_LISTED = 20;

export default function ImportPreviewScreen() {
  const preview = useBackupStore((s) => s.preview);
  const setPreview = useBackupStore((s) => s.setPreview);
  const [policy, setPolicy] = useState<DuplicatePolicy>("skip");
  const [saving, setSaving] = useState(false);
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  const close = () => { setPreview(null); router.back(); };

  if (!preview) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>Nothing to import</Text>
        <Text style={styles.muted}>Choose a file from Settings → Data & Backup.</Text>
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.secondary}><Text style={styles.secondaryText}>Back</Text></Pressable>
      </View>
    );
  }

  const { counts } = preview;
  const toWrite = counts.new + (policy === "update" ? counts.duplicateId : 0);

  const confirm = async () => {
    setSaving(true);
    try {
      const result = await commitImport(preview, policy);
      await useEventStore.getState().reload();
      setSummary(result);
    } catch (error) {
      // The transaction was rolled back: nothing was imported.
      Alert.alert("Import failed", `Nothing was changed. ${error instanceof Error ? error.message : ""}`.trim());
    } finally {
      setSaving(false);
    }
  };

  if (summary) {
    return (
      <View style={styles.center}>
        <Text style={styles.title} accessibilityRole="header">Import complete</Text>
        <View style={styles.card}>
          <SummaryLine label="Added" value={summary.added} />
          <SummaryLine label="Updated" value={summary.updated} />
          <SummaryLine label="Skipped (duplicates)" value={summary.skipped} />
          <SummaryLine label="Invalid (not imported)" value={summary.invalid} />
        </View>
        <ScalePressable onPress={close} style={styles.primary} accessibilityRole="button" accessibilityLabel="Done"><Text style={styles.primaryText}>Done</Text></ScalePressable>
      </View>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.title} accessibilityRole="header">Review import</Text>
      <Text style={styles.muted}>Nothing is saved until you confirm.</Text>

      <View style={styles.card}>
        <SummaryLine label="File" value={preview.fileName} />
        <SummaryLine label="Format" value={FORMAT_LABEL[preview.format]} />
        <SummaryLine label="Rows found" value={preview.totalRows} />
        <SummaryLine label="New countdowns" value={counts.new} />
        <SummaryLine label="Already exist (same ID)" value={counts.duplicateId} />
        <SummaryLine label="Already exist (same title & date)" value={counts.duplicateContent} />
        <SummaryLine label="Invalid rows" value={counts.invalid} danger={counts.invalid > 0} />
      </View>

      {preview.warnings.map((w) => <Text key={w} style={styles.warning}>⚠ {w}</Text>)}

      {counts.duplicateId > 0 && (
        <View style={styles.card}>
          <Text style={styles.label}>WHEN THE SAME ID ALREADY EXISTS</Text>
          {([["skip", "Skip: keep what's on this phone"], ["update", "Update: replace it with the file's version"]] as const).map(([value, text]) => (
            <Pressable key={value} onPress={() => setPolicy(value)} accessibilityRole="radio" accessibilityState={{ selected: policy === value }} style={[styles.choice, policy === value && styles.selected]}>
              <Text style={styles.choiceText}>{text}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {counts.duplicateContent > 0 && (
        <Text style={styles.muted}>Rows without an ID that match an existing countdown&apos;s title and date are always skipped, never overwritten.</Text>
      )}

      {preview.invalid.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.label}>INVALID ROWS (NOT IMPORTED)</Text>
          {preview.invalid.slice(0, MAX_LISTED).map((r) => (
            <Text key={r.rowNumber} style={styles.invalid}>Row {r.rowNumber}: {r.error}</Text>
          ))}
          {preview.invalid.length > MAX_LISTED && <Text style={styles.muted}>…and {preview.invalid.length - MAX_LISTED} more.</Text>}
        </View>
      )}

      <ScalePressable
        onPress={toWrite > 0 && !saving ? confirm : undefined}
        disabled={toWrite === 0 || saving}
        accessibilityRole="button"
        accessibilityLabel={`Import ${toWrite} countdowns`}
        style={[styles.primary, (toWrite === 0 || saving) && { opacity: 0.5 }]}
      >
        {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>{toWrite === 0 ? "Nothing to import" : `Import ${toWrite} ${toWrite === 1 ? "countdown" : "countdowns"}`}</Text>}
      </ScalePressable>
      <Pressable onPress={close} disabled={saving} accessibilityRole="button" accessibilityLabel="Cancel import" style={styles.secondary}>
        <Text style={styles.secondaryText}>Cancel</Text>
      </Pressable>
    </ScrollView>
  );
}

function SummaryLine({ label, value, danger }: { label: string; value: string | number; danger?: boolean }) {
  return (
    <View style={styles.line}>
      <Text style={styles.lineLabel}>{label}</Text>
      <Text style={[styles.lineValue, danger && { color: colors.danger }]} numberOfLines={1}>{String(value)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingTop: 55, paddingBottom: 40, gap: 14 },
  center: { flex: 1, backgroundColor: colors.background, alignItems: "center", justifyContent: "center", padding: 24, gap: 14 },
  title: { color: colors.text, fontSize: 26, fontWeight: "900" },
  muted: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  warning: { color: colors.warning, fontSize: 12 },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 16, padding: 14, gap: 8, alignSelf: "stretch" },
  label: { color: colors.muted, fontSize: 10, fontWeight: "800", letterSpacing: 1 },
  line: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  lineLabel: { color: colors.muted, fontSize: 13, flexShrink: 1 },
  lineValue: { color: colors.text, fontSize: 13, fontWeight: "700", maxWidth: "55%" },
  choice: { padding: 13, borderWidth: 1, borderColor: colors.border, borderRadius: 10, minHeight: 48, justifyContent: "center" },
  selected: { borderColor: colors.primary, backgroundColor: colors.surfaceRaised },
  choiceText: { color: colors.text, fontSize: 12, fontWeight: "700" },
  invalid: { color: colors.danger, fontSize: 12 },
  primary: { backgroundColor: colors.primary, borderRadius: 14, padding: 16, alignItems: "center", minHeight: 52, justifyContent: "center", alignSelf: "stretch" },
  primaryText: { color: "#fff", fontWeight: "800" },
  secondary: { padding: 14, alignItems: "center", minHeight: 48, justifyContent: "center" },
  secondaryText: { color: colors.primaryLight, fontWeight: "700" },
});
