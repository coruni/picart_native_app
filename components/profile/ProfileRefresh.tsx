import { useCallback, useMemo, useRef, useState } from "react";
import { Platform, RefreshControl } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { NestedScrollView, NestedScrollViewHeader, type NestedScrollEvent } from "@sdcx/nested-scroll";
import { PullToRefresh, PullToRefreshHeader } from "@sdcx/pull-to-refresh";
import Reanimated, {
  Extrapolation, interpolate, runOnJS, useAnimatedStyle, useEvent,
  useSharedValue, withSpring, type SharedValue,
} from "react-native-reanimated";

export const MIN_REFRESH_VISIBLE_MS = 650;

// 仅在列表跨过顶部时更新，切换标签时直接读取各自的状态。
export function useProfileTabScroll(activeKey: string) {
  const [scrolled, setScrolled] = useState<Record<string, boolean>>({});
  const last = useRef<Record<string, boolean>>({});
  const handleTabScroll = useCallback(
    (key: string, event: { nativeEvent: { contentOffset: { y: number } } }) => {
      const away = event.nativeEvent.contentOffset.y > 0;
      if (Boolean(last.current[key]) === away) return;
      last.current[key] = away;
      setScrolled((previous) => ({ ...previous, [key]: away }));
    },
    [],
  );
  return { tabAtTop: !scrolled[activeKey], handleTabScroll };
}

export function useProfileMotion(canvasHeight: number, collapseRange: number) {
  const headerScrollY = useSharedValue(0);
  const headerAtTop = useSharedValue(true);
  const androidPull = useSharedValue(0);
  const [atTop, setAtTop] = useState(true);

  const handleHeaderScroll = useEvent<NestedScrollEvent>((event) => {
    "worklet";
    const y = event.contentOffset.y;
    headerScrollY.set(y);
    const top = Math.abs(y) < 0.5;
    if (headerAtTop.value !== top) {
      headerAtTop.set(top);
      runOnJS(setAtTop)(top);
    }
  }, ["onScroll"]);

  const pullContentStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: androidPull.value }],
  }));

  // 上滑只改变模糊层透明度，保持两张封面的取景一致。
  const heroBlurStyle = useAnimatedStyle(() => ({
    opacity: interpolate(headerScrollY.value, [0, Math.max(1, collapseRange * 0.85)], [0, 1], Extrapolation.CLAMP),
  }));
  const heroPullStyle = useAnimatedStyle(() => {
    const distance = Math.max(-headerScrollY.value, androidPull.value);
    return {
      transform: [
        { translateY: distance / 2 },
        { scale: 1 + distance / canvasHeight },
      ],
    };
  });
  const avatarStyle = useAnimatedStyle(() => ({
    opacity: interpolate(headerScrollY.value, [0, 56], [1, 0], Extrapolation.CLAMP),
    transform: [{ translateY: androidPull.value - Math.min(56, headerScrollY.value) }],
  }));

  return {
    headerScrollY, headerAtTop, androidPull, atTop, handleHeaderScroll,
    pullContentStyle, heroBlurStyle, heroPullStyle, avatarStyle,
  };
}

export function ProfileRefresh({
  children, refreshing, onRefresh, enabled, color, background, pull, atTop,
}: {
  children: React.ReactElement;
  refreshing: boolean;
  onRefresh: () => void;
  enabled: boolean;
  color: string;
  background: string;
  pull: SharedValue<number>;
  atTop: SharedValue<boolean>;
}) {
  const gesture = useMemo(() => {
    // 先于嵌套列表识别向下拖动，横滑和上滑仍交给标签页与列表。
    return Gesture.Pan()
      .enabled(enabled && !refreshing)
      .activeOffsetY(4)
      .failOffsetX([-6, 6])
      .failOffsetY(-8)
      .maxPointers(1)
      .onUpdate((event) => {
        if (!atTop.value) return;
        const drag = Math.max(0, event.translationY - 10);
        pull.set(112 * (1 - Math.exp(-drag / 210)));
      })
      .onEnd((event, success) => {
        if (success && atTop.value && event.translationY >= 128) {
          runOnJS(onRefresh)();
        }
      })
      .onFinalize(() => {
        pull.set(withSpring(0, {
          stiffness: 240,
          damping: 29,
          overshootClamping: true,
        }));
      });
  }, [atTop, enabled, onRefresh, pull, refreshing]);

  if (Platform.OS === "ios") {
    // iOS 嵌套容器内部持有 UIScrollView，由原生补丁将刷新控件挂到该视图。
    return (
      <PullToRefresh
        header={
          <PullToRefreshHeader
            nativeID="profile-system-refresh"
            refreshing={refreshing}
            onRefresh={onRefresh}
          />
        }
      >
        {children}
      </PullToRefresh>
    );
  }

  // 关闭 SwipeRefreshLayout 自己的手势拦截，仅通过 refreshing 驱动系统指示器。
  return (
    <GestureDetector gesture={gesture}>
      <RefreshControl
        style={{ flex: 1 }}
        enabled={refreshing}
        refreshing={refreshing}
        onRefresh={onRefresh}
        colors={[color]}
        progressBackgroundColor={background}
      >
        {children}
      </RefreshControl>
    </GestureDetector>
  );
}

export const AnimatedNestedScrollView = Reanimated.createAnimatedComponent(NestedScrollView);
export const AnimatedNestedScrollViewHeader =
  Reanimated.createAnimatedComponent(NestedScrollViewHeader);
