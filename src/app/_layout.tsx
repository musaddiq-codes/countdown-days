import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useAppBootstrap } from "../features/app/bootstrap";
import { colors } from "../theme";

export default function RootLayout() {
  const { state, retry } = useAppBootstrap();

  if (state.phase !== "ready") {
    return (
      <View style={styles.center} accessibilityLiveRegion="polite">
        <StatusBar style="light" />
        {state.phase === "loading" ? (
          <>
            <ActivityIndicator color={colors.primary} size="large" />
            <Text style={styles.muted}>Opening your countdowns…</Text>
          </>
        ) : (
          <>
            <Text style={styles.title}>Could not open your data</Text>
            <Text style={styles.muted}>{state.message}</Text>
            <Pressable onPress={retry} accessibilityRole="button" accessibilityLabel="Try again" style={styles.button}>
              <Text style={styles.buttonText}>Try again</Text>
            </Pressable>
          </>
        )}
      </View>
    );
  }

  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="subscription" options={{ presentation: "modal" }} />
      </Stack>
    </>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, backgroundColor: colors.background, alignItems: "center", justifyContent: "center", padding: 28, gap: 14 },
  title: { color: colors.text, fontSize: 20, fontWeight: "800" },
  muted: { color: colors.muted, textAlign: "center", fontSize: 13 },
  button: { backgroundColor: colors.primary, paddingVertical: 14, paddingHorizontal: 28, borderRadius: 14, minHeight: 48, justifyContent: "center" },
  buttonText: { color: "#fff", fontWeight: "800" },
});
