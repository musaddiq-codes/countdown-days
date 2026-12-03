import { Pressable, Text, View, StyleSheet } from "react-native";
import type { CountdownEvent } from "../../types";
import { colors } from "../../theme";
import { CountdownDisplay } from "./CountdownDisplay";

export function EventCard({ event, onPress, onDelete }: {
  event: CountdownEvent; onPress?: () => void; onDelete?: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={styles.card}>
      <View style={styles.top}>
        <View style={styles.titleRow}>
          <View style={[styles.dot, { backgroundColor: event.color }]} />
          <Text style={styles.title} numberOfLines={1}>{event.title}</Text>
        </View>
        <Text style={styles.category}>{event.category.toUpperCase()}</Text>
      </View>
      <CountdownDisplay targetDate={event.targetDate} compact />
      <View style={styles.bottom}>
        <Text style={styles.priority}>{event.priority} PRIORITY</Text>
        {onDelete ? <Text onPress={onDelete} style={styles.delete}>Delete</Text> : null}
      </View>
    </Pressable>
  );
}
const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 18, padding: 15, marginBottom: 12, gap: 13 },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  titleRow: { flexDirection: "row", alignItems: "center", flex: 1, gap: 9 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  title: { color: colors.text, fontWeight: "700", fontSize: 14, flexShrink: 1 },
  category: { color: colors.muted, fontSize: 9, fontWeight: "700" },
  bottom: { flexDirection: "row", justifyContent: "space-between" },
  priority: { color: colors.subtle, fontSize: 9, fontWeight: "700" },
  delete: { color: colors.danger, fontSize: 11, fontWeight: "700" },
});
