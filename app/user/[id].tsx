import { api, isAuthRedirectedError } from "@/api";
import type { DtoUserConfigDto } from "@/api";
import type { DtoUserProfileDto } from "@/api/generated";
import backgroundPlaceholder from "@/assets/images/placeholder/background_placeholder.webp";
import CommentCardSkeletonList from "@/components/profile/CommentCardSkeleton";
import CommentsTab from "@/components/profile/CommentsTab";
import FavoritesTab from "@/components/profile/FavoritesTab";
import CollectionsTab from "@/components/profile/CollectionsTab";
import HistoryTab from "@/components/profile/HistoryTab";
import { NativePullToRefreshHeader } from "@/components/profile/NativePullToRefreshHeader";
import PostsTab from "@/components/profile/PostsTab";
import TopicsTab from "@/components/profile/TopicsTab";
import { Avatar } from "@/components/ui/Avatar";
import HugeIcon, { TOPIC_STROKE_WIDTH } from "@/components/ui/HugeIcon";
import ThemedIcon from "@/components/ui/ThemedIcon";
import ThemedText from "@/components/ui/ThemedText";
import CertificationBadge from "@/components/user/CertificationBadge";
import UserActionSheet, {
  type UserActionSheetRef,
} from "@/components/user/UserActionSheet";
import { useTheme } from "@/hooks/useTheme";
import { useToast } from "@/hooks/useToast";
import { isAccountSectionHidden } from "@/lib/accountPrivacy";
import { getImageUrl } from "@/lib/image";
import { useAuthStore } from "@/store/authStore";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import IdCardIcon from "@hugeicons/core-free-icons/IdCardIcon";
import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import Note01Icon from "@hugeicons/core-free-icons/Note01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import UserAdd01Icon from "@hugeicons/core-free-icons/UserAdd01Icon";
import {
  NestedScrollEvent,
  NestedScrollView,
  NestedScrollViewHeader,
} from "@sdcx/nested-scroll";
import { PullToRefresh } from "@sdcx/pull-to-refresh";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import {
  router,
  useFocusEffect,
  useLocalSearchParams,
  useNavigation,
} from "expo-router";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type SetStateAction,
} from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Animated,
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  View,
  ViewStyle,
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
const MIN_REFRESH_VISIBLE_MS = 350;
const COLLAPSED_HERO_EXTRA = 8;

function formatCount(value?: number | null): string {
  if (!value) return "0";
  if (value >= 10000) {
    return `${(value / 10000).toFixed(value >= 100000 ? 0 : 1)}w`;
  }
  return String(value);
}

type UserTabRoute = {
  key: "posts" | "comments" | "favorites" | "topics" | "collections" | "history";
  title: string;
};

type ContentScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;
type UserProfilePreview = Partial<DtoUserProfileDto>;

function parseUserPreview(
  value?: string | string[],
): UserProfilePreview | null {
  const rawValue = Array.isArray(value) ? value[0] : value;
  if (!rawValue) return null;

  try {
    const parsed = JSON.parse(rawValue);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed as UserProfilePreview;
  } catch {
    return null;
  }
}

