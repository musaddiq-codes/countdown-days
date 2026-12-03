import { useMemo } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInDown, ZoomIn } from "react-native-reanimated";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useEvents } from "../../features/events/events.hooks";
import { useNow } from "../../features/countdown/countdown.hooks";
import { formatDateTime } from "../../features/countdown/countdown.utils";
import { useSettings } from "../../features/settings/settings.store";
import { CountdownRing } from "../../components/events/CountdownRing";
import { EventGrid } from "../../components/events/EventGrid";
import { ScalePressable } from "../../components/ui/ScalePressable";
import { colors } from "../../theme";

export default function DashboardScreen() {
  const { data, isLoading } = useEvents();
  const now = useNow();
  const use24Hour = useSettings((s) => s.use24Hour);

  const upcoming = useMemo(
    () => data.filter((e) => Date.parse(e.targetDate) > now).sort((a, b) => Date.parse(a.targetDate) - Date.parse(b.targetDate)),
    [data, now],
  );
  const completed = data.length - upcoming.length;
  const featured = upcoming[0];
  const comingUp = upcoming.slice(1, 5);

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Animated.View entering={FadeInDown.springify().damping(16)} style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>YOUR TIME, YOUR MOMENTS</Text>
            <Text style={styles.title}>Dashboard</Text>
            <Text style={styles.sub}>Make every second count.</Text>
          </View>
          <Pressable onPress={() => router.push("/(tabs)/settings")} style={styles.avatar} accessibilityRole="button" accessibilityLabel="Open settings">
            <Ionicons name="settings-outline" size={20} color={colors.primaryLight} />
          </Pressable>
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(80).springify().damping(16)} style={styles.stats}>
          <Stat value={data.length} label="TOTAL" icon="layers-outline" />
          <Stat value={upcoming.length} label="UPCOMING" icon="hourglass-outline" />
          <Stat value={completed} label="COMPLETED" icon="checkmark-done-outline" />
        </Animated.View>

        <View style={styles.sectionHead}>
          <Text style={styles.section}>Next milestone</Text>
          <Text style={styles.badge}>✦ FEATURED</Text>
        </View>

        {isLoading ? (
          <ActivityIndicator color={colors.primary} style={{ marginVertical: 40 }} />
        ) : featured ? (
          <Animated.View entering={ZoomIn.delay(150).springify().damping(14)}>
            <ScalePressable
              pressedScale={0.97}
              style={styles.featured}
              onPress={() => router.push({ pathname: "/events/[id]", params: { id: featured.id } })}
            >
              <CountdownRing createdAt={featured.createdAt} targetDate={featured.targetDate} color={featured.color} size={230} />
              <Text style={styles.featuredTitle}>{featured.title}</Text>
              {featured.description ? <Text style={styles.featuredDesc} numberOfLines={2}>{featured.description}</Text> : null}
              <Text style={styles.featuredMeta}>{featured.category}  ·  {formatDateTime(featured.targetDate, use24Hour)}</Text>
            </ScalePressable>
          </Animated.View>
        ) : (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>Your next big moment starts here</Text>
            <Text style={styles.muted}>Create an event to see its live countdown.</Text>
          </View>
        )}

        {comingUp.length > 0 && (
          <>
            <View style={styles.sectionHead}>
              <Text style={styles.section}>Coming up</Text>
              <Pressable onPress={() => router.push("/(tabs)/events")}><Text style={styles.link}>View all →</Text></Pressable>
            </View>
            <EventGrid events={comingUp} />
          </>
        )}

        <ScalePressable onPress={() => router.push("/events/new")} style={styles.add}>
          <Ionicons name="add" size={20} color="#fff" />
          <Text style={styles.addText}>Create new event</Text>
        </ScalePressable>
      </ScrollView>
    </View>
  );
}

function Stat({ value, label, icon }: { value: number; label: string; icon: keyof typeof Ionicons.glyphMap }) {
  return (
    <View style={styles.stat}>
      <Ionicons name={icon} size={16} color={colors.primaryLight} />
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingTop: 58, paddingBottom: 35 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 25 },
  eyebrow: { color: colors.primaryLight, fontSize: 10, fontWeight: "800", letterSpacing: 1.6 },
  title: { color: colors.text, fontSize: 29, fontWeight: "900", marginTop: 6 },
  sub: { color: colors.muted, fontSize: 12, marginTop: 5 },
  avatar: {
    width: 45, height: 45, borderRadius: 22.5, backgroundColor: colors.surfaceRaised,
    alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border,
  },
  stats: { flexDirection: "row", gap: 10, marginBottom: 27 },
  stat: { flex: 1, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 15, padding: 14, gap: 4 },
  statValue: { color: colors.text, fontSize: 23, fontWeight: "900" },
  statLabel: { color: colors.muted, fontSize: 9, fontWeight: "800" },
  sectionHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14, marginTop: 5 },
  section: { color: colors.text, fontSize: 17, fontWeight: "800" },
  badge: { color: colors.primaryLight, fontSize: 9, fontWeight: "800", letterSpacing: 1 },
  featured: {
    backgroundColor: "#27204A", borderColor: "#57408A", borderWidth: 1, borderRadius: 28,
    paddingVertical: 24, paddingHorizontal: 18, marginBottom: 28, alignItems: "center", gap: 8,
  },
  featuredTitle: { color: "#fff", fontSize: 22, fontWeight: "900", marginTop: 12, textAlign: "center" },
  featuredDesc: { color: "#C4B5FD", fontSize: 12, textAlign: "center" },
  featuredMeta: { color: "#C4B5FD", fontSize: 11 },
  empty: { padding: 20, borderRadius: 18, backgroundColor: colors.surface, marginBottom: 25, gap: 7 },
  emptyTitle: { color: colors.text, fontWeight: "800", fontSize: 16 },
  muted: { color: colors.muted, fontSize: 12 },
  link: { color: colors.primaryLight, fontSize: 12, fontWeight: "700" },
  add: {
    backgroundColor: colors.primary, padding: 16, borderRadius: 16, marginTop: 28,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
  },
  addText: { color: "#fff", fontWeight: "800" },
});
