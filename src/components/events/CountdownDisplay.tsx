import { Text, View, StyleSheet } from "react-native";
import { useCountdown } from "../../features/countdown/countdown.hooks";
import { colors } from "../../theme";

export function CountdownDisplay({ targetDate, compact = false }: { targetDate: string; compact?: boolean }) {
  const time = useCountdown(targetDate);
  if (time.completed) return <Text style={styles.done}>Event completed</Text>;
  const units = [
    [String(time.days), "DAYS"],
    [String(time.hours).padStart(2, "0"), "HRS"],
    [String(time.minutes).padStart(2, "0"), "MIN"],
    [String(time.seconds).padStart(2, "0"), "SEC"],
  ];
  return (
    <View style={styles.row}>
      {units.map(([value, label]) => (
        <View key={label} style={[styles.unit, compact && styles.compact]}>
          <Text style={[styles.value, compact && styles.small]}>{value}</Text>
          <Text style={styles.label}>{label}</Text>
        </View>
      ))}
    </View>
  );
}
const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 7 },
  unit: { flex: 1, alignItems: "center", backgroundColor: "#222D49", borderRadius: 12, paddingVertical: 12 },
  compact: { paddingVertical: 8 },
  value: { color: colors.text, fontSize: 21, fontWeight: "800" },
  small: { fontSize: 16 },
  label: { color: colors.muted, fontSize: 8, marginTop: 4, fontWeight: "700" },
  done: { color: colors.success, fontWeight: "700" },
});
