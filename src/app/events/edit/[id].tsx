import { ScrollView, Text, StyleSheet } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { EventForm } from "../../../components/events/EventForm";
import { alertEventError } from "../../../components/events/eventErrors";
import { useEvent, useUpdateEvent } from "../../../features/events/events.hooks";
import { colors } from "../../../theme";

export default function EditEventScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const mutation = useUpdateEvent();
  if (!event) return <Text style={{ color: "#fff", padding: 20 }}>Event not found.</Text>;
  return <ScrollView style={s.screen} contentContainerStyle={s.content}>
    <Text onPress={() => router.back()} style={s.back}>← Back</Text>
    <Text style={s.title}>Edit event</Text>
    <EventForm
      key={event.id}
      submitLabel="Save changes"
      submitting={mutation.isPending}
      initialValues={{
        title: event.title, description: event.description ?? "", targetDate: event.targetDate,
        category: event.category, priority: event.priority, color: event.color,
      }}
      onSubmit={input => mutation.mutate({ id, input }, {
        onSuccess: () => router.replace(`/events/${id}`),
        onError: (e) => alertEventError(e, "Update failed"),
      })}
    />
  </ScrollView>;
}
const s = StyleSheet.create({ screen: { flex: 1, backgroundColor: colors.background }, content: { padding: 20, paddingTop: 55, paddingBottom: 40 }, back: { color: colors.primaryLight, marginBottom: 20 }, title: { color: colors.text, fontSize: 28, fontWeight: "900", marginBottom: 20 } });