function getImageRecyclingKey(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

interface FollowActionButtonProps {
  isFollowed?: boolean;
  loading?: boolean;
  style?: ViewStyle;
  disabled?: boolean;
  collapsed?: boolean;
  onPress: () => void;
}

function FollowActionButton({
  isFollowed,
  style,
  loading,
  disabled,
  collapsed = false,
  onPress,
}: FollowActionButtonProps) {
  const { theme } = useTheme();
  const { t } = useTranslation();

  // 配色：- collapsed（深色 hero 胶囊内）：透明底、白色内容，不抢胶囊背景 - 未关注：实心主色底 + 白字 - 已关注：透明底 + 主色描边 + 主色内容
  const fillColor = collapsed || isFollowed ? "transparent" : theme.primary;
  const borderColor = !collapsed && isFollowed ? theme.primary : "transparent";
  const contentColor = collapsed
    ? "#fff"
    : isFollowed
      ? theme.primary
      : "#fff";

  return (
    <Pressable
      hitSlop={8}
      disabled={disabled || loading}
      onPress={onPress}
      style={[
        styles.followButton,
        collapsed ? styles.collapsedFollowButton : styles.sheetFollowButton,
        {
          backgroundColor: fillColor,
          borderColor,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size={16} color={contentColor} />
      ) : (
        <>
          {isFollowed ? (
            <HugeIcon icon={Tick02Icon} size={18} color={contentColor} strokeWidth={TOPIC_STROKE_WIDTH} />
          ) : (
            <HugeIcon icon={UserAdd01Icon} size={18} color={contentColor} />
          )}
          <ThemedText size={12} color={contentColor} fontWeight="600">
            {isFollowed ? t("article.followed") : t("article.follow")}
          </ThemedText>
        </>
      )}
    </Pressable>
  );
}

interface UserDetailsProps {
  profile: UserProfilePreview | null;
  displayName: string;
  description: string;
  stats: { label: string; value: string; onPress?: () => void }[];
  followLoading: boolean;
  onToggleFollow: () => void;
}

function UserDetails({
  profile,
  displayName,
  description,
  stats,
  followLoading,
  onToggleFollow,
}: UserDetailsProps) {
  const { theme, colors } = useTheme();
  const { t } = useTranslation();

  return (
    <View style={styles.profileSheet}>
      <View style={styles.profileHeaderRow}>
        <FollowActionButton
          isFollowed={profile?.is_followed}
          loading={followLoading}
          disabled={!profile?.id}
          onPress={onToggleFollow}
        />
      </View>

      <View style={styles.identityWrap}>
        <View style={styles.nameRow}>
          <ThemedText fontWeight="800" variant="h3">
            {displayName}
          </ThemedText>
          <CertificationBadge
            certification={profile?.certification}
            size={18}
          />
        </View>
        <View style={styles.metaLine}>
          <HugeIcon icon={IdCardIcon} size={16} color={colors.primary} />
          <ThemedText size={12} color={theme.foreground}>
            {t("profilePage.passportId")}
            {/* 同「我的」页：展示 nick_id 的字符串形态，不用 uuid 主键 */}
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
            <ThemedText fontWeight="700" size={18}>{item.value}</ThemedText>
            <ThemedText variant="caption">{item.label}</ThemedText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export default function UserScreen() {
  const { id, user } = useLocalSearchParams<{ id?: string; user?: string }>();
  const userId = Array.isArray(id) ? id[0] : id;
  const { theme } = useTheme();
  const { t } = useTranslation();
  const { showToast } = useToast();
  const insets = useSafeAreaInsets();
  const layout = useWindowDimensions();
  const navigation = useNavigation();
  const currentUserId = useAuthStore((s) => s.profile?.id ?? s.user?.id);

  const headerScrollY = useSharedValue(0);
  const headerAtTop = useSharedValue(true);
  const tabScrollYRef = useRef(0);

  // 头像由滚动阈值回调和下拉回调统一控制，避免两个动画值竞争导致闪烁
  const avatarOpacity = useRef(new Animated.Value(1)).current;
  // 头像当前的可见状态，只在真正切换时下发，避免每帧无意义的 setNativeProps
  const avatarVisibleRef = useRef(true);

  // 下拉距离（px，>=0）。
  const pullDistance = useRef(new Animated.Value(0)).current;
  // 上一次下发的下拉距离，用于丢弃亚像素抖动
  const lastPullDistanceRef = useRef(0);

  // 标记当前是否处于下拉状态，下拉时屏蔽上滑阈值对头像的驱动
  const isPullingRef = useRef(false);

  const tabScrollOffsetsRef = useRef<Record<UserTabRoute["key"], number>>({
    posts: 0,
    comments: 0,
    favorites: 0,
    topics: 0,
    collections: 0,
    history: 0,
  });
  const activeTabKeyRef = useRef<UserTabRoute["key"]>("posts");
  const tabIndexAnim = useRef(new Animated.Value(0)).current;
  const tabViewPositionRef =
    useRef<Animated.AnimatedInterpolation<number> | null>(null);

  const initialProfile = useMemo(() => parseUserPreview(user), [user]);
  const [profileState, setProfileState] = useState<{
    userId?: string;
    profile: UserProfilePreview | null;
  }>(() => ({ userId, profile: initialProfile }));
  const profile =
    profileState.userId === userId ? profileState.profile : initialProfile;
  const setProfile = useCallback(
    (value: SetStateAction<UserProfilePreview | null>) => {
      setProfileState((prev) => {
        const currentProfile =
          prev.userId === userId ? prev.profile : initialProfile;
        const nextProfile =
          typeof value === "function"
            ? (
                value as (
                  prevState: UserProfilePreview | null,
                ) => UserProfilePreview | null
              )(currentProfile)
            : value;
        return { userId, profile: nextProfile };
      });
    },
    [initialProfile, userId],
  );
  const [tabIndex, setTabIndex] = useState(0);
  const refreshingRef = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  // 每个 tab 各存一个刷新信号：下拉只让当前 tab 的 signal 变化，
  // 其它 tab 的 signal 保持原值，它们的 effect 不会因为父组件重渲染而重跑。
  const [tabRefreshSignals, setTabRefreshSignals] = useState<
    Record<UserTabRoute["key"], number>
  >({
    posts: 0,
    comments: 0,
    favorites: 0,
    topics: 0,
    collections: 0,
    history: 0,
  });
  const [viewportHeight, setViewportHeight] = useState(layout.height);
  const [followLoading, setFollowLoading] = useState(false);
  const actionSheetRef = useRef<UserActionSheetRef>(null);
  const [heroAccentColor, setHeroAccentColor] = useState<string>(
    HERO_FALLBACK_COLOR,
  );


  useFocusEffect(
    useCallback(() => {
      navigation.setOptions({ headerShown: false });
    }, [navigation]),
  );

  const refreshUser = useCallback(async () => {
    if (!userId) return;
    const { data } = await api.userControllerFindOne({ id: String(userId) });
    setProfile(data.data ?? null);
  }, [setProfile, userId]);

  useEffect(() => {
    refreshUser().catch(() => {});
  }, [refreshUser]);

  const displayName =
    profile?.nickname || profile?.username || t("profilePage.defaultUser");
  const description =
    profile?.description?.trim() || t("profilePage.defaultBio");
  const background = getImageUrl(profile?.background, "large");
  const cover = background || backgroundPlaceholder;
  const coverRecyclingKey = getImageRecyclingKey(
    cover,
    "background-placeholder",
  );
  const avatarFrameUri =
    profile?.equipped_decorations?.AVATAR_FRAME?.image_url;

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

  const isViewingSelf =
    !!userId && !!currentUserId && String(userId) === String(currentUserId);

  const tabRoutes = useMemo<UserTabRoute[]>(() => {
    const routes: UserTabRoute[] = [
      { key: "posts", title: t("profilePage.tabs.posts") },
    ];

    // 看自己主页永远全显示；看别人主页只按对方的 hide_* 决定要不要出这个 tab。
    // 字段缺失（接口没回 config / 后端 omitempty）= 没开隐藏 = 照常显示。
    const config = profile?.config;
    const hidden = (key: keyof DtoUserConfigDto) =>
      isViewingSelf ? false : Boolean(config?.[key]);

    if (!hidden("hide_comments")) {
      routes.push({ key: "comments", title: t("profilePage.tabs.comments") });
    }
    if (!hidden("hide_favorites")) {
      routes.push({
        key: "favorites",
        title: t("profilePage.tabs.favorites"),
      });
    }
    if (!hidden("hide_tags")) {
      routes.push({ key: "topics", title: t("profilePage.tabs.topics") });
    }
    if (!hidden("hide_collections")) {
      routes.push({
        key: "collections",
        title: t("profilePage.tabs.collections"),
      });
    }
    if (isViewingSelf) {
      routes.push({ key: "history", title: t("profilePage.tabs.history") });
    }

    return routes;
  }, [isViewingSelf, profile?.config, t]);

  const stats = useMemo(
    () => [
      {
        label: t("profilePage.stats.posts"),
        value: formatCount(profile?.article_count),
      },
      {
        label: t("profilePage.stats.following"),
        value: formatCount(profile?.following_count),
        onPress: profile?.id
          ? () =>
              router.push({
                pathname: "/follows/[id]",
                params: {
                  id: String(profile.id),
                  type: "following",
                  hidden: isAccountSectionHidden(
                    profile,
                    "followings",
                    currentUserId,
                  )
                    ? "1"
                    : "0",
                },
              })
          : undefined,
      },
      {
        label: t("profilePage.stats.followers"),
        value: formatCount(profile?.follower_count),
        onPress: profile?.id
          ? () =>
              router.push({
                pathname: "/follows/[id]",
                params: {
                  id: String(profile.id),
                  type: "followers",
                  hidden: isAccountSectionHidden(
                    profile,
                    "followers",
                    currentUserId,
                  )
                    ? "1"
                    : "0",
                },
              })
          : undefined,
      },
      {
        label: t("profilePage.stats.likes"),
        value: formatCount(profile?.likes),
      },
    ],
    [profile, currentUserId, t],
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

  // 保留折叠关注按钮的显隐及占位阈值，不再为此逐帧回到 JS。
  const collapsedActionsStyle = useAnimatedStyle(() => ({
    display: headerScrollY.value >= collapseRange * 0.55 ? "flex" : "none",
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

  // 头像显隐只在真正切换时下发，避免每帧重复 setNativeProps
  const setAvatarVisible = useCallback(
    (visible: boolean) => {
      if (avatarVisibleRef.current === visible) return;
      avatarVisibleRef.current = visible;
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
      await refreshUser();
    } finally {
      // 补足最短展示时长，让刷新出现和收起的节奏与 profile 一致
      const remaining = MIN_REFRESH_VISIBLE_MS - (Date.now() - startedAt);
      if (remaining > 0) {
        await new Promise((resolve) => setTimeout(resolve, remaining));
      }

      refreshingRef.current = false;
      setRefreshing(false);

      // 刷新结束后原生容器不再上报位移，这里把封面收回去
      isPullingRef.current = false;
      lastPullDistanceRef.current = 0;

      Animated.timing(pullDistance, {
        toValue: 0,
        duration: 250,
        useNativeDriver: false,
      }).start();

      // 头像透明度归位(scrollY=0 时应为 1)
      setAvatarVisible(true);
    }
  }, [refreshUser, pullDistance, setAvatarVisible, tabIndex, tabRoutes]);

  const handleTabScroll = useCallback(
    (key: UserTabRoute["key"], event: ContentScrollEvent) => {
      const nextScrollY = Math.max(event.nativeEvent.contentOffset.y, 0);
      tabScrollOffsetsRef.current[key] = nextScrollY;
      if (activeTabKeyRef.current === key) {
        tabScrollYRef.current = nextScrollY;
      }
    },
    [],
  );

  const renderScene = useCallback(
    ({ route }: { route: UserTabRoute }) => {
      if (!userId) return null;

      switch (route.key) {
        case "posts":
          return (
            <PostsTab
              userId={userId}
              refreshSignal={tabRefreshSignals.posts}
              onContentScroll={(event) => handleTabScroll(route.key, event)}
            />
          );
        case "comments":
          return (
            <CommentsTab
              userId={userId}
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
              userId={userId}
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
    [handleRefresh, handleTabScroll, refreshing, tabRefreshSignals, userId],
  );

  const handleTabIndexChange = useCallback((nextIndex: number) => {
    setTabIndex(nextIndex);
  }, []);

  useEffect(() => {
    if (tabIndex >= tabRoutes.length) {
      setTabIndex(Math.max(tabRoutes.length - 1, 0));
    }
  }, [tabIndex, tabRoutes.length]);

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

  // useEvent 接收展开后的原生 payload；onScroll 注册到 header 的原生 ref。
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

  const handleGoBack = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  const handleToggleFollow = useCallback(async () => {
    if (!profile?.id || followLoading) return;
    if (!!currentUserId && String(currentUserId) === String(profile.id)) {
      showToast(t("article.cannotFollowSelf"));
      return;
    }

    const nextFollowed = !profile.is_followed;
    setFollowLoading(true);
    // 字段必须写 DTO 的蛇形名：界面读的是 profile.is_followed，写成驼峰 isFollowed 就没人读，
    // 表现为点了关注按钮不变，要等重新拉一次接口才刷新。
    setProfile((prev) =>
      prev
        ? {
            ...prev,
            is_followed: nextFollowed,
            follower_count: Math.max(
              0,
              (prev.follower_count || 0) + (nextFollowed ? 1 : -1),
            ),
          }
        : prev,
    );

    try {
      if (nextFollowed) {
        await api.userControllerFollow({ id: String(profile.id) });
      } else {
        await api.userControllerUnfollow({ id: String(profile.id) });
      }
    } catch (error) {
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              is_followed: !nextFollowed,
              follower_count: Math.max(
                0,
                (prev.follower_count || 0) + (nextFollowed ? -1 : 1),
              ),
            }
          : prev,
      );
      if (isAuthRedirectedError(error)) return;
    } finally {
      setFollowLoading(false);
    }
  }, [currentUserId, followLoading, profile, setProfile, showToast, t]);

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
          refreshing={refreshing}
          onRefresh={handleRefresh}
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
            <AnimatedNestedScrollViewHeader
              onScroll={handleHeaderScroll}
              stickyHeaderBeginIndex={2}
            >
              <Animated.View style={{ height: heroSpacerHeight }} />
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
                <UserDetails
                  profile={profile}
                  displayName={displayName}
                  description={description}
                  stats={stats}
                  followLoading={followLoading}
                  onToggleFollow={handleToggleFollow}
                />
              </View>
              <View
                style={[
                  styles.stickyTabSurface,
                  { backgroundColor: theme.card },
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
                  scrollEnabled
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

            <View
              style={[
                styles.tabViewWrap,
                { minHeight: tabViewMinHeight, backgroundColor: theme.card },
              ]}
            >
              {profile ? (
                <TabView
                  // 同一个路由切到另一个用户时组件是复用的，tab 内的列表 state 不会自己清，
                  // 按 userId 换 key 让它们整体重挂，避免短暂显示上一个人的内容
                  key={`user-tabs-${String(userId ?? "")}`}
                  style={styles.flex1}
                  navigationState={{ index: tabIndex, routes: tabRoutes }}
                  renderScene={renderScene}
                  renderTabBar={(props) => {
                    tabViewPositionRef.current = props.position;
                    return null;
                  }}
                  renderLazyPlaceholder={() => null}
                  onIndexChange={handleTabIndexChange}
                  initialLayout={{ width: layout.width }}
                  pagerStyle={[
                    styles.tabPager,
                    { minHeight: tabViewMinHeight },
                  ]}
                  swipeEnabled
                  lazy
                />
              ) : (
                <CommentCardSkeletonList count={5} />
              )}
            </View>
          </NestedScrollView>
        </PullToRefresh>
      </View>

      <Animated.View
        pointerEvents="none"
        style={[styles.avatarAbsolute, { opacity: avatarOpacity }]}
      >
        <Avatar
          uri={getImageUrl(profile?.avatar, "large")}
          avatarFrameUri={avatarFrameUri}
          size={80}
          border
          rounded
        />
      </Animated.View>

      <Reanimated.View
        pointerEvents="none"
        style={[styles.hero, heroCollapseStyle]}
      >
        {/* 上滑与下拉分属两层，避免同一原生 view 混用两套动画图。 */}
        <Animated.View
          pointerEvents="none"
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
          <View pointerEvents="none" style={styles.heroImageLayer}>
            {!!cover && (
              <Animated.Image
                source={typeof cover === "string" ? { uri: cover } : cover}
                defaultSource={backgroundPlaceholder}
                fadeDuration={0}
                style={styles.heroCoverImage}
                resizeMode="cover"
              />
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
              style={styles.heroMaskLayer}
            />
          </View>
        </Animated.View>
      </Reanimated.View>

      <View pointerEvents="box-none" style={styles.heroControls}>
        <Animated.View
          pointerEvents="box-none"
          style={[styles.collapsedBar, { paddingTop: insets.top }]}
        >
          <View style={styles.collapsedLeft}>
            <Pressable hitSlop={10} onPress={handleGoBack}>
              <ThemedIcon icon={ArrowLeft01Icon} color="white" size={26} />
            </Pressable>
            <Reanimated.View
              pointerEvents="box-none"
              style={[styles.collapsedIdentity, collapsedHeaderStyle]}
            >
              <Avatar uri={getImageUrl(profile?.avatar, "large") || ""} size={30} />
              <ThemedText
                size={16}
                color="#fff"
                numberOfLines={1}
                style={{ flexShrink: 1 }}
              >
                {displayName}
              </ThemedText>
              <CertificationBadge
                certification={profile?.certification}
                size={14}
              />
            </Reanimated.View>
          </View>

          <View style={styles.collapsedActionCapsule}>
            <Reanimated.View
              pointerEvents="none"
              style={[styles.collapsedActionCapsuleBg, collapsedHeaderStyle]}
            />
            <Reanimated.View
              style={[collapsedHeaderStyle, collapsedActionsStyle]}
            >
              <FollowActionButton
                isFollowed={profile?.is_followed}
                loading={followLoading}
                disabled={!profile?.id}
                collapsed
                onPress={handleToggleFollow}
              />
            </Reanimated.View>
            {!isViewingSelf && (
              <Pressable
                hitSlop={8}
                style={styles.moreButton}
                accessibilityLabel={t("article.moreActions")}
                onPress={() => actionSheetRef.current?.present()}
              >
                <HugeIcon icon={MoreHorizontalIcon} size={20} color="white" />
              </Pressable>
            )}
          </View>
        </Animated.View>
      </View>

      <UserActionSheet
        ref={actionSheetRef}
        title={t("article.moreActions")}
        userId={userId}
        isFollowed={profile?.is_followed}
        peer={{
          nickname: profile?.nickname,
          username: profile?.username,
          avatar: getImageUrl(profile?.avatar, "large"),
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, overflow: "hidden" },
  flex1: { flex: 1 },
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
    bottom: 0,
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
  heroCoverImage: {
    // 尺寸固定，下拉放大交给父级 transform，不再逐帧改 height
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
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
    paddingHorizontal: 10,
    paddingBottom: 10,
    gap: 12,
  },
  collapsedLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  collapsedIdentity: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
  },
  followButton: {
    height: 30,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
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
  profileSheet: {
    paddingHorizontal: 16,
  },
  profileHeaderRow: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "flex-end",
  },
  sheetFollowButton: {
    marginTop: 4,
    height: 32,
    borderWidth: 1,
  },
  collapsedFollowButton: {
    borderWidth: 0,
  },
  moreButton: {
    width: 34,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  collapsedActionCapsule: {
    height: 30,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    overflow: "hidden",
  },
  collapsedActionCapsuleBg: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(14,18,26,0.66)",
  },
  identityWrap: { marginTop: 12, gap: 8 },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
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
