import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { router } from "expo-router";
import type { CountdownEvent } from "../../types";
import { EventCircle } from "./EventCircle";

const SCREEN_PADDING = 20;
const GAP = 16;

/** Two circles per row. Each one fades and slides in, one after the other. */
export function EventGrid({ events }: { events: CountdownEvent[] }) {
  const { width } = useWindowDimensions();
  const size = Math.floor((width - SCREEN_PADDING * 2 - GAP) / 2) - 8;

  return (
    <View style={styles.grid}>
      {events.map((event, index) => (
        <Animated.View key={event.id} entering={FadeInDown.delay(Math.min(index, 8) * 70).springify().damping(16)}>
          <EventCircle
            event={event}
            size={size}
            onPress={() => router.push({ pathname: "/events/[id]", params: { id: event.id } })}
          />
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-around", rowGap: 26 },
});
