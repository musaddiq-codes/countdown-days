import { Alert } from "react-native";
import { router } from "expo-router";
import { PlanLimitError, ValidationError } from "../../features/events/events.service";

/** Shows a failed event write to the user. The Free-plan limit becomes an upgrade prompt. */
export function alertEventError(error: unknown, title: string) {
  if (error instanceof PlanLimitError) {
    Alert.alert("Free plan limit reached", error.message, [
      { text: "Not now", style: "cancel" },
      { text: "See Pro", onPress: () => router.push("/subscription") },
    ]);
    return;
  }
  const detail = error instanceof ValidationError ? error.message : "Your change was not saved. Please try again.";
  Alert.alert(title, detail);
}
