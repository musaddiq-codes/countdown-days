import { Pressable, Text, StyleSheet, View } from "react-native";
import { colors } from "../../theme";

export type SortOption = "NEAREST" | "FARTHEST" | "NEWEST" | "TITLE";
export function EventSort({ value, onChange }: { value: SortOption; onChange: (value: SortOption) => void }) {
  const options: { label: string; value: SortOption }[] = [
    { label: "Nearest", value: "NEAREST" }, { label: "Farthest", value: "FARTHEST" },
    { label: "Newest", value: "NEWEST" }, { label: "A–Z", value: "TITLE" },
  ];
  return <View style={styles.row}>{options.map(o => (
    <Pressable key={o.value} onPress={() => onChange(o.value)} style={[styles.item, value === o.value && styles.active]}>
      <Text style={[styles.text, value === o.value && styles.activeText]}>{o.label}</Text>
    </Pressable>
  ))}</View>;
}
const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  item: { borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 11, paddingVertical: 8 },
  active: { backgroundColor: colors.surfaceRaised, borderColor: colors.primary },
  text: { color: colors.muted, fontSize: 11 }, activeText: { color: colors.primaryLight, fontWeight: "700" },
});
