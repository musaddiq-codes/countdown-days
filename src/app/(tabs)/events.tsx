import { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useEvents } from "../../features/events/events.hooks";
import { useNow } from "../../features/countdown/countdown.hooks";
import { useSettings } from "../../features/settings/settings.store";
import { DEFAULT_FILTERS, EventFilters } from "../../components/events/EventFilters";
import { EventGrid } from "../../components/events/EventGrid";
import { EventSort, SortOption } from "../../components/events/EventSort";
import { colors } from "../../theme";

export default function EventsScreen() {
  const { data, isLoading } = useEvents();
  const now = useNow();
  const showCompleted = useSettings((s) => s.showCompleted);
  const [category, setCategory] = useState("All");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortOption>("NEAREST");

  const extraCategories = useMemo(() => {
    const known = new Set(DEFAULT_FILTERS.map((c) => c.toLowerCase()));
    const seen = new Map<string, string>();
    for (const e of data) if (!known.has(e.category.toLowerCase()) && !seen.has(e.category.toLowerCase())) seen.set(e.category.toLowerCase(), e.category);
    return [...seen.values()].sort();
  }, [data]);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = data.filter((e) =>
      (category === "All" || e.category.toLowerCase() === category.toLowerCase()) &&
      e.title.toLowerCase().includes(query) &&
      (showCompleted || Date.parse(e.targetDate) > now),
    );
    const byDate = (a: string, b: string) => Date.parse(a) - Date.parse(b);
    return list.sort((a, b) =>
      sort === "NEAREST" ? byDate(a.targetDate, b.targetDate)
      : sort === "FARTHEST" ? byDate(b.targetDate, a.targetDate)
      : sort === "NEWEST" ? byDate(b.createdAt, a.createdAt)
      : a.title.localeCompare(b.title));
  }, [data, category, search, sort, showCompleted, now]);

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>ALL YOUR MOMENTS</Text>
            <Text style={styles.title}>Events</Text>
          </View>
          <Pressable onPress={() => router.push("/events/new")} style={styles.add}>
            <Ionicons name="add" size={26} color="#fff" />
          </Pressable>
        </View>

        <View style={styles.searchBox}>
          <Ionicons name="search" size={16} color={colors.subtle} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search events..."
            placeholderTextColor={colors.subtle}
            style={styles.search}
          />
        </View>
        <EventFilters value={category} onChange={setCategory} extra={extraCategories} />
        <Text style={styles.label}>SORT BY</Text>
        <EventSort value={sort} onChange={setSort} />
        <Text style={styles.count}>{visible.length} EVENTS</Text>

        {isLoading ? <ActivityIndicator color={colors.primary} /> : <EventGrid events={visible} />}
        {!isLoading && visible.length === 0 && (
          <Text style={styles.empty}>No matching events. Try another filter or create one.</Text>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingTop: 55, paddingBottom: 30 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 22 },
  eyebrow: { color: colors.primaryLight, fontSize: 10, fontWeight: "800", letterSpacing: 1.4 },
  title: { color: colors.text, fontSize: 28, fontWeight: "900", marginTop: 5 },
  add: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" },
  searchBox: {
    flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.surface,
    borderColor: colors.border, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, marginBottom: 13,
  },
  search: { flex: 1, paddingVertical: 14, color: colors.text },
  label: { color: colors.muted, fontSize: 9, fontWeight: "800", marginTop: 15, marginBottom: 8, letterSpacing: 1 },
  count: { color: colors.muted, fontSize: 10, fontWeight: "800", marginVertical: 15 },
  empty: { color: colors.muted, textAlign: "center", padding: 25 },
});
