import { useState } from "react";
import { View, Text, TextInput, Pressable, StyleSheet, Alert } from "react-native";
import type { CreateEventInput, EventPriority } from "../../types";
import { useNow } from "../../features/countdown/countdown.hooks";
import { addDuration, formatDateTime, type Duration } from "../../features/countdown/countdown.utils";
import { useSettings } from "../../features/settings/settings.store";
import { colors } from "../../theme";

// Quick-pick categories. Imported files may carry other values (up to 40 characters); those are kept.
export const EVENT_CATEGORIES = ["Personal", "Work", "Education", "Other"] as const;

const pad = (n: number) => String(n).padStart(2, "0");

type Mode = "date" | "duration";
const UNITS = [
  { key: "months", label: "MONTHS" },
  { key: "weeks", label: "WEEKS" },
  { key: "days", label: "DAYS" },
  { key: "hours", label: "HOURS" },
  { key: "minutes", label: "MINUTES" },
] as const;
type DurationText = Record<(typeof UNITS)[number]["key"], string>;

const EMPTY_DURATION: DurationText = { months: "", weeks: "", days: "", hours: "", minutes: "" };
const PRESETS: { label: string; values: Partial<DurationText> }[] = [
  { label: "1 week", values: { weeks: "1" } },
  { label: "1 month", values: { months: "1" } },
  { label: "100 days", values: { days: "100" } },
  { label: "1 year", values: { months: "12" } },
];
const toDuration = (t: DurationText): Duration => ({
  months: Number(t.months) || 0, weeks: Number(t.weeks) || 0, days: Number(t.days) || 0,
  hours: Number(t.hours) || 0, minutes: Number(t.minutes) || 0,
});

