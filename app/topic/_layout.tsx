import { api, isAuthRedirectedError } from "@/api";
import type { DtoTagDto } from "@/api";
import AsyncImage from "@/components/ui/AsyncImage";
import Button from "@/components/ui/Button";
import HugeIcon from "@/components/ui/HugeIcon";
import ThemedText from "@/components/ui/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { ensureLoggedInForAction } from "@/lib/authGate";
import { getImageUrl } from "@/lib/image";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import Forward01Icon from "@hugeicons/core-free-icons/Forward01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import UserAdd01Icon from "@hugeicons/core-free-icons/UserAdd01Icon";
import {
  NestedScrollEvent,
  NestedScrollView,
  NestedScrollViewHeader,
} from "@sdcx/nested-scroll";
import { PullToRefresh } from "@sdcx/pull-to-refresh";
import { NativePullToRefreshHeader } from "@/components/profile/NativePullToRefreshHeader";
import { LinearGradient } from "expo-linear-gradient";
import { router, Slot, useLocalSearchParams } from "expo-router";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
  Animated,
  Pressable,
  Share,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import ImageColors, { type ImageColorsResult } from "react-native-image-colors";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { TabBar } from "react-native-tab-view";

type TagDetail = DtoTagDto;
export type TopicSort = "popular" | "latest";

export const HERO_HEIGHT = 208;
// 下拉时头图等比放大补住内容下沉露出的那一段，不再留纯色填充
const NAV_BAR_HEIGHT = 46; // navIcon(40) + 顶部留白(6)
export const TAB_HEIGHT = 40;
const CONTENT_TOP_RADIUS = 20;
const WEB_URL = process.env.EXPO_PUBLIC_WEB_URL;
// 下拉刷新最短展示时长：让原生菊花的出现/收起有稳定节奏
const MIN_REFRESH_VISIBLE_MS = 350;

export interface TopicContextType {
  tagId: string;
  tag: TagDetail | null;
  tabIndex: number;
  setTabIndex: (index: number) => void;
  routes: { key: TopicSort; title: string }[];
  scrollY: Animated.Value;
  tabIndexAnim: Animated.Value;
  tabViewPositionRef: React.MutableRefObject<
    Animated.AnimatedInterpolation<number> | null
  >;
  /** 下拉刷新信号：只有当前 tab 的计数自增，对应列表据此重拉 */
  tabRefreshSignals: Record<string, number>;
}

export const TopicContext = createContext<TopicContextType | null>(null);

export function useTopicContext(): TopicContextType {
  const ctx = useContext(TopicContext);
  if (!ctx) throw new Error("useTopicContext must be used within TopicLayout");
  return ctx;
}

function formatCount(value?: number | null): string {
  if (!value) return "0";
  if (value >= 10000) {
    return `${(value / 10000).toFixed(value >= 100000 ? 0 : 1)}w`;
  }
  return String(value);
}

