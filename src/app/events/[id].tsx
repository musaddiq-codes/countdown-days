import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, ZoomIn } from "react-native-reanimated";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useDeleteEvent, useEvent } from "../../features/events/events.hooks";
import { formatDateTime } from "../../features/countdown/countdown.utils";
import { useSettings } from "../../features/settings/settings.store";
import { CountdownRing } from "../../components/events/CountdownRing";
import { alertEventError } from "../../components/events/eventErrors";
import { ScalePressable } from "../../components/ui/ScalePressable";
import { colors } from "../../theme";

export default function EventDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const remove = useDeleteEvent();
  const use24Hour = useSettings((s) => s.use24Hour);

  const confirmDelete = () => Alert.alert("Delete event?", "This action cannot be undone.", [
    { text: "Cancel", style: "cancel" },
    { text: "Delete", style: "destructive", onPress: () => remove.mutate(id, { onSuccess: () => router.replace("/(tabs)/events"), onError: (e) => alertEventError(e, "Delete failed") }) },
  ]);

  if (!event) {
    return (
      <View style={styles.screen}>
        <Text style={styles.back} onPress={() => router.back()}>← Back</Text>
        <Text style={styles.title}>Event not found</Text>
      </View>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.back} onPress={() => router.back()}>← Back to events</Text>

      <Animated.View entering={ZoomIn.springify().damping(15)} style={styles.card}>
        <CountdownRing createdAt={event.createdAt} targetDate={event.targetDate} color={event.color} size={250} />
        <Text style={styles.title}>{event.title}</Text>
        <Text style={styles.category}>{event.category} · {event.priority} priority</Text>
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(200).springify().damping(16)} style={styles.info}>
        <Text style={styles.description}>{event.description || "No description added."}</Text>
        <View style={styles.dateRow}>
          <Ionicons name="calendar-outline" size={14} color={colors.muted} />
          <Text style={styles.date}>{formatDateTime(event.targetDate, use24Hour)}</Text>
        </View>
      </Animated.View>

      <ScalePressable onPress={() => router.push({ pathname: "/events/edit/[id]", params: { id } })} style={styles.button}>
        <Ionicons name="create-outline" size={18} color="#fff" />
        <Text style={styles.buttonText}>Edit event</Text>
      </ScalePressable>
      <Pressable onPress={confirmDelete} style={styles.delete}>
        <Text style={styles.deleteText}>Delete event</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingTop: 55 },
  back: { color: colors.primaryLight, marginBottom: 20 },
  card: {
    backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1,
    borderRadius: 28, paddingVertical: 28, paddingHorizontal: 20, alignItems: "center", gap: 10,
  },
  title: { color: colors.text, fontSize: 25, fontWeight: "900", textAlign: "center", marginTop: 12 },
  category: { color: colors.muted, fontSize: 11 },
  info: { marginTop: 18, gap: 12, paddingHorizontal: 4 },
  description: { color: colors.text, lineHeight: 22 },
  dateRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  date: { color: colors.muted, fontSize: 12 },
  button: {
    backgroundColor: colors.primary, padding: 16, borderRadius: 14, marginTop: 22,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
  },
  buttonText: { color: "#fff", fontWeight: "800" },
  delete: { padding: 15, alignItems: "center" },
  deleteText: { color: colors.danger, fontWeight: "700" },
});
