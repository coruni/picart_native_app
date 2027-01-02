import { useEffect, useState } from "react";
import {
  Animated,
  Dimensions,
  Easing,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "@/hooks/useTheme";
import ThemedText from "../ui/ThemedText";

export type FloatingMenuAction = {
  label: string;
  onPress: () => void;
  destructive?: boolean;
};

export type FloatingMenuAnchor = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type FloatingActionMenuProps = {
  visible: boolean;
  anchor: FloatingMenuAnchor | null;
  actions: FloatingMenuAction[];
  onClose: () => void;
};

const isIOS = Platform.OS === "ios";
// 菜单与气泡之间的间距：iOS 上下文菜单留白大一点，Android popup 贴得近
const MENU_GAP = isIOS ? 10 : 6;
const SCREEN_PADDING = 8;

// iOS 系统红（浅色 / 深色）；Android 走项目 danger token
const IOS_DESTRUCTIVE = "#FF3B30";
const IOS_DESTRUCTIVE_DARK = "#FF453A";
// iOS 分隔线 / 按压高亮的系统色
const IOS_SEPARATOR_LIGHT = "rgba(60,60,67,0.29)";
const IOS_SEPARATOR_DARK = "rgba(84,84,88,0.65)";
const IOS_PRESSED_LIGHT = "rgba(0,0,0,0.05)";
const IOS_PRESSED_DARK = "rgba(255,255,255,0.08)";

/**
 * 长按气泡弹出的操作菜单：按平台画成系统原生菜单的样子。
 * - iOS：圆角 14 卡片 + 竖向 44 高行 + 逐行 hairline 分隔 + 系统红破坏项，围绕锚点水平居中。
 * - Android：Material popup - 圆角 6、48 高行、水波纹、elevation 阴影，吸附锚点所在半屏一侧。
 */
export default function FloatingActionMenu({
  visible,
  anchor,
  actions,
  onClose,
}: FloatingActionMenuProps) {
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [size, setSize] = useState<{ width: number; height: number } | null>(
    null,
  );
  const [appear] = useState(() => new Animated.Value(0));

  // 收起时把入场进度归零，下次打开重新播；宽高沿用上次的，变了 onLayout 会再校正
  useEffect(() => {
    if (!visible) appear.setValue(0);
  }, [visible, appear]);

  useEffect(() => {
    if (!visible || !size) return;
    appear.setValue(0);
    Animated.timing(appear, {
      toValue: 1,
      duration: isIOS ? 160 : 120,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [visible, size, appear]);

  if (!anchor || actions.length === 0) return null;

  const screenWidth = Dimensions.get("window").width;
  const screenHeight = Dimensions.get("window").height;
  const menuWidth = size?.width ?? 0;
  const menuHeight = size?.height ?? 0;

  const topLimit = insets.top + SCREEN_PADDING;
  const bottomLimit = screenHeight - insets.bottom - SCREEN_PADDING;

  // 默认贴在锚点上方，上方放不下就翻到下方，再钳进安全区
  let top = anchor.y - menuHeight - MENU_GAP;
  if (menuHeight > 0 && top < topLimit) {
    top = anchor.y + anchor.height + MENU_GAP;
  }
  top = Math.min(top, bottomLimit - menuHeight);
  top = Math.max(top, topLimit);

  const anchorCenter = anchor.x + anchor.width / 2;
  // iOS 相对锚点水平居中；Android 吸附锚点一侧（左半屏左对齐，右半屏右对齐）
  let left = isIOS
    ? anchorCenter - menuWidth / 2
    : anchorCenter < screenWidth / 2
      ? anchor.x
      : anchor.x + anchor.width - menuWidth;
  left = Math.max(
    SCREEN_PADDING,
    Math.min(left, screenWidth - menuWidth - SCREEN_PADDING),
  );

  const destructiveColor = isIOS
    ? isDark
      ? IOS_DESTRUCTIVE_DARK
      : IOS_DESTRUCTIVE
    : theme.danger;

  const animatedStyle = isIOS
    ? {
        opacity: appear,
        transform: [
          {
            scale: appear.interpolate({
              inputRange: [0, 1],
              outputRange: [0.92, 1],
            }),
          },
        ],
      }
    : { opacity: appear };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <Pressable
        style={styles.overlay}
        onPress={onClose}
        accessibilityViewIsModal
      >
        <Animated.View
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            setSize((prev) =>
              prev && prev.width === width && prev.height === height
                ? prev
                : { width, height },
            );
          }}
          style={[
            isIOS ? styles.menuIOS : styles.menuAndroid,
            {
              top,
              left,
              backgroundColor: theme.card,
            },
            isIOS && {
              borderColor: isDark
                ? "rgba(255,255,255,0.08)"
                : "rgba(0,0,0,0.04)",
              shadowOpacity: isDark ? 0.5 : 0.18,
            },
            animatedStyle,
          ]}
        >
          {actions.map((action, index) => (
            <View key={index}>
              {isIOS && index > 0 && (
                <View
                  style={[
                    styles.iOSDivider,
                    {
                      backgroundColor: isDark
                        ? IOS_SEPARATOR_DARK
                        : IOS_SEPARATOR_LIGHT,
                    },
                  ]}
                />
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={action.label}
                android_ripple={
                  isIOS
                    ? undefined
                    : {
                        color: isDark
                          ? "rgba(255,255,255,0.12)"
                          : "rgba(0,0,0,0.08)",
                      }
                }
                style={({ pressed }) => [
                  isIOS ? styles.iOSRow : styles.androidRow,
                  isIOS &&
                    pressed && {
                      backgroundColor: isDark
                        ? IOS_PRESSED_DARK
                        : IOS_PRESSED_LIGHT,
                    },
                ]}
                onPress={() => {
                  onClose();
                  action.onPress();
                }}
              >
                <ThemedText
                  size={isIOS ? 17 : 15}
                  lineHeight={isIOS ? 22 : 21}
                  fontWeight={isIOS ? "400" : "500"}
                  color={action.destructive ? destructiveColor : theme.text}
                  style={styles.label}
                >
                  {action.label}
                </ThemedText>
              </Pressable>
            </View>
          ))}
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
  },
  menuIOS: {
    position: "absolute",
    minWidth: 200,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 24,
  },
  iOSRow: {
    height: 44,
    paddingHorizontal: 16,
    justifyContent: "center",
  },
  iOSDivider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 16,
  },
  menuAndroid: {
    position: "absolute",
    minWidth: 168,
    borderRadius: 6,
    paddingVertical: 6,
    overflow: "hidden",
    elevation: 8,
  },
  androidRow: {
    height: 48,
    paddingHorizontal: 16,
    justifyContent: "center",
  },
  label: {
    includeFontPadding: false,
  },
});
