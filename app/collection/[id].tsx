import { api } from "@/api";
import type { DtoCollectionDto } from "@/api/generated";
import { CollectionArticleList } from "@/components/profile/CollectionsTab";
import AsyncImage from "@/components/ui/AsyncImage";
import Button from "@/components/ui/Button";
import ThemedText from "@/components/ui/ThemedText";
import ThemedIcon from "@/components/ui/ThemedIcon";
import { useTheme } from "@/hooks/useTheme";
import { getImageUrl } from "@/lib/image";
import { formatDateYMD } from "@/lib/time";
import { useAuthStore } from "@/store/authStore";
import PencilEdit02Icon from "@hugeicons/core-free-icons/PencilEdit02Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import { LinearGradient } from "expo-linear-gradient";
import {
  Stack,
  router,
  useFocusEffect,
  useLocalSearchParams,
} from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Animated,
  Pressable,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

const HERO_HEIGHT = 248;
const AVATAR_SIZE = 56;
const NAV_BAR_HEIGHT = 46; // navIcon(40) + 顶部留白(6)
const CONTENT_TOP_RADIUS = 20;

/**
 * 只比较「会影响这一屏渲染」的字段。
 * 回到页面时接口会重新返回一份新对象（关注数、文章数可能变了），
 * 如果直接 setCollection，封面会跟着重渲染，已加载好的图会闪一下。
 */
function isSameCollectionForRender(
  a: DtoCollectionDto,
  b: DtoCollectionDto,
): boolean {
  const imageKey = (value: DtoCollectionDto["cover"]) => getImageUrl(value, "large") ?? "";
  return (
    String(a.id) === String(b.id) &&
    a.name === b.name &&
    a.description === b.description &&
    a.is_public === b.is_public &&
    imageKey(a.cover) === imageKey(b.cover) &&
    imageKey(a.avatar) === imageKey(b.avatar) &&
    a.item_count === b.item_count &&
    a.views === b.views
  );
}

