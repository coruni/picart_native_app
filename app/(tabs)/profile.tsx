import { api } from "@/api";
import type { DtoUserProfileDto } from "@/api/generated";
import backgroundPlaceholder from "@/assets/images/placeholder/background_placeholder.webp";
import ImageCropperSheet, {
  type ImageCropperSheetRef,
} from "@/components/media/ImageCropperSheet";
import CommentsTab from "@/components/profile/CommentsTab";
import FavoritesTab from "@/components/profile/FavoritesTab";
import CollectionsTab from "@/components/profile/CollectionsTab";
import HistoryTab from "@/components/profile/HistoryTab";
import { NativePullToRefreshHeader } from "@/components/profile/NativePullToRefreshHeader";
import PostsTab from "@/components/profile/PostsTab";
import TopicsTab from "@/components/profile/TopicsTab";
import { Avatar } from "@/components/ui/Avatar";
import HugeIcon from "@/components/ui/HugeIcon";
import ThemedText from "@/components/ui/ThemedText";
import CertificationBadge from "@/components/user/CertificationBadge";
import { useTheme } from "@/hooks/useTheme";
import { useToast } from "@/hooks/useToast";
import { getApiErrorMessage } from "@/lib/apiMessage";
import { getImageUrl } from "@/lib/image";
import { uploadAvatarImage } from "@/lib/uploadImage";
import { useAuthStore } from "@/store/authStore";
import BubblesIcon from "@hugeicons/core-free-icons/BubblesIcon";
import IdCardIcon from "@hugeicons/core-free-icons/IdCardIcon";
import Note01Icon from "@hugeicons/core-free-icons/Note01Icon";
import PencilEdit01Icon from "@hugeicons/core-free-icons/PencilEdit01Icon";
import Settings01Icon from "@hugeicons/core-free-icons/Settings01Icon";
import {
  NestedScrollEvent,
  NestedScrollView,
  NestedScrollViewHeader,
} from "@sdcx/nested-scroll";
import { PullToRefresh } from "@sdcx/pull-to-refresh";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Animated,
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import ImageColors, { type ImageColorsResult } from "react-native-image-colors";
import Reanimated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useEvent,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TabBar, TabView } from "react-native-tab-view";

const AnimatedNestedScrollViewHeader =
  Reanimated.createAnimatedComponent(NestedScrollViewHeader);

const HERO_HEIGHT = 208;
const TAB_BAR_HEIGHT = 40;
const CONTENT_TOP_RADIUS = 20;
const HERO_CANVAS_HEIGHT = HERO_HEIGHT + CONTENT_TOP_RADIUS;
const HERO_FALLBACK_COLOR = "#343844";
const COLLAPSED_HERO_EXTRA = 8;
/** 刷新动画最短展示时长：接口过快返回时补足，避免菊花一闪而过 */
const MIN_REFRESH_VISIBLE_MS = 350;

function formatCount(value?: number | null): string {
  if (!value) return "0";
  if (value >= 10000) {
    return `${(value / 10000).toFixed(value >= 100000 ? 0 : 1)}w`;
  }
  return String(value);
}

