import { useEffect, useRef } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { Easing, useAnimatedProps, useSharedValue, withTiming } from "react-native-reanimated";
import Svg, { Circle, G } from "react-native-svg";
import { Ionicons } from "@expo/vector-icons";
import { useNow } from "../../features/countdown/countdown.hooks";
import { getProgress, getRemainingTime, pad2 } from "../../features/countdown/countdown.utils";
import { colors } from "../../theme";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/**
 * A circular countdown. The coloured ring starts full when the event is created and
 * shrinks as time passes, reaching empty at the target date.
 */
export function CountdownRing({ createdAt, targetDate, color, size = 140 }: {
  createdAt: string;
  targetDate: string;
  color: string;
  size?: number;
}) {
  const now = useNow();
  const time = getRemainingTime(targetDate, now);
  const progress = getProgress(createdAt, targetDate, now);

  const strokeWidth = Math.max(6, Math.round(size * 0.06));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  // Draws the ring in when it first appears, then glides smoothly between seconds.
  const shown = useSharedValue(0);
  const first = useRef(true);
  useEffect(() => {
    shown.value = withTiming(progress, first.current
      ? { duration: 1100, easing: Easing.out(Easing.cubic) }
      : { duration: 950, easing: Easing.linear });
    first.current = false;
  }, [progress, shown]);

  const ringProps = useAnimatedProps(() => ({
    strokeDashoffset: circumference * (1 - shown.value),
    strokeOpacity: shown.value > 0.002 ? 1 : 0,
  }));

  const big = size >= 200;
  const clock = `${pad2(time.hours)}:${pad2(time.minutes)}:${pad2(time.seconds)}`;

  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        <G rotation={-90} origin={`${size / 2}, ${size / 2}`}>
          <Circle cx={size / 2} cy={size / 2} r={radius} stroke={colors.border} strokeWidth={strokeWidth} fill="none" />
          <AnimatedCircle
            cx={size / 2} cy={size / 2} r={radius}
            stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" fill="none"
            strokeDasharray={circumference}
            animatedProps={ringProps}
          />
        </G>
      </Svg>

      <View style={styles.center} pointerEvents="none">
        {time.completed ? (
          <>
            <Ionicons name="checkmark-circle" size={size * 0.28} color={colors.success} />
            <Text style={[styles.unit, big && styles.unitBig]}>DONE</Text>
          </>
        ) : time.days > 0 ? (
          <>
            <Text style={[styles.days, { fontSize: size * 0.27 }]}>{time.days}</Text>
            <Text style={[styles.unit, big && styles.unitBig]}>{time.days === 1 ? "DAY" : "DAYS"}</Text>
            <Text style={[styles.clock, { fontSize: size * 0.085 }]}>{clock}</Text>
          </>
        ) : (
          <>
            <Text style={[styles.days, { fontSize: size * 0.17 }]}>{clock}</Text>
            <Text style={[styles.unit, big && styles.unitBig]}>LEFT</Text>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  days: { color: colors.text, fontWeight: "900" },
  unit: { color: colors.muted, fontSize: 9, fontWeight: "800", letterSpacing: 1.2, marginTop: 1 },
  unitBig: { fontSize: 12, marginTop: 3 },
  clock: { color: colors.primaryLight, fontWeight: "700", marginTop: 4, fontVariant: ["tabular-nums"] },
});
