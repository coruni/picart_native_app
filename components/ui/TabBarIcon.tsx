import circle from "@/assets/animations/tabs/circle.json";
import home from "@/assets/animations/tabs/home.json";
import message from "@/assets/animations/tabs/message.json";
import profile from "@/assets/animations/tabs/profile.json";
import publish from "@/assets/animations/tabs/publish.json";
import { Theme } from "@/constants/theme";
import { useTheme } from "@/hooks/useTheme";
import { PlatformPressable } from "expo-router/build/react-navigation";
import LottieView from "lottie-react-native";
import { type ComponentProps, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

const icons = { home, circle, publish, message, profile };
type TabIconName = keyof typeof icons;
type ButtonProps = ComponentProps<typeof PlatformPressable> & { name: TabIconName };

function rgba(hex: string) {
  const rgb = parseInt(hex.slice(1), 16);
  return [rgb >> 16, (rgb >> 8) & 255, rgb & 255].map((v) => v / 255).concat(1);
}

// 只替换描边和镂空色的关键帧，发布按钮的白色加号保持不变。
const darkPalette = new Map([
  [rgba("#ffffff").join(), rgba(Theme.dark.card)],
  [rgba("#6b7280").join(), rgba(Theme.dark.mutedForeground)],
]);

function darkVariant(icon: (typeof icons)[TabIconName]) {
  return JSON.parse(JSON.stringify(icon, (key, value) => {
    if (key !== "s" || !Array.isArray(value) || value.length !== 4) return value;
    return darkPalette.get(value.join()) ?? value;
  })) as typeof icon;
}

const darkIcons = {
  home: darkVariant(home),
  circle: darkVariant(circle),
  publish,
  message: darkVariant(message),
  profile: darkVariant(profile),
};

// 默认标签会同时创建两层图标，直接从按钮读取真实选中状态，每个位置只播放一份。
export function TabBarIcon({ name, onPressIn, ...props }: ButtonProps) {
  const { colors, isDark } = useTheme();
  const reducedMotion = useReducedMotion();
  const animation = useRef<LottieView>(null);
  const isPublish = name === "publish";
  const selected = !isPublish && !!props["aria-selected"];
  const source = (isDark ? darkIcons : icons)[name];
  const size = isPublish ? 20 : 25;

  return (
    <PlatformPressable
      {...props}
      pressColor="transparent"
      onPressIn={(event) => {
        if (isPublish && !reducedMotion) {
          animation.current?.reset();
          animation.current?.play();
        }
        onPressIn?.(event);
      }}
    >
      <View pointerEvents="none" style={styles.slot}>
        <View style={isPublish && [styles.publishPill, { backgroundColor: colors.primary }]}>
          <LottieView
            key={selected ? "selected" : "idle"}
            ref={animation}
            source={selected && reducedMotion ? { ...source, ip: source.op - 1 } : source}
            autoPlay={selected && !reducedMotion}
            loop={false}
            style={{ width: size, height: size }}
            webStyle={{ width: size, height: size }}
          />
        </View>
      </View>
    </PlatformPressable>
  );
}

const styles = StyleSheet.create({
  slot: { flex: 1, alignItems: "center", justifyContent: "center" },
  publishPill: {
    width: 54,
    height: 32,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
});