function withAlpha(color: string, alpha: number): string {
  if (!color.startsWith("#")) return color;
  const normalized = color.slice(1);
  const expanded =
    normalized.length === 3
      ? normalized
          .split("")
          .map((part) => part + part)
          .join("")
      : normalized.length === 8
        ? normalized.slice(0, 6)
        : normalized;
  if (expanded.length !== 6) return color;
  const red = parseInt(expanded.slice(0, 2), 16);
  const green = parseInt(expanded.slice(2, 4), 16);
  const blue = parseInt(expanded.slice(4, 6), 16);
  if ([red, green, blue].some(Number.isNaN)) return color;
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

function toDarkTone(color: string): string {
  if (!color.startsWith("#")) return "#0b0f14";
  const normalized = color.slice(1);
  const expanded =
    normalized.length === 3
      ? normalized
          .split("")
          .map((part) => part + part)
          .join("")
      : normalized.length === 8
        ? normalized.slice(0, 6)
        : normalized;
  if (expanded.length !== 6) return "#0b0f14";
  const red = parseInt(expanded.slice(0, 2), 16);
  const green = parseInt(expanded.slice(2, 4), 16);
  const blue = parseInt(expanded.slice(4, 6), 16);
  if ([red, green, blue].some(Number.isNaN)) return "#0b0f14";
  const darkenFactor = 0.24;
  const toHex = (value: number) =>
    Math.round(value * darkenFactor)
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(red)}${toHex(green)}${toHex(blue)}`;
}

export default function TopicLayout() {
  const { id, topic: topicParam } = useLocalSearchParams<{
    id: string;
    topic?: string;
  }>();
  const { theme, colors } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  const [tag, setTag] = useState<TagDetail | null>(() => {
    if (!topicParam) return null;
    try {
      return JSON.parse(topicParam) as TagDetail;
    } catch {
      return null;
    }
  });
  const [tabIndex, setTabIndex] = useState(0);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [followLoading, setFollowLoading] = useState(false);
  const [heroAccentColor, setHeroAccentColor] = useState<string>(theme.muted);
  // 下拉刷新：与 profile / user 页同一套做法——刷新头挂在外层，各 tab 收 signal 自己重拉
  const [refreshing, setRefreshing] = useState(false);
  const refreshingRef = useRef(false);
  const [tabRefreshSignals, setTabRefreshSignals] = useState<
    Record<string, number>
  >(() => ({ popular: 0, latest: 0 }));
  // 下拉位移（px）：由原生刷新头回报，驱动话题信息跟着下沉
  // 惰性初始化：Animated.Value 是不可变对象，放 state 里比 useRef().current 少一次渲染期读取
  const [pullDistance] = useState(() => new Animated.Value(0));
  const isPullingRef = useRef(false);
  const lastPullDistanceRef = useRef(0);

  const scrollY = useRef(new Animated.Value(0)).current;
  const tabViewPositionRef =
    useRef<Animated.AnimatedInterpolation<number> | null>(null);
  const tabIndexAnim = useRef(new Animated.Value(0)).current;

  const HERO_MIN_HEIGHT = insets.top + NAV_BAR_HEIGHT;
  const minInfoHeight = Math.max(HERO_HEIGHT - HERO_MIN_HEIGHT - CONTENT_TOP_RADIUS, 1);
  const [infoHeight, setInfoHeight] = useState(0);
  const COLLAPSE_RANGE = Math.max(infoHeight, minInfoHeight);
  const heroHeight = HERO_MIN_HEIGHT + COLLAPSE_RANGE + CONTENT_TOP_RADIUS;

  const tagId = id ?? "";
  const cover = getImageUrl(tag?.background, "large") ?? "";
  const name = tag?.name ?? "";
  const description = tag?.description ?? "";
  const isFollowed = Boolean(tag?.is_followed);

  const routes = useMemo(
    () => [
      { key: "popular", title: t("sortHot") },
      { key: "latest", title: t("sortLatest") },
    ],
    [t],
  );

  // 拉取话题详情刷新计数 / isFollowed（首次进入与下拉刷新共用）
  const fetchTag = useCallback(async () => {
    try {
      const { data: res } = await api.tagControllerFindOne({ id: String(id) });
      if (res?.data) setTag(res.data as TagDetail);
    } catch {
      // 静默失败，保留序列化传入的初值
    }
  }, [id]);

  useEffect(() => {
    void fetchTag();
  }, [fetchTag]);

  useEffect(() => {
    const sub = scrollY.addListener(({ value }) => {
      setIsCollapsed(value > COLLAPSE_RANGE * 0.5);
    });
    return () => scrollY.removeListener(sub);
  }, [scrollY, COLLAPSE_RANGE]);

  useEffect(() => {
    Animated.spring(tabIndexAnim, {
      toValue: tabIndex,
      useNativeDriver: true,
      tension: 300,
      friction: 30,
    }).start();
  }, [tabIndex, tabIndexAnim]);

  // 背景图取色
  useEffect(() => {
    let cancelled = false;
    if (!cover) {
      setHeroAccentColor(theme.muted);
      return () => {
        cancelled = true;
      };
    }
    setHeroAccentColor(theme.muted);
    ImageColors.getColors(getImageUrl(cover, "large") ?? cover, {
      cache: true,
      key: cover,
      fallback: theme.muted,
    })
      .then((result: ImageColorsResult) => {
        if (cancelled) return;
        const nextColor =
          result.platform === "ios"
            ? (result.primary ??
              result.background ??
              result.secondary ??
              result.detail ??
              theme.muted)
            : (result.dominant ??
              result.vibrant ??
              result.muted ??
              result.darkMuted ??
              theme.muted);
        setHeroAccentColor(nextColor || theme.muted);
      })
      .catch(() => {
        if (!cancelled) setHeroAccentColor(theme.muted);
      });
    return () => {
      cancelled = true;
    };
  }, [cover, theme.muted]);

  const heroContentOpacity = scrollY.interpolate({
    inputRange: [0, COLLAPSE_RANGE * 0.5],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });
  // 话题信息是独立于滚动容器的一层：上滑位移（负）+ 下拉位移（正），下拉时整块跟着手势下沉
  // 下拉位移 -> 头图 transform：与 profile 封面同一套算法（中心缩放 + 半程位移补偿），
  // 缩放后底边正好多出「下拉距离」那么多，补齐内容下沉露出的空档
  const heroPullTranslateY = useMemo(
    () =>
      pullDistance.interpolate({
        inputRange: [0, 1],
        outputRange: [0, 0.5],
        extrapolate: "extend",
      }),
    [pullDistance],
  );
  const heroPullScale = useMemo(
    () =>
      pullDistance.interpolate({
        inputRange: [0, 1],
        outputRange: [1, 1 + 1 / heroHeight],
        extrapolate: "extend",
      }),
    [pullDistance, heroHeight],
  );
  const collapsedHeaderOpacity = scrollY.interpolate({
    inputRange: [COLLAPSE_RANGE * 0.35, COLLAPSE_RANGE * 0.75],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });

  const heroMaskBaseColor = useMemo(
    () => toDarkTone(heroAccentColor),
    [heroAccentColor],
  );
  const heroMaskColors = useMemo<readonly [string, string, string]>(() => {
    const baseColor = cover ? heroMaskBaseColor : "#000000";
    const accentColor = cover ? heroAccentColor : "#000000";
    return [
      withAlpha(baseColor, 0.48),
      withAlpha(baseColor, 0.24),
      withAlpha(accentColor, 0),
    ];
  }, [cover, heroMaskBaseColor, heroAccentColor]);

  const scrollViewportHeight = Math.max(windowHeight - HERO_MIN_HEIGHT, 1);
  const tabViewMinHeight = Math.max(scrollViewportHeight - TAB_HEIGHT, 1);

  const handleHeaderScroll = useCallback(
    (event: NestedScrollEvent) => {
      const offsetY = event.nativeEvent.contentOffset.y;
      scrollY.setValue(Math.max(offsetY, 0));
    },
    [scrollY],
  );

  const handleToggleFollow = useCallback(async () => {
    if (followLoading || !tag || !ensureLoggedInForAction()) return;
    const prev = isFollowed;
    const next = !prev;
    setTag((cur) =>
      cur
        ? {
            ...cur,
            is_followed: next,
            follow_count: Math.max(0, (cur.follow_count ?? 0) + (next ? 1 : -1)),
          }
        : cur,
    );
    setFollowLoading(true);
    try {
      if (next) await api.tagControllerFollow({ id: String(id) });
      else await api.tagControllerUnfollow({ id: String(id) });
    } catch (e) {
      if (isAuthRedirectedError(e)) return;
      setTag((cur) =>
        cur
          ? {
              ...cur,
              is_followed: prev,
              follow_count: Math.max(
                0,
                (cur.follow_count ?? 0) + (next ? -1 : 1),
              ),
            }
          : cur,
      );
    } finally {
      setFollowLoading(false);
    }
  }, [followLoading, tag, isFollowed, id]);

  const handleShare = useCallback(async () => {
    try {
      const url = `${WEB_URL}/topic/${id}`;
      await Share.share({ message: url, url });
    } catch {
      // user cancelled
    }
  }, [id]);

  // 下拉刷新：刷新话题详情 + 让当前 tab 的列表重拉；其它 tab 的 signal 不动，不会被误刷
  const handleRefresh = useCallback(async () => {
    if (refreshingRef.current) return;

    refreshingRef.current = true;
    setRefreshing(true);

    const activeKey = routes[tabIndex]?.key ?? "popular";
    setTabRefreshSignals((prev) => ({
      ...prev,
      [activeKey]: (prev[activeKey] ?? 0) + 1,
    }));

    const startedAt = Date.now();
    await fetchTag();

    // 补足最短展示时长，避免请求太快时菊花一闪而过
    const remaining = MIN_REFRESH_VISIBLE_MS - (Date.now() - startedAt);
    if (remaining > 0) {
      await new Promise((resolve) => setTimeout(resolve, remaining));
    }

    refreshingRef.current = false;
    isPullingRef.current = false;
    lastPullDistanceRef.current = 0;
    setRefreshing(false);

    // 刷新结束后原生容器回弹期间不再上报位移，这里把下拉位移收回去
    Animated.timing(pullDistance, {
      toValue: 0,
      duration: 250,
      useNativeDriver: false,
    }).start();
  }, [fetchTag, pullDistance, routes, tabIndex]);

  // 原生给的是「已下拉距离」，库回调里取了负号；< 0.5px 视为回弹到位
  const handlePullOffsetChanged = useCallback(
    (offset: number) => {
      const pullDown = Math.max(-offset, 0);
      const pulling = pullDown > 0.5;
      const next = pulling ? pullDown : 0;

      // 亚像素抖动直接丢掉：每帧最多一次桥接，别让 setValue 空转
      if (
        pulling === isPullingRef.current &&
        Math.abs(next - lastPullDistanceRef.current) < 0.5
      ) {
        return;
      }

      isPullingRef.current = pulling;
      lastPullDistanceRef.current = next;
      pullDistance.setValue(next);
    },
    [pullDistance],
  );

  const contextValue = useMemo<TopicContextType>(
    () => ({
      tagId,
      tag,
      tabIndex,
      setTabIndex,
      routes: routes as { key: TopicSort; title: string }[],
      scrollY,
      tabIndexAnim,
      tabViewPositionRef,
      tabRefreshSignals,
    }),
    [
      tagId,
      tag,
      tabIndex,
      routes,
      scrollY,
      tabIndexAnim,
      tabViewPositionRef,
      tabRefreshSignals,
    ],
  );

  return (
    <TopicContext.Provider value={contextValue}>
      <SafeAreaView
        style={[styles.container, { backgroundColor: theme.background }]}
        edges={["left", "right", "bottom"]}
      >
        {/* 内容层 */}
        <View
          style={[
            styles.contentShell,
            {
              top: HERO_MIN_HEIGHT,
              borderTopLeftRadius: CONTENT_TOP_RADIUS,
              borderTopRightRadius: CONTENT_TOP_RADIUS,
            },
          ]}
        >
          <PullToRefresh
            header={
              <NativePullToRefreshHeader
                refreshing={refreshing}
                onRefresh={handleRefresh}
                onPullOffsetChanged={handlePullOffsetChanged}
              />
            }
          >
            <NestedScrollView
              bounces={false}
              style={styles.scrollLayer}
              contentContainerStyle={[
                styles.nestedContent,
                { minHeight: scrollViewportHeight },
              ]}
            >
              <NestedScrollViewHeader
                onScroll={handleHeaderScroll}
                stickyHeaderBeginIndex={1}
                stickyHeaderHeight={TAB_HEIGHT}
              >
                {/* 话题头部（折叠时淡出） */}
                <Animated.View
                  pointerEvents={isCollapsed ? "none" : "box-none"}
                  onLayout={(event) => setInfoHeight(event.nativeEvent.layout.height)}
                  style={[styles.heroContent, { minHeight: minInfoHeight, opacity: heroContentOpacity }]}
                >
                  <View pointerEvents="box-none" style={styles.heroInfoRow}>
                    <View pointerEvents="none" style={styles.topicAvatar}>
                      <AsyncImage
                        source={{ uri: getImageUrl(tag?.avatar, "large") ?? cover }}
                        style={styles.fullSize}
                        contentFit="cover"
                        transition={0}
                        cachePolicy="memory-disk"
                      />
                    </View>
                    <View pointerEvents="none" style={styles.heroInfoText}>
                      <ThemedText
                        size={18}
                        color="white"
                        fontWeight="700"
                        numberOfLines={1}
                      >
                        {name}
                      </ThemedText>
                      <ThemedText size={13} color="rgba(255,255,255,0.9)">
                        {t("followTopics.meta", {
                          articles: formatCount(tag?.article_count),
                          followers: formatCount(tag?.follow_count),
                        })}
                      </ThemedText>
                    </View>
                  </View>

                  {!!description && (
                    <View pointerEvents="none">
                      <ThemedText
                        size={13}
                        color="rgba(255,255,255,0.85)"
                        numberOfLines={2}
                        style={styles.heroDescription}
                      >
                        {description}
                      </ThemedText>
                    </View>
                  )}

                  {/* 关注按钮放到信息下方、通栏 */}
                  <Button
                    size="sm"
                    shape="pill"
                    tone="primary"
                    variant={isFollowed ? "outline" : "primary"}
                    loading={followLoading}
                    fullWidth
                    style={styles.followButton}
                    label={
                      isFollowed ? t("followsPage.followed") : t("article.follow")
                    }
                    icon={isFollowed ? Tick02Icon : UserAdd01Icon}
                    onPress={handleToggleFollow}
                  />
                </Animated.View>
                <View
                  pointerEvents="box-none"
                  style={[
                    styles.tabSurface,
                    {
                      backgroundColor: theme.card,
                      borderTopLeftRadius: CONTENT_TOP_RADIUS,
                      borderTopRightRadius: CONTENT_TOP_RADIUS,
                    },
                  ]}
                >
                  <TabBar
                    navigationState={{ index: tabIndex, routes }}
                    position={
                      (tabViewPositionRef.current ??
                        tabIndexAnim) as Animated.AnimatedInterpolation<number>
                    }
                    onTabPress={({ route }) => {
                      const idx = routes.findIndex((r) => r.key === route.key);
                      if (idx !== -1) setTabIndex(idx);
                    }}
                    jumpTo={(key) => {
                      const idx = routes.findIndex((r) => r.key === key);
                      if (idx !== -1) setTabIndex(idx);
                    }}
                    layout={{ width: windowWidth, height: TAB_HEIGHT }}
                    style={[styles.tabBar, { backgroundColor: theme.card }]}
                    tabStyle={styles.tabStyle}
                    renderIndicator={({ getTabWidth }) => {
                      const pos = tabViewPositionRef.current ?? tabIndexAnim;
                      const inputRange = routes.map((_, i) => i);
                      const outputRange = inputRange.map((i) => {
                        let offset = 0;
                        for (let j = 0; j < i; j++) {
                          offset += getTabWidth(j);
                        }
                        return offset + getTabWidth(i) / 2 - 10;
                      });
                      const translateX =
                        inputRange.length >= 2
                          ? pos.interpolate({ inputRange, outputRange })
                          : (outputRange[0] ?? 0);
                      return (
                        <Animated.View
                          style={[
                            styles.tabIndicator,
                            {
                              transform: [{ translateX }],
                              backgroundColor: theme.primary,
                            },
                          ]}
                        />
                      );
                    }}
                    renderTabBarItem={({ route, onPress, onLayout }) => {
                      const idx = routes.findIndex((r) => r.key === route.key);
                      const isFocused = idx === tabIndex;
                      return (
                        <Pressable
                          key={route.key}
                          onLayout={onLayout}
                          onPress={onPress}
                          style={styles.tabButton}
                        >
                          <ThemedText
                            fontWeight="600"
                            color={isFocused ? theme.primary : theme.secondary}
                          >
                            {route.title}
                          </ThemedText>
                        </Pressable>
                      );
                    }}
                  />
                </View>
              </NestedScrollViewHeader>

              <View
                style={[
                  styles.slotWrap,
                  { minHeight: tabViewMinHeight, backgroundColor: theme.card },
                ]}
              >
                {/* 与 circle 一致：TabView 放在子路由里（[id].tsx），layout 只负责
                    吸顶 TabBar 和渲染子路由，避免 Slot 在多个 scene 里被重复挂载 */}
                <Slot />
              </View>
            </NestedScrollView>
          </PullToRefresh>
        </View>

        {/* Hero 背景层：只放图片，位于内容层下面。下拉时整层等比放大补住露出的那一段 */}
        <View pointerEvents="none" style={[styles.hero, { height: heroHeight }]}>
          <Animated.View
            style={[
              styles.heroPullLayer,
              {
                backgroundColor: heroAccentColor,
                transform: [
                  { translateY: heroPullTranslateY },
                  { scale: heroPullScale },
                ],
              },
            ]}
          >
            <View style={styles.heroImageLayer}>
              {!!cover && (
                <AsyncImage
                  source={{ uri: cover }}
                  style={styles.heroCoverImage}
                  contentFit="cover"
                  showLoading={false}
                  transition={0}
                  cachePolicy="memory-disk"
                />
              )}
              {!!cover && (
                <Animated.View
                  style={[styles.heroBlurLayer, { opacity: heroContentOpacity }]}
                >
                  <AsyncImage
                    source={{ uri: cover }}
                    style={styles.heroCoverImage}
                    contentFit="cover"
                    showLoading={false}
                    transition={0}
                    blurRadius={24}
                    cachePolicy="memory-disk"
                  />
                </Animated.View>
              )}
              <Animated.View
                style={[styles.heroMaskLayer, { opacity: heroContentOpacity }]}
              >
                <LinearGradient
                  colors={heroMaskColors}
                  locations={[0, 0.56, 1]}
                  start={{ x: 0.5, y: 1 }}
                  end={{ x: 0.5, y: 0 }}
                  style={StyleSheet.absoluteFill}
                />
              </Animated.View>
              {/* 上滑收起时渐显的 primary 覆盖层 */}
              <Animated.View
                style={[
                  styles.heroPrimaryLayer,
                  {
                    backgroundColor: colors.primary,
                    opacity: collapsedHeaderOpacity,
                  },
                ]}
              />
            </View>
          </Animated.View>
        </View>

        {/* Hero 交互层：盖在内容层上面，空白处触摸穿透 */}
        <View pointerEvents="box-none" style={[styles.heroOverlay, { height: HERO_MIN_HEIGHT }]}>
          {/* 固定顶部导航栏 */}
          <View
            pointerEvents="box-none"
            style={[
              styles.navBar,
              { height: HERO_MIN_HEIGHT, paddingTop: insets.top },
            ]}
          >
            {/* 收起态纯色背景层：展开时透明露出头图，收起时渐显形成吸顶栏 */}
            <Animated.View
              pointerEvents="none"
              style={[
                styles.navBarBackground,
                {
                  height: HERO_MIN_HEIGHT,
                  backgroundColor: colors.primary,
                  opacity: collapsedHeaderOpacity,
                },
              ]}
            />

            <Pressable
              onPress={() => router.back()}
              hitSlop={8}
              style={styles.navIcon}
            >
              <HugeIcon icon={ArrowLeft01Icon} size={26} color="white" />
            </Pressable>

            <Animated.View
              pointerEvents="none"
              style={[styles.navTitle, { opacity: collapsedHeaderOpacity }]}
            >
              {!!tag?.avatar && (
                <View style={styles.navAvatar}>
                  <AsyncImage
                    source={{ uri: getImageUrl(tag.avatar, "large") ?? "" }}
                    style={styles.fullSize}
                    transition={0}
                    cachePolicy="memory-disk"
                  />
                </View>
              )}
              <ThemedText
                size={16}
                fontWeight="700"
                color="white"
                numberOfLines={1}
              >
                {name}
              </ThemedText>
            </Animated.View>

            <Pressable onPress={handleShare} hitSlop={8} style={styles.navIcon}>
              <HugeIcon icon={Forward01Icon} size={24} color="white" />
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    </TopicContext.Provider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, overflow: "hidden" },
  flex1: { flex: 1 },

  contentShell: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    overflow: "hidden",
    zIndex: 2,
  },
  scrollLayer: { flex: 1 },
  nestedContent: { flexGrow: 1 },
  tabSurface: {
    height: TAB_HEIGHT,
    overflow: "hidden",
  },
  slotWrap: { flexGrow: 1 },

  hero: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    // 不裁切：下拉时整层靠 transform 等比放大，裁切只会让 GPU 多走一遍离屏合成
    overflow: "visible",
    zIndex: 1,
  },
  heroPullLayer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  heroOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 3,
  },
  heroImageLayer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: "visible",
    zIndex: 0,
  },
  heroMaskLayer: { ...StyleSheet.absoluteFill },
  heroPrimaryLayer: { ...StyleSheet.absoluteFill },
  heroBlurLayer: {
    ...StyleSheet.absoluteFill,
    overflow: "hidden",
  },
  heroCoverImage: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },

  navBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    zIndex: 3,
  },
  navBarBackground: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
  },
  navIcon: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  navTitle: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  navAvatar: {
    width: 28,
    height: 28,
    borderRadius: 7,
    overflow: "hidden",
  },

  heroContent: {
    paddingHorizontal: 16,
    justifyContent: "flex-end",
    paddingVertical: 12,
    gap: 10,
    zIndex: 2,
  },
  heroInfoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  topicAvatar: {
    width: 44,
    height: 44,
    borderRadius: 10,
    overflow: "hidden",
  },
  heroInfoText: {
    flex: 1,
    gap: 4,
  },
  heroDescription: {
    lineHeight: 18,
  },
  followButton: {
    height: 32,
  },
  fullSize: { width: "100%", height: "100%" },

  tabBar: {
    flex: 1,
    height: TAB_HEIGHT,
    elevation: 0,
    shadowOpacity: 0,
    borderBottomWidth: 0,
  },
  tabStyle: {
    width: "auto",
    minWidth: 48,
  },
  tabButton: {
    height: TAB_HEIGHT,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  tabIndicator: {
    position: "absolute",
    // 与 profile 的 tabIndicator 对齐：离底边 4，不要贴着容器底
    bottom: 4,
    left: 0,
    width: 20,
    height: 4,
    borderRadius: 2,
  },
});