export function EventForm({ onSubmit, submitting = false, initialValues, submitLabel = "Create event" }: {
  onSubmit: (input: CreateEventInput) => void;
  submitting?: boolean;
  /** Pass the existing event when editing, so the form starts filled in. */
  initialValues?: CreateEventInput;
  submitLabel?: string;
}) {
  const editing = !!initialValues;
  const initialDate = initialValues ? new Date(initialValues.targetDate) : null;
  const initialCategory = EVENT_CATEGORIES.find(c => c.toLowerCase() === initialValues?.category?.toLowerCase()) ?? (initialValues ? "Other" : "Personal");

  const now = useNow();
  const use24Hour = useSettings(s => s.use24Hour);

  const [title, setTitle] = useState(initialValues?.title ?? "");
  const [description, setDescription] = useState(initialValues?.description ?? "");
  const [mode, setMode] = useState<Mode>("date");
  const [date, setDate] = useState(initialDate ? `${initialDate.getFullYear()}-${pad(initialDate.getMonth() + 1)}-${pad(initialDate.getDate())}` : "");
  const [time, setTime] = useState(initialDate ? `${pad(initialDate.getHours())}:${pad(initialDate.getMinutes())}` : "12:00");
  const [durationText, setDurationText] = useState<DurationText>(EMPTY_DURATION);
  const [category, setCategory] = useState<string>(initialCategory);
  const [priority, setPriority] = useState<EventPriority>(initialValues?.priority ?? "MEDIUM");
  const [color, setColor] = useState(initialValues?.color ?? "#8B5CF6");

  const duration = toDuration(durationText);
  const hasDuration = Object.values(duration).some(v => v > 0);
  const preview = hasDuration ? addDuration(new Date(now), duration) : null;
  const previewDays = preview ? (preview.getTime() - now) / 86_400_000 : 0;

  const setUnit = (key: keyof DurationText, value: string) =>
    setDurationText(prev => ({ ...prev, [key]: value.replace(/\D/g, "") }));

  const submit = () => {
    if (!title.trim()) {
      Alert.alert("Missing information", "Enter an event title.");
      return;
    }

    let targetDate: string;
    if (mode === "duration") {
      if (!hasDuration) {
        Alert.alert("Enter a duration", "Fill in at least one of months, weeks, days, hours or minutes.");
        return;
      }
      // Counted from the moment you press the button, so "5 hours" really is 5 hours from now.
      targetDate = addDuration(new Date(), duration).toISOString();
    } else {
      if (!date.trim()) {
        Alert.alert("Missing information", "Enter the target date (YYYY-MM-DD).");
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date.trim()) || !/^\d{2}:\d{2}$/.test(time.trim())) {
        Alert.alert("Invalid date", "Use YYYY-MM-DD and a 24-hour time like 18:30.");
        return;
      }
      const target = new Date(`${date.trim()}T${time.trim()}:00`);
      if (!Number.isFinite(target.getTime())) {
        Alert.alert("Invalid date", "Use YYYY-MM-DD and a valid 24-hour time.");
        return;
      }
      // A future date is required for new events, or when the date/time was changed while editing.
      const changed = !initialDate || Math.abs(target.getTime() - initialDate.getTime()) >= 60_000;
      if (changed && target.getTime() <= Date.now()) {
        Alert.alert("Choose a future time", "The target date must be in the future.");
        return;
      }
      // When editing and the date/time was not touched, keep the exact original value.
      targetDate = changed ? target.toISOString() : initialValues!.targetDate;
    }

    onSubmit({ title: title.trim(), description: description.trim(), targetDate, category, priority, color });
  };

  return (
    <View style={styles.container}>
      <Text style={styles.label}>EVENT TITLE</Text>
      <TextInput value={title} onChangeText={setTitle} maxLength={100} placeholder="e.g. Product launch" placeholderTextColor={colors.subtle} style={styles.input} />
      <Text style={styles.label}>DESCRIPTION</Text>
      <TextInput value={description ?? ""} onChangeText={setDescription} maxLength={1000} placeholder="Optional details" placeholderTextColor={colors.subtle} style={[styles.input, styles.multiline]} multiline />

      <Text style={styles.label}>WHEN DOES IT HAPPEN?</Text>
      {!editing && (
        <View style={styles.row}>
          {([["date", "Date & time"], ["duration", "Time from now"]] as const).map(([value, text]) => (
            <Pressable key={value} onPress={() => setMode(value)} style={[styles.choice, styles.modeChoice, mode === value && styles.selected]}>
              <Text style={styles.choiceText}>{text}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {mode === "date" ? (
        <>
          <Text style={styles.sublabel}>TARGET DATE (YYYY-MM-DD)</Text>
          <TextInput value={date} onChangeText={setDate} placeholder="2027-01-15" placeholderTextColor={colors.subtle} style={styles.input} />
          <Text style={styles.sublabel}>TARGET TIME (24-HOUR)</Text>
          <TextInput value={time} onChangeText={setTime} placeholder="12:00" placeholderTextColor={colors.subtle} style={styles.input} />
        </>
      ) : (
        <>
          <Text style={styles.hint}>Fill in any of these, for example 1 month + 1 week + 3 days + 5 hours. The countdown starts when you create the event.</Text>
          <View style={styles.units}>
            {UNITS.map(({ key, label }) => (
              <View key={key} style={styles.unit}>
                <TextInput
                  value={durationText[key]}
                  onChangeText={v => setUnit(key, v)}
                  keyboardType="number-pad"
                  maxLength={4}
                  placeholder="0"
                  placeholderTextColor={colors.subtle}
                  style={[styles.input, styles.unitInput]}
                />
                <Text style={styles.unitLabel}>{label}</Text>
              </View>
            ))}
          </View>
          <View style={styles.wrap}>
            {PRESETS.map(p => (
              <Pressable key={p.label} onPress={() => setDurationText({ ...EMPTY_DURATION, ...p.values })} style={styles.preset}>
                <Text style={styles.presetText}>{p.label}</Text>
              </Pressable>
            ))}
            <Pressable onPress={() => setDurationText(EMPTY_DURATION)} style={styles.preset}>
              <Text style={[styles.presetText, { color: colors.muted }]}>Clear</Text>
            </Pressable>
          </View>
          {preview && (
            <View style={styles.preview}>
              <Text style={styles.previewLabel}>ENDS ON</Text>
              <Text style={styles.previewDate}>{formatDateTime(preview, use24Hour)}</Text>
              <Text style={styles.previewSub}>{previewDays >= 1 ? `${Math.round(previewDays)} days from now` : "less than a day from now"}</Text>
            </View>
          )}
        </>
      )}

      <Text style={styles.label}>CATEGORY</Text>
      <View style={styles.wrap}>{EVENT_CATEGORIES.map(c => (
        <Pressable key={c} onPress={() => setCategory(c)} style={[styles.choice, category === c && styles.selected]}>
          <Text style={styles.choiceText}>{c}</Text>
        </Pressable>
      ))}</View>
      <Text style={styles.label}>PRIORITY</Text>
      <View style={styles.row}>{(["LOW", "MEDIUM", "HIGH"] as const).map(p => (
        <Pressable key={p} onPress={() => setPriority(p)} style={[styles.choice, priority === p && styles.selected]}>
          <Text style={styles.choiceText}>{p}</Text>
        </Pressable>
      ))}</View>
      <Text style={styles.label}>COLOR</Text>
      <View style={styles.row}>{["#8B5CF6", "#38BDF8", "#F472B6", "#34D399", "#FBBF24"].map(c => (
        <Pressable key={c} onPress={() => setColor(c)} style={[styles.swatch, { backgroundColor: c }, color === c && styles.swatchSelected]} />
      ))}</View>
      <Pressable disabled={submitting} onPress={submit} style={styles.submit}>
        <Text style={styles.submitText}>{submitting ? "Saving..." : submitLabel}</Text>
      </Pressable>
    </View>
  );
}
const styles = StyleSheet.create({
  container: { gap: 9 },
  label: { color: colors.muted, fontSize: 10, fontWeight: "800", letterSpacing: 1, marginTop: 8 },
  sublabel: { color: colors.subtle, fontSize: 9, fontWeight: "800", letterSpacing: 1, marginTop: 2 },
  hint: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  input: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 14, color: colors.text },
  multiline: { minHeight: 75, textAlignVertical: "top" },
  row: { flexDirection: "row", gap: 9, alignItems: "center" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  choice: { padding: 11, borderWidth: 1, borderColor: colors.border, borderRadius: 10 },
  modeChoice: { flex: 1, alignItems: "center" },
  selected: { borderColor: colors.primary, backgroundColor: colors.surfaceRaised },
  choiceText: { color: colors.text, fontSize: 11, fontWeight: "700" },
  units: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  unit: { width: "30%", flexGrow: 1, gap: 4 },
  unitInput: { textAlign: "center", fontSize: 18, fontWeight: "800", paddingVertical: 12 },
  unitLabel: { color: colors.muted, fontSize: 9, fontWeight: "800", letterSpacing: 0.8, textAlign: "center" },
  preset: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 999, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border },
  presetText: { color: colors.primaryLight, fontSize: 11, fontWeight: "700" },
  preview: { backgroundColor: "#27204A", borderColor: "#57408A", borderWidth: 1, borderRadius: 14, padding: 14, gap: 3, marginTop: 2 },
  previewLabel: { color: "#C4B5FD", fontSize: 9, fontWeight: "800", letterSpacing: 1 },
  previewDate: { color: "#fff", fontSize: 16, fontWeight: "800" },
  previewSub: { color: "#C4B5FD", fontSize: 11 },
  swatch: { width: 28, height: 28, borderRadius: 14 },
  swatchSelected: { borderWidth: 3, borderColor: "#fff" },
  submit: { backgroundColor: colors.primary, borderRadius: 13, padding: 16, alignItems: "center", marginTop: 14 },
  submitText: { color: "#fff", fontWeight: "800" },
});
