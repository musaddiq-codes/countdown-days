import { ScrollView, Pressable, Text, StyleSheet } from "react-native";
import { colors } from "../../theme";

export const DEFAULT_FILTERS = ["Personal", "Work", "Education", "Other"];

/** `extra` adds categories that only exist in imported data, so those events can be filtered too. */
export function EventFilters({ value, onChange, extra = [] }: { value: string; onChange: (value: string) => void; extra?: string[] }) {
  const options = ["All", ...DEFAULT_FILTERS, ...extra];
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {options.map((item) => (
        <Pressable key={item} onPress={() => onChange(item)} accessibilityRole="button" accessibilityState={{ selected: value === item }}
          style={[styles.chip, value === item && styles.active]}>
          <Text style={[styles.text, value === item && styles.activeText]}>{item}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  row: { gap: 8, paddingVertical: 4 },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 20, paddingHorizontal: 15, paddingVertical: 9, backgroundColor: colors.surface, minHeight: 40, justifyContent: "center" },
  active: { backgroundColor: colors.primary, borderColor: colors.primary },
  text: { color: colors.muted, fontSize: 12, fontWeight: "600" },
  activeText: { color: "#fff" },
});
