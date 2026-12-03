import { router } from "expo-router";
import { ScrollView, StyleSheet, Text } from "react-native";
import { EventForm } from "../../components/events/EventForm";
import { alertEventError } from "../../components/events/eventErrors";
import { useCreateEvent } from "../../features/events/events.hooks";
import { colors } from "../../theme";

export default function NewEventScreen() {
  const mutation = useCreateEvent();
  return <ScrollView style={s.screen} contentContainerStyle={s.content}>
    <Text onPress={() => router.back()} style={s.back}>← Back</Text>
    <Text style={s.title}>Create event</Text>
    <Text style={s.subtitle}>Set a date worth counting down to.</Text>
    <EventForm submitting={mutation.isPending} onSubmit={input => mutation.mutate(input, {
      onSuccess: () => router.replace("/(tabs)/events"),
      onError: (e) => alertEventError(e, "Could not save"),
    })} />
  </ScrollView>;
}
const s = StyleSheet.create({ screen: { flex: 1, backgroundColor: colors.background }, content: { padding: 20, paddingTop: 55, paddingBottom: 40 }, back: { color: colors.primaryLight, marginBottom: 20 }, title: { color: colors.text, fontSize: 28, fontWeight: "900" }, subtitle: { color: colors.muted, marginTop: 6, marginBottom: 20, fontSize: 12 } });