function getImageRecyclingKey(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

type ProfileTabRoute = {
  key: "posts" | "comments" | "favorites" | "topics" | "collections" | "history";
  title: string;
};

type ContentScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;

interface ProfileDetailsProps {
  profile: DtoUserProfileDto | null;
  displayName: string;
  description: string;
  stats: { label: string; value: string; onPress?: () => void }[];
}

function ProfileDetails({
  profile,
  displayName,
  description,
  stats,
}: ProfileDetailsProps) {
  const { theme, colors } = useTheme();
  const { t } = useTranslation();

  return (
    <View style={styles.profileSheet}>
      <View style={styles.profileHeaderRow}>
        <Pressable
          style={[styles.editButton, { borderColor: theme.primary }]}
          hitSlop={8}
          onPress={() => router.push("/edit-profile")}
        >
          <HugeIcon icon={PencilEdit01Icon} size={18} color={theme.primary} />
          <ThemedText fontWeight="600" color={theme.primary}>
            {t("profilePage.edit")}
          </ThemedText>
        </Pressable>
      </View>

      <View style={styles.identityWrap}>
        <View style={styles.nameRow}>
          <ThemedText fontWeight="800" variant="h3">
            {displayName}
          </ThemedText>
          <CertificationBadge certification={profile?.certification} size={18} />
        </View>
        <View style={styles.metaLine}>
          <HugeIcon icon={IdCardIcon} size={16} color={colors.primary} />
          <ThemedText size={12} color={theme.foreground}>
            {t("profilePage.passportId")}
            {/* 对外展示的是 nick_id（自增号码），不是 uuid 主键；bigint 超 2^53 会丢精度，一律用 str 形态 */}
            {profile?.nick_id_str || "--"}
          </ThemedText>
        </View>
        <View style={styles.metaLine}>
          <HugeIcon icon={Note01Icon} size={16} color={theme.secondary} />
          <ThemedText size={12} color={theme.secondary}>
            {description}
          </ThemedText>
        </View>
      </View>

      <View style={styles.statsRow}>
        {stats.map((item) => (
          <Pressable
            key={item.label}
            style={styles.statItem}
            disabled={!item.onPress}
            onPress={item.onPress}
          >
            <ThemedText fontWeight="700" size={18}>
              {item.value}
            </ThemedText>
            <ThemedText variant="caption">
              {item.label}
            </ThemedText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export default function ProfileScreen() {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const { showToast } = useToast();
  const insets = useSafeAreaInsets();
  const layout = useWindowDimensions();

  const profile = useAuthStore((s) => s.profile);
  const user = useAuthStore((s) => s.user);
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);
  const setProfile = useAuthStore((s) => s.setProfile);
  const displayProfile: DtoUserProfileDto | null = profile ?? user;

  const backgroundCropperRef = useRef<ImageCropperSheetRef>(null);
  // 刚换上、还没被服务端回填的背景图，连带记下它属于哪个账号：
  // tab 页组件常驻，这份 state 不会跟着 profile 一起刷新，只按 state 判断会让新账号看到旧账号的图
  const [localBackground, setLocalBackground] = useState<{
    ownerId?: string;
    uri: string;
  } | null>(null);
  const [uploadingBackground, setUploadingBackground] = useState(false);

  const headerScrollY = useSharedValue(0);
  const headerAtTop = useSharedValue(true);
  const tabScrollYRef = useRef(0);

  // 头像由滚动阈值回调和下拉回调统一控制，避免两个动画值竞争导致闪烁
  const avatarOpacity = useRef(new Animated.Value(1)).current;
  // 头像当前的可见状态，只在真正切换时下发，避免每帧无意义的 setNativeProps
  const avatarVisibleRef = useRef(true);
  const [avatarVisible, setAvatarVisibleState] = useState(true);

  // 下拉距离（px，>=0）。
  const pullDistance = useRef(new Animated.Value(0)).current;
  // 上一次下发的下拉距离，用于丢弃亚像素抖动
  const lastPullDistanceRef = useRef(0);

  // 标记当前是否处于下拉状态，下拉时屏蔽上滑阈值对头像的驱动
  const isPullingRef = useRef(false);

  const tabScrollOffsetsRef = useRef<Record<ProfileTabRoute["key"], number>>({
    posts: 0,
    comments: 0,
    favorites: 0,
    topics: 0,
    collections: 0,
    history: 0,
  });
  const activeTabKeyRef = useRef<ProfileTabRoute["key"]>("posts");
  const refreshingRef = useRef(false);
  const tabIndexAnim = useRef(new Animated.Value(0)).current;
  const tabViewPositionRef =
    useRef<Animated.AnimatedInterpolation<number> | null>(null);

  const [tabIndex, setTabIndex] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  // 每个 tab 各存一个刷新信号：下拉只让当前 tab 的 signal 变化，
  // 其它 tab 的 signal 保持原值，它们的 effect 不会因为父组件重渲染而重跑。
  const [tabRefreshSignals, setTabRefreshSignals] = useState<
    Record<ProfileTabRoute["key"], number>
  >({
    posts: 0,
    comments: 0,
    favorites: 0,
    topics: 0,
    collections: 0,
    history: 0,
  });
  const [viewportHeight, setViewportHeight] = useState(layout.height);
  const [heroAccentColor, setHeroAccentColor] = useState<string>(
    HERO_FALLBACK_COLOR,
  );


  const refreshProfile = useCallback(async () => {
    // 没登录就不要发请求：这个请求只会 401，而 401 会把用户送回登录页，和「我的」页之间来回跳
    if (!useAuthStore.getState().isLoggedIn) return;
    const { data } = await api.userControllerGetProfile();
    if (data.data) setProfile(data.data);
  }, [setProfile]);

  // 退出登录后 Tab 状态可能还停在「我的」上（比如从设置里退出后系统恢复了上次的 tab 栈），这里兜底把用户送回首页。
  useFocusEffect(
    useCallback(() => {
      if (!hasHydrated || isLoggedIn) return;
      router.replace("/");
    }, [hasHydrated, isLoggedIn]),
  );

  const handleBackgroundCrop = useCallback(
    async (uri: string) => {
      setUploadingBackground(true);
      try {
        const uploadedUrl = await uploadAvatarImage(uri);
        if (!displayProfile?.id) return;

        await api.userControllerUpdate({
          id: String(displayProfile.id),
          dtoUpdateUserRequest: {
            background: uploadedUrl,
          },
        });

        setLocalBackground({
          ownerId: String(displayProfile.id),
          uri: uploadedUrl,
        });
        await refreshProfile();
      } catch (error) {
        showToast(getApiErrorMessage(error, t("uploadFailed")));
      } finally {
        setUploadingBackground(false);
      }
    },
    [displayProfile?.id, refreshProfile, showToast, t],
  );

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      refreshProfile()
        .then(() => {
          if (cancelled) return;
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }, [refreshProfile]),
  );

  const displayName =
    displayProfile?.nickname ||
    displayProfile?.username ||
    t("profilePage.defaultUser");
  const description =
    displayProfile?.description?.trim() || t("profilePage.defaultBio");
  const profileOwnerId = displayProfile?.id
    ? String(displayProfile.id)
    : undefined;
  const background =
    (localBackground && localBackground.ownerId === profileOwnerId
      ? localBackground.uri
      : undefined) || getImageUrl(displayProfile?.background, "large");
  const cover = background || backgroundPlaceholder;
  const coverRecyclingKey = getImageRecyclingKey(
    cover,
    "background-placeholder",
  );
  const avatarFrameUri =
    displayProfile?.equipped_decorations?.AVATAR_FRAME?.image_url;

  const heroMinHeight = insets.top + TAB_BAR_HEIGHT + COLLAPSED_HERO_EXTRA;
  const collapseRange = Math.max(HERO_HEIGHT - heroMinHeight, 0);
  const heroSpacerHeight = Math.max(
    HERO_HEIGHT - heroMinHeight - CONTENT_TOP_RADIUS,
    0,
  );
  const heroScrollRange = Math.max(heroSpacerHeight, 1);
  const scrollViewportHeight = Math.max(viewportHeight - heroMinHeight, 1);
  const tabViewMinHeight = Math.max(scrollViewportHeight - TAB_BAR_HEIGHT, 1);

  useEffect(() => {
    let cancelled = false;

    if (!background) {
      setHeroAccentColor(HERO_FALLBACK_COLOR);
      return () => {
        cancelled = true;
      };
    }

    setHeroAccentColor(HERO_FALLBACK_COLOR);

    ImageColors.getColors(background, {
      cache: true,
      key: background,
      fallback: HERO_FALLBACK_COLOR,
    })
      .then((result: ImageColorsResult) => {
        if (cancelled) return;

        const nextColor =
          result.platform === "ios"
            ? (result.background ??
              result.primary ??
              result.secondary ??
              result.detail ??
              HERO_FALLBACK_COLOR)
            : (result.dominant ??
              result.vibrant ??
              result.muted ??
              result.darkMuted ??
              HERO_FALLBACK_COLOR);

        setHeroAccentColor(nextColor || HERO_FALLBACK_COLOR);
      })
      .catch(() => {
        if (!cancelled) {
          setHeroAccentColor(HERO_FALLBACK_COLOR);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [background]);

  const tabRoutes = useMemo<ProfileTabRoute[]>(
    () => [
      { key: "posts", title: t("profilePage.tabs.posts") },
      { key: "comments", title: t("profilePage.tabs.comments") },
      { key: "favorites", title: t("profilePage.tabs.favorites") },
      { key: "topics", title: t("profilePage.tabs.topics") },
      { key: "collections", title: t("profilePage.tabs.collections") },
      { key: "history", title: t("profilePage.tabs.history") },
    ],
    [t],
  );

  const stats = useMemo(
    () => [
      {
        label: t("profilePage.stats.posts"),
        value: formatCount(displayProfile?.article_count),
      },
      {
        label: t("profilePage.stats.following"),
        value: formatCount(displayProfile?.following_count),
        onPress: displayProfile?.id
          ? () =>
              router.push({
                pathname: "/follows/[id]",
                params: { id: String(displayProfile.id), type: "following" },
              })
          : undefined,
      },
      {
        label: t("profilePage.stats.followers"),
        value: formatCount(displayProfile?.follower_count),
        onPress: displayProfile?.id
          ? () =>
              router.push({
                pathname: "/follows/[id]",
                params: { id: String(displayProfile.id), type: "followers" },
              })
          : undefined,
      },
      {
        label: t("profilePage.stats.points"),
        value: formatCount(displayProfile?.points),
      },
    ],
    [displayProfile, t],
  );

  const heroCollapseStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY: interpolate(
          headerScrollY.value,
          [0, heroScrollRange],
          [0, -heroSpacerHeight],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  const heroContentStyle = useAnimatedStyle(() => ({
    opacity:
      collapseRange > 0
        ? interpolate(
            headerScrollY.value,
            [0, collapseRange * 0.4],
            [1, 0],
            Extrapolation.CLAMP,
          )
        : headerScrollY.value <= 0
          ? 1
          : 0,
  }));

  const heroBlurStyle = useAnimatedStyle(() => ({
    opacity:
      collapseRange > 0
        ? interpolate(
            headerScrollY.value,
            [0, collapseRange * 0.85],
            [0, 1],
            Extrapolation.CLAMP,
          )
        : headerScrollY.value <= 0
          ? 0
          : 1,
  }));

  const heroMaskColors = useMemo<readonly [string, string, string]>(
    () => ["rgba(0,0,0,0.48)", "rgba(0,0,0,0.24)", "rgba(0,0,0,0)"],
    [],
  );

  // 下拉位移 -> transform。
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
        outputRange: [1, 1 + 1 / HERO_CANVAS_HEIGHT],
        extrapolate: "extend",
      }),
    [pullDistance],
  );

  const collapsedHeaderStyle = useAnimatedStyle(() => ({
    opacity:
      collapseRange > 0
        ? interpolate(
            headerScrollY.value,
            [collapseRange * 0.35, collapseRange * 0.75],
            [0, 1],
            Extrapolation.CLAMP,
          )
        : headerScrollY.value <= 0
          ? 0
          : 1,
  }));

  // 头像显隐只在真正切换时下发，避免每帧重复 setNativeProps
  const setAvatarVisible = useCallback(
    (visible: boolean) => {
      if (avatarVisibleRef.current === visible) return;
      avatarVisibleRef.current = visible;
      setAvatarVisibleState(visible);
      avatarOpacity.setValue(visible ? 1 : 0);
    },
    [avatarOpacity],
  );

  const handleRefresh = useCallback(async () => {
    if (refreshingRef.current) return;

    refreshingRef.current = true;
    setRefreshing(true);
    // 只刷新当前 tab：各 tab 的 signal 分开存，其它 tab 的值不动，挂在上面的 effect 就不会跟着触发
    const activeKey = tabRoutes[tabIndex]?.key ?? "posts";
    setTabRefreshSignals((prev) => ({
      ...prev,
      [activeKey]: (prev[activeKey] ?? 0) + 1,
    }));

    const startedAt = Date.now();
    try {
      await refreshProfile();
    } catch {
      // 刷新失败时保留缓存的资料，不清空页面
    }

    // 补足最短展示时长，让原生菊花的出现/收起有稳定节奏
    const remaining = MIN_REFRESH_VISIBLE_MS - (Date.now() - startedAt);
    if (remaining > 0) {
      await new Promise((resolve) => setTimeout(resolve, remaining));
    }

    refreshingRef.current = false;
    setRefreshing(false);
    isPullingRef.current = false;
    lastPullDistanceRef.current = 0;

    // 刷新结束后原生容器回弹期间不再上报 offset，这里把下拉位移收回去
    Animated.timing(pullDistance, {
      toValue: 0,
      duration: 250,
      useNativeDriver: false,
    }).start();

    // 头像透明度归位(scrollY=0 时应为 1)
    setAvatarVisible(true);
  }, [refreshProfile, pullDistance, setAvatarVisible, tabIndex, tabRoutes]);

  const handleTabScroll = useCallback(
    (key: ProfileTabRoute["key"], event: ContentScrollEvent) => {
      const nextScrollY = Math.max(event.nativeEvent.contentOffset.y, 0);
      tabScrollOffsetsRef.current[key] = nextScrollY;
      if (activeTabKeyRef.current === key) {
        tabScrollYRef.current = nextScrollY;
      }
    },
    [],
  );

  const renderScene = useCallback(
    ({ route }: { route: ProfileTabRoute }) => {
      switch (route.key) {
        case "posts":
          return (
            <PostsTab
              refreshSignal={tabRefreshSignals.posts}
              onContentScroll={(event) => handleTabScroll(route.key, event)}
            />
          );
        case "comments":
          return (
            <CommentsTab
              refreshSignal={tabRefreshSignals.comments}
              onContentScroll={(event) => handleTabScroll(route.key, event)}
            />
          );
        case "favorites":
          return (
            <FavoritesTab
              refreshSignal={tabRefreshSignals.favorites}
              onContentScroll={(event) => handleTabScroll(route.key, event)}
            />
          );
        case "topics":
          return (
            <TopicsTab
              refreshSignal={tabRefreshSignals.topics}
              onContentScroll={(event) => handleTabScroll(route.key, event)}
            />
          );
        case "collections":
          return (
            <CollectionsTab
              refreshSignal={tabRefreshSignals.collections}
              onContentScroll={(event) => handleTabScroll(route.key, event)}
            />
          );
        case "history":
          return (
            <HistoryTab
              refreshSignal={tabRefreshSignals.history}
              onContentScroll={(event) => handleTabScroll(route.key, event)}
            />
          );
        default:
          return null;
      }
    },
    [handleTabScroll, tabRefreshSignals],
  );

  const handleTabIndexChange = useCallback((nextIndex: number) => {
    setTabIndex(nextIndex);
  }, []);

  useEffect(() => {
    const activeKey = tabRoutes[tabIndex]?.key ?? "posts";
    activeTabKeyRef.current = activeKey;
    tabScrollYRef.current = tabScrollOffsetsRef.current[activeKey] ?? 0;

    Animated.spring(tabIndexAnim, {
      toValue: tabIndex,
      useNativeDriver: true,
      tension: 300,
      friction: 30,
    }).start();
  }, [tabIndex, tabIndexAnim, tabRoutes]);

  const handleHeaderAtTopChanged = useCallback(
    (atTop: boolean) => {
      if (!isPullingRef.current) {
        setAvatarVisible(atTop);
      }
    },
    [setAvatarVisible],
  );

  // useEvent 接收展开后的原生 payload；onScroll 由 Reanimated 注册到 header 的原生 ref。
  const handleHeaderScroll = useEvent<NestedScrollEvent>(
    (event) => {
      "worklet";
      const nextScrollY = Math.max(event.contentOffset.y, 0);
      headerScrollY.set(nextScrollY);
      const atTop = nextScrollY <= 0;
      if (headerAtTop.value !== atTop) {
        headerAtTop.set(atTop);
        // 连续视觉留在 UI 线程，仅跨越头像显隐阈值时通知 JS。
        runOnJS(handleHeaderAtTopChanged)(atTop);
      }
    },
    ["onScroll"],
  );

  const handlePullOffsetChanged = useCallback(
    (offset: number) => {
      // 原生给的是「已下拉距离」，库回调里取了负号；< 0.5px 视为回弹到位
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

      // 下拉时直接隐藏头像，回弹时直接显示（无过渡）
      setAvatarVisible(!pulling);
    },
    [pullDistance, setAvatarVisible],
  );

  const handleRootLayout = useCallback((event: LayoutChangeEvent) => {
    setViewportHeight(event.nativeEvent.layout.height);
  }, []);

  const handleOpenSettings = useCallback(() => {
    router.push("/settings");
  }, []);

  const handleOpenDecoration = useCallback(() => {
    router.push("/settings/decoration");
  }, []);

  const handleOpenBackgroundCropper = useCallback(() => {
    if (uploadingBackground) return;
    backgroundCropperRef.current?.present();
  }, [uploadingBackground]);

  return (
    <View
      style={[styles.container, { backgroundColor: theme.secondaryBackground }]}
      onLayout={handleRootLayout}
    >
      <View
        style={[
          styles.scrollShell,
          {
            top: heroMinHeight,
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
            contentContainerStyle={styles.nestedContent}
          >
            <AnimatedNestedScrollViewHeader
              onScroll={handleHeaderScroll}
              stickyHeaderBeginIndex={2}
            >
              {/* 这块透明占位就是封面在滚动区内露出的那一段，盖上同样尺寸的命中区，点击才和看到的位置对上。 */}
              <Pressable
                style={{ height: heroSpacerHeight }}
                onPress={handleOpenBackgroundCropper}
                disabled={uploadingBackground}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              />
              <View
                style={[
                  styles.profileSurface,
                  {
                    backgroundColor: theme.card,
                    borderTopLeftRadius: CONTENT_TOP_RADIUS,
                    borderTopRightRadius: CONTENT_TOP_RADIUS,
                  },
                ]}
              >
                <ProfileDetails
                  profile={displayProfile}
                  displayName={displayName}
                  description={description}
                  stats={stats}
                />
              </View>
              <View
                style={[
                  styles.stickyTabSurface,
                  {
                    backgroundColor: theme.card,
                  },
                ]}
              >
                <TabBar
                  navigationState={{ index: tabIndex, routes: tabRoutes }}
                  position={
                    (tabViewPositionRef.current ??
                      tabIndexAnim) as Animated.AnimatedInterpolation<number>
                  }
                  onTabPress={({ route }) => {
                    const idx = tabRoutes.findIndex((r) => r.key === route.key);
                    if (idx !== -1) handleTabIndexChange(idx);
                  }}
                  jumpTo={(key) => {
                    const idx = tabRoutes.findIndex((r) => r.key === key);
                    if (idx !== -1) handleTabIndexChange(idx);
                  }}
                  layout={{ width: layout.width, height: TAB_BAR_HEIGHT }}
                  style={[
                    styles.tabBar,
                    {
                      backgroundColor: theme.card,
                      borderBottomColor: theme.border,
                    },
                  ]}
                  scrollEnabled
                  tabStyle={styles.tabStyle}
                  renderIndicator={({ getTabWidth }) => {
                    const inputRange = tabRoutes.map((_, i) => i);
                    const outputRange = inputRange.map((i) => {
                      let offset = 0;
                      for (let j = 0; j < i; j++) offset += getTabWidth(j);
                      return offset + getTabWidth(i) / 2 - 10;
                    });
                    const pos = tabViewPositionRef.current ?? tabIndexAnim;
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
                    const routeIndex = tabRoutes.findIndex(
                      (r) => r.key === route.key,
                    );
                    const isFocused = tabIndex === routeIndex;
                    return (
                      <Pressable
                        key={route.key}
                        onLayout={onLayout}
                        onPress={onPress}
                        style={styles.tabItem}
                      >
                        <Animated.Text
                          style={[
                            styles.tabLabel,
                            {
                              color: isFocused
                                ? theme.primary
                                : theme.secondary,
                            },
                          ]}
                        >
                          {route.title}
                        </Animated.Text>
                      </Pressable>
                    );
                  }}
                />
              </View>
            </AnimatedNestedScrollViewHeader>

            {/* TabView - 使用 flex: 1 填满剩余空间 */}
            <View
              style={[
                styles.tabViewWrap,
                { minHeight: tabViewMinHeight, backgroundColor: theme.card },
              ]}
            >
              <TabView
                // 换号后整组 tab 重挂：收藏、历史这些列表的 state 是组件内的，
                // 不重挂就会一直显示上一个账号的数据
                key={`profile-tabs-${profileOwnerId ?? "guest"}`}
                style={styles.flex1}
                navigationState={{ index: tabIndex, routes: tabRoutes }}
                renderScene={renderScene}
                renderTabBar={(props) => {
                  tabViewPositionRef.current = props.position;
                  return null;
                }}
                renderLazyPlaceholder={() => null}
                onIndexChange={handleTabIndexChange}
                initialLayout={{
                  width: layout.width,
                }}
                pagerStyle={[styles.tabPager, { minHeight: tabViewMinHeight }]}
                swipeEnabled
                lazy
              />
            </View>
          </NestedScrollView>
        </PullToRefresh>
      </View>

      
      {/* 单一 avatarOpacity 控制，上滑和下拉共用，无竞争无闪烁 */}
      <Animated.View
        // 可见时拦住背景点击，隐藏后不能留一块透明命中区。
        pointerEvents={avatarVisible ? "box-only" : "none"}
        onStartShouldSetResponder={() => true}
        style={[styles.avatarAbsolute, { opacity: avatarOpacity }]}
      >
        <Avatar
          uri={getImageUrl(displayProfile?.avatar, "large")}
          avatarFrameUri={avatarFrameUri}
          size={80}
          border
          rounded
        />
      </Animated.View>

      
      {/* 因为不碰 height，整个下拉过程没有布局、也没有图片重绘。 */}
      <Reanimated.View
        pointerEvents="box-none"
        style={[styles.hero, heroCollapseStyle]}
      >
        {/* 上滑与下拉分属两层，避免同一原生 view 混用两套动画图。 */}
        <Animated.View
          pointerEvents="box-none"
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: heroAccentColor,
              transform: [
                { translateY: heroPullTranslateY },
                { scale: heroPullScale },
              ],
            },
          ]}
        >
          <Animated.View pointerEvents="box-none" style={styles.heroImageLayer}>
            {!!cover && (
              <Pressable
                style={styles.heroCoverPressable}
                onPress={handleOpenBackgroundCropper}
                disabled={uploadingBackground}
                accessibilityRole="button"
                accessibilityLabel={t("profilePage.changeBackground")}
              >
                <Animated.Image
                  source={typeof cover === "string" ? { uri: cover } : cover}
                  defaultSource={backgroundPlaceholder}
                  fadeDuration={0}
                  style={StyleSheet.absoluteFill}
                  resizeMode="cover"
                />
              </Pressable>
            )}
            {!!cover ? (
              <Reanimated.View
                pointerEvents="none"
                style={[styles.heroBlurLayer, heroBlurStyle]}
              >
                <Image
                  source={cover}
                  style={styles.heroBlurCoverImage}
                  contentFit="cover"
                  transition={0}
                  blurRadius={24}
                  cachePolicy="memory-disk"
                  recyclingKey={`blur:${coverRecyclingKey}`}
                />
              </Reanimated.View>
            ) : null}
            <LinearGradient
              pointerEvents="none"
              colors={heroMaskColors}
              locations={[0, 0.56, 1]}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={[styles.heroMaskLayer, { pointerEvents: "none" }]}
            />
          </Animated.View>
        </Animated.View>
      </Reanimated.View>

      <View pointerEvents="box-none" style={styles.heroControls}>
        {/* 折叠态顶栏：小头像 + 名字 + 操作按钮，与大头像交叉淡入 */}
        <Animated.View
          pointerEvents="box-none"
          style={[styles.collapsedBar, { paddingTop: insets.top }]}
        >
          <Reanimated.View
            pointerEvents="box-none"
            style={[
              { flexDirection: "row", alignItems: "center", gap: 8 },
              collapsedHeaderStyle,
            ]}
          >
            <Avatar uri={getImageUrl(displayProfile?.avatar, "large") || ""} size={30} />
            <ThemedText
              size={16}
              color="#fff"
              numberOfLines={1}
              style={{ flexShrink: 1 }}
            >
              {displayName}
            </ThemedText>
            <CertificationBadge
              certification={displayProfile?.certification}
              size={14}
            />
          </Reanimated.View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Reanimated.View style={heroContentStyle}>
              <Pressable
                hitSlop={8}
                style={{ padding: 8 }}
                onPress={handleOpenDecoration}
                accessibilityRole="button"
                accessibilityLabel={t("decorationPage.title")}
              >
                <HugeIcon icon={BubblesIcon} size={20} color="white" />
              </Pressable>
            </Reanimated.View>
            <Pressable
              hitSlop={8}
              style={{ padding: 4, borderRadius: 999, overflow: "hidden" }}
              onPress={handleOpenSettings}
            >
              <Reanimated.View
                style={[
                  StyleSheet.absoluteFill,
                  { backgroundColor: "rgba(0,0,0,0.6)" },
                  collapsedHeaderStyle,
                ]}
              />
              <HugeIcon icon={Settings01Icon} size={20} color="white" />
            </Pressable>
          </View>
        </Animated.View>
      </View>

      {/* 背景图裁剪器 */}
      <ImageCropperSheet
        ref={backgroundCropperRef}
        mode="banner"
        bannerSize={{ width: 1600, height: 900 }}
        shape="rect"
        onCrop={handleBackgroundCrop}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, overflow: "hidden" },
  flex1: { flex: 1 },

  loadingWrap: { paddingVertical: 24 },

  scrollShell: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    overflow: "hidden",
    zIndex: 2,
  },
  scrollLayer: {
    flex: 1,
  },
  nestedContent: {
    flexGrow: 1,
  },

  hero: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: HERO_CANVAS_HEIGHT,
    zIndex: 0,
    // 不裁切：下拉时整层靠 transform 等比放大，子视图本来就刚好铺满，裁切只会让 GPU 多走一遍离屏合成
    overflow: "visible",
  },
  heroImageLayer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: HERO_CANVAS_HEIGHT,
    overflow: "visible",
    zIndex: 0,
  },
  heroMaskLayer: {
    ...StyleSheet.absoluteFill,
  },
  heroBlurLayer: {
    ...StyleSheet.absoluteFill,
    overflow: "hidden",
  },
  heroBlurCoverImage: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  heroControls: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 4,
  },
  collapsedBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 12,
  },
  avatarAbsolute: {
    position: "absolute",
    top: HERO_HEIGHT - CONTENT_TOP_RADIUS - 40,
    left: 24,
    zIndex: 3,
  },
  profileSurface: {
    overflow: "hidden",
  },
  heroCoverPressable: {
    // 命中区跟 hero 同尺寸，下拉放大时由父级 transform 一起放大
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  profileSheet: { paddingHorizontal: 16 },
  profileHeaderRow: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "flex-end",
  },
  editButton: {
    marginTop: 4,
    height: 32,
    borderWidth: 1,
    borderRadius: 22,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  identityWrap: { marginTop: 12, gap: 8 },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  levelBadge: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  metaLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  statsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 20,
  },
  statItem: { flex: 1, alignItems: "center", gap: 4 },

  tabViewWrap: {
    flexGrow: 1,
  },
  tabPager: {
    flex: 1,
  },

  stickyTabSurface: {
    overflow: "hidden",
  },

  tabBar: {
    elevation: 0,
    shadowOpacity: 0,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginHorizontal: 4,
  },
  tabStyle: {
    width: "auto",
    minWidth: 60,
  },
  tabItem: {
    paddingHorizontal: 12,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  tabLabel: {
    fontWeight: "600",
  },
  tabIndicator: {
    position: "absolute",
    bottom: 4,
    left: 0,
    width: 20,
    height: 4,
    borderRadius: 2,
  },
});