export default function CollectionScreen() {
  const { id, data } = useLocalSearchParams<{ id: string; data?: string }>();
  const { theme, colors } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const viewerId = useAuthStore((s) => s.user?.id);

  // 列表已经把合集带进来了，先用它渲染，别等详情接口回来才出内容
  const prefilled = useMemo<DtoCollectionDto | null>(() => {
    if (!data) return null;
    try {
      return JSON.parse(data) as DtoCollectionDto;
    } catch {
      return null;
    }
  }, [data]);

  const [collection, setCollection] = useState<DtoCollectionDto | null>(prefilled);
  const [failed, setFailed] = useState(false);
  // Animated.Value 是不可变对象，用 state 惰性持有，别放 ref（渲染期读 ref 会被规则拦）
  const [scrollY] = useState(() => new Animated.Value(0));

  const loadCollection = useCallback(async () => {
    try {
      const { data: res } = await api.collectionControllerFindOne({ id });
      if (!res.data) {
        setFailed(true);
        return;
      }
      // 每次回到这个页面都会重新拉一次（关注数、文章数可能变了），
      // 但封面和名字这些不变的话不该整页重渲染——那会让已加载的封面重新走一遍加载。
      setCollection((prev) =>
        prev && isSameCollectionForRender(prev, res.data!) ? prev : res.data!,
      );
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void loadCollection();
    }, [loadCollection]),
  );

  const heroMinHeight = insets.top + NAV_BAR_HEIGHT;
  // 折叠距离：内容层从“背景底部之上一个圆角”一路顶到导航栏高度，和 profile 收起来只剩一条顶栏一致
  const collapseDistance = Math.max(HERO_HEIGHT - CONTENT_TOP_RADIUS - heroMinHeight, 1);

  const shellTop = scrollY.interpolate({
    inputRange: [0, collapseDistance],
    outputRange: [HERO_HEIGHT - CONTENT_TOP_RADIUS, heroMinHeight],
    extrapolate: "clamp",
  });
  const heroContentOpacity = scrollY.interpolate({
    inputRange: [0, collapseDistance * 0.6],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });
  const collapsedHeaderOpacity = scrollY.interpolate({
    inputRange: [collapseDistance * 0.45, collapseDistance * 0.9],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });

  const cover =
    getImageUrl(collection?.cover, "large") ??
    getImageUrl(collection?.avatar, "large") ??
    "";
  const name = collection?.name || t("collectionPage.untitled");
  const avatarUrl = getImageUrl(collection?.avatar, "large") ?? cover;
  // source 用 memo 固定住：字面量对象每次 render 都是新引用，expo-image 会当成换图重新解析，
  // 已加载好的封面就会闪一下。依赖只用 url 字符串，值不变引用就不变。
  const coverSource = useMemo(() => (cover ? { uri: cover } : null), [cover]);
  const avatarSource = useMemo(
    () => (avatarUrl ? { uri: avatarUrl } : null),
    [avatarUrl],
  );
  const isOwner =
    !!viewerId &&
    !!collection?.user_id &&
    String(viewerId) === String(collection.user_id);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollY.setValue(Math.max(event.nativeEvent.contentOffset.y, 0));
    },
    [scrollY],
  );

  if (!collection) {
    return (
      <SafeAreaView
        edges={["bottom"]}
        style={{ flex: 1, backgroundColor: theme.card }}
      >
        <Stack.Screen
          options={{ headerShown: true, title: t("collectionPage.untitled") }}
        />
        <View style={styles.center}>
          {failed ? (
            <>
              <ThemedText color={theme.secondary}>
                {t("collectionPage.loadFailed")}
              </ThemedText>
              <Button
                label={t("collectionPage.retry")}
                onPress={() => {
                  setFailed(false);
                  void loadCollection();
                }}
              />
            </>
          ) : (
            <ThemedText color={theme.secondary}>
              {t("collectionPage.loading")}
            </ThemedText>
          )}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.background }]}
      edges={["left", "right", "bottom"]}
    >
      <Stack.Screen options={{ headerShown: false }} />

      {/* 内容层：随上滑整体上移盖住背景，拱形圆角靠 overflow 遮罩裁出来 */}
      <Animated.View
        style={[
          styles.contentShell,
          {
            top: shellTop,
            backgroundColor: theme.card,
            borderTopLeftRadius: CONTENT_TOP_RADIUS,
            borderTopRightRadius: CONTENT_TOP_RADIUS,
          },
        ]}
      >
        <CollectionArticleList
          key={collection.id}
          collection={collection}
          onScroll={handleScroll}
          header={<View style={{ height: CONTENT_TOP_RADIUS }} />}
        />
      </Animated.View>

      {/* 封面浮层：合集信息直接压在模糊背景上 */}
      <Animated.View
        pointerEvents="box-none"
        style={[styles.hero, { backgroundColor: theme.secondaryBackground }]}
      >
        <View pointerEvents="none" style={styles.heroImageLayer}>
          {!!coverSource && (
            <AsyncImage
              source={coverSource}
              style={styles.heroCoverImage}
              contentFit="cover"
              showLoading={false}
              transition={0}
              blurRadius={20}
              cachePolicy="memory-disk"
            />
          )}
          <Animated.View
            pointerEvents="none"
            style={[styles.heroMaskLayer, { opacity: heroContentOpacity }]}
          >
            <LinearGradient
              colors={["rgba(0,0,0,0.18)", "rgba(0,0,0,0.58)"]}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        </View>

        <Animated.View
          pointerEvents="none"
          style={[styles.heroInfo, { opacity: heroContentOpacity }]}
        >
          <View style={styles.infoRow}>
            <View style={styles.avatarStack}>
              <View style={[styles.stackLayer, styles.stackFar]} />
              <View style={[styles.stackLayer, styles.stackNear]} />
              <View style={[styles.stackFront, { backgroundColor: theme.secondaryBackground }]}>
                {!!avatarSource && (
                  <AsyncImage
                    source={avatarSource}
                    style={styles.fullSize}
                    contentFit="cover"
                    transition={0}
                    cachePolicy="memory-disk"
                  />
                )}
              </View>
            </View>
            <View style={styles.infoText}>
              <ThemedText size={20} fontWeight="700" color="white" numberOfLines={1}>
                {name}
              </ThemedText>
              <ThemedText size={12} color="rgba(255,255,255,0.82)" numberOfLines={1}>
                {t("collectionPage.stats", {
                  views: collection.views ?? 0,
                  count: collection.item_count ?? 0,
                  date: formatDateYMD(collection.updated_at).slice(5) || "--",
                })}
              </ThemedText>
            </View>
          </View>
          {!!collection.description && (
            <ThemedText size={13} color="rgba(255,255,255,0.78)" numberOfLines={2}>
              {collection.description}
            </ThemedText>
          )}
        </Animated.View>

        <View
          pointerEvents="box-none"
          style={[styles.navBar, { height: heroMinHeight, paddingTop: insets.top }]}
        >
          <Animated.View
            pointerEvents="none"
            style={[
              styles.navBarBackground,
              {
                height: heroMinHeight,
                backgroundColor: colors.primary,
                opacity: collapsedHeaderOpacity,
              },
            ]}
          />
          <Pressable onPress={() => router.back()} hitSlop={10} style={styles.navBack}>
            <ThemedIcon variant="default" color="#fff" icon={ArrowLeft01Icon} size={28} />
          </Pressable>
          <Animated.View
            pointerEvents="none"
            style={[styles.navTitle, { opacity: collapsedHeaderOpacity }]}
          >
            <ThemedText size={16} fontWeight="700" color="white" numberOfLines={1}>
              {name}
            </ThemedText>
          </Animated.View>
          {isOwner ? (
            <Pressable
              onPress={() => router.push({ pathname: "/collection/edit", params: { id } })}
              hitSlop={10}
              style={styles.navAction}
            >
              <ThemedIcon variant="default" color="#fff" icon={PencilEdit02Icon} size={24} />
            </Pressable>
          ) : (
            <View style={styles.navAction} />
          )}
        </View>
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  fullSize: { width: "100%", height: "100%" },

  contentShell: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    overflow: "hidden",
    zIndex: 2,
  },
  // 压在图上的信息块，底边留给拱形圆角，别被内容层裁掉
  heroInfo: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: CONTENT_TOP_RADIUS + 14,
    gap: 10,
  },
  infoRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  // 头像同样向上堆叠：两层半透明白板逐层收窄，只露出上方一点边缘
  avatarStack: { width: AVATAR_SIZE, height: AVATAR_SIZE + 12 },
  stackLayer: { position: "absolute", borderRadius: 10 },
  stackFar: { left: 8, top: 0, width: AVATAR_SIZE - 16, height: AVATAR_SIZE - 16, backgroundColor: "rgba(255,255,255,0.14)" },
  stackNear: { left: 4, top: 4, width: AVATAR_SIZE - 8, height: AVATAR_SIZE - 8, backgroundColor: "rgba(255,255,255,0.24)" },
  stackFront: { position: "absolute", top: 12, left: 0, width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: 10, overflow: "hidden" },
  infoText: { flex: 1, gap: 4 },

  hero: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: HERO_HEIGHT,
    overflow: "hidden",
    zIndex: 1,
  },
  heroImageLayer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: HERO_HEIGHT,
    overflow: "hidden",
    zIndex: 0,
  },
  heroCoverImage: { position: "absolute", top: 0, left: 0, right: 0, height: HERO_HEIGHT },
  heroMaskLayer: { ...StyleSheet.absoluteFill },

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
  navBarBackground: { position: "absolute", top: 0, left: 0, right: 0 },
  // 命中区尺寸对齐全局导航栏的返回按钮（28×28，左移 6 抵掉内边距）
  navBack: { width: 28, height: 28, alignItems: "center", justifyContent: "center", marginLeft: -6 },
  navAction: { width: 28, height: 28, alignItems: "center", justifyContent: "center" },
  navTitle: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
});
