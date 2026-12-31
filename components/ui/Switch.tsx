import { useTheme } from "@/hooks/useTheme";
import { useEffect } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

export interface SwitchProps {
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  /** 保存期间只锁定交互，保留滑块。 */
  loading?: boolean;
}

const TRACK_WIDTH = 44;
const TRACK_HEIGHT = 24;
const THUMB_SIZE = 16;
const PADDING = 4;
const OFFSET = TRACK_WIDTH - THUMB_SIZE - PADDING * 2;

const SLIDE = { duration: 190, easing: Easing.out(Easing.cubic) };

export function Switch({
  checked = false,
  onCheckedChange,
  disabled = false,
  loading = false,
}: SwitchProps) {
  const { theme, colors } = useTheme();
  const interactionDisabled = disabled || loading;
  const progress = useSharedValue(checked ? 1 : 0);

  // 整行点击和保存失败后的回退也使用同一段动画。
  useEffect(() => {
    progress.set(withTiming(checked ? 1 : 0, SLIDE));
  }, [checked, progress]);

  const trackStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      progress.get(),
      [0, 1],
      ["#c1ccd9", colors.primary],
    ),
  }));

  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.get() * OFFSET }],
  }));

  const eyeStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      progress.get(),
      [0, 1],
      ["#9ca3af", colors.primary],
    ),
  }));

  return (
    <Pressable
      hitSlop={8}
      accessibilityRole="switch"
      accessibilityState={{ checked, disabled: interactionDisabled, busy: loading }}
      disabled={interactionDisabled}
      onPress={() => onCheckedChange?.(!checked)}
      style={disabled && styles.disabled}
    >
      <Animated.View style={[styles.track, trackStyle]}>
        <Animated.View style={[styles.thumb, { backgroundColor: theme.card }, thumbStyle]}>
          <View style={styles.eyes}>
            <Animated.View style={[styles.eye, eyeStyle]} />
            <Animated.View style={[styles.eye, eyeStyle]} />
          </View>
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: {
    width: TRACK_WIDTH,
    height: TRACK_HEIGHT,
    borderRadius: TRACK_HEIGHT / 2,
    padding: PADDING,
    justifyContent: "center",
  },
  thumb: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 1.5,
    elevation: 2,
  },
  eyes: {
    flexDirection: "row",
    gap: 3,
  },
  eye: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
  },
  disabled: {
    opacity: 0.5,
  },
});

export default Switch;
