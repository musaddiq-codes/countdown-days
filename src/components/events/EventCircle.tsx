import { StyleSheet, Text } from "react-native";
import type { CountdownEvent } from "../../types";
import { colors } from "../../theme";
import { ScalePressable } from "../ui/ScalePressable";
import { CountdownRing } from "./CountdownRing";

/** An event shown as a circular countdown with its title underneath. */
export function EventCircle({ event, size, onPress }: {
  event: CountdownEvent;
  size: number;
  onPress?: () => void;
}) {
  return (
    <ScalePressable onPress={onPress} style={[styles.wrap, { width: size }]}>
      <CountdownRing createdAt={event.createdAt} targetDate={event.targetDate} color={event.color} size={size} />
      <Text style={styles.title} numberOfLines={2}>{event.title}</Text>
      <Text style={styles.meta} numberOfLines={1}>{event.category} · {event.priority}</Text>
    </ScalePressable>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", gap: 6 },
  title: { color: colors.text, fontSize: 14, fontWeight: "700", textAlign: "center", marginTop: 6 },
  meta: { color: colors.subtle, fontSize: 10, fontWeight: "700", letterSpacing: 0.5 },
});
