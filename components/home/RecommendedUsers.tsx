import { api, isAuthRedirectedError } from "@/api";
import { fetchRecommendedUsers, type RecommendedUser as User } from "@/api/recommendedUsers";
import { Avatar } from "@/components/ui/Avatar";
import Button from "@/components/ui/Button";
import HugeIcon from "@/components/ui/HugeIcon";
import ThemedText from "@/components/ui/ThemedText";
import CertificationBadge from "@/components/user/CertificationBadge";
import { useTheme } from "@/hooks/useTheme";
import { useToast } from "@/hooks/useToast";
import { ensureLoggedInForAction } from "@/lib/authGate";
import { getImageUrl } from "@/lib/image";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import PlusSignIcon from "@hugeicons/core-free-icons/PlusSignIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import backgroundPlaceholder from "@/assets/images/placeholder/background_placeholder.webp";
import AsyncImage from "@/components/ui/AsyncImage";
import { router } from "expo-router";
import { useContext, useEffect, useState } from "react";
import { HomeScrollContext } from "./HomeScrollContext";
import { useTranslation } from "react-i18next";
import { FlatList, Platform, Pressable, StyleSheet, View } from "react-native";
import PagerView from "react-native-pager-view";

const SHOW_PROBABILITY = 0.4;
const AVATAR_SIZE = 52;
const GAP = 8;
const PREVIEW_COUNT = 5;

// 在首页持有本批数据，避免列表回收卡片时重新抽签和请求。
export function useRecommendedUsers(viewerId: string | undefined, refresh: number, enabled: boolean) {
  const [users, setUsers] = useState<User[]>([]);

  useEffect(() => {
    if (!enabled || Math.random() >= SHOW_PROBABILITY) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const candidates = await fetchRecommendedUsers(viewerId, signal);
      if (!signal.aborted) setUsers(candidates);
    }
    // 推荐位为空、限流或加载失败时不影响文章列表。
    void load().catch(() => {});
    return () => controller.abort();
  }, [enabled, refresh, viewerId]);

  return [users, setUsers] as const;
}

type Props = {
  users: User[];
  onChange: (id: string, followed: boolean) => void;
};

// Android 的 NestedScrollableHost 在 ACTION_DOWN 时阻止外层 ViewPager2 抢走首个 MOVE。
function CarouselHost({ children }: { children: React.ReactNode }) {
  const [height, setHeight] = useState(224);
  if (Platform.OS !== "android") return <>{children}</>;
  return (
    <PagerView scrollEnabled={false} style={{ height }}>
      <View collapsable={false}>
        <View onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
          {children}
        </View>
      </View>
    </PagerView>
  );
}

export default function RecommendedUsers({ users, onChange }: Props) {
  const { setPagerSwipeEnabled } = useContext(HomeScrollContext) ?? {};
  useEffect(() => () => setPagerSwipeEnabled?.(true), [setPagerSwipeEnabled]);
  const { theme } = useTheme();
  const { t, i18n } = useTranslation();
  const { showToast } = useToast();
  const [pending, setPending] = useState<string[]>([]);
  const formatter = new Intl.NumberFormat(i18n.language, { notation: "compact" });

  async function toggle(user: User) {
    const { id, is_followed } = user;
    if (pending.includes(id) || !ensureLoggedInForAction()) return;
    setPending((ids) => [...ids, id]);
    try {
      if (is_followed) await api.userControllerUnfollow({ id });
      else await api.userControllerFollow({ id });
      onChange(id, !is_followed);
    } catch (error) {
      if (!isAuthRedirectedError(error)) showToast(t("topic.followFailed"));
    } finally {
      setPending((ids) => ids.filter((value) => value !== id));
    }
  }

  return (
    <View style={[styles.section, { backgroundColor: theme.card, borderColor: theme.border }]}>
      {/* ArticleCard 的底部分隔线下已有 8dp 留白，与头像区的顶部间距一致。 */}
      <View style={styles.header}>
        <ThemedText size={16} fontWeight="600">{t("recommendedUsers.title")}</ThemedText>
        <Pressable
          style={styles.seeMore}
          accessibilityRole="button"
          hitSlop={10}
          onPress={() => router.push("/recommended-users")}
        >
          <ThemedText variant="caption" color={theme.primary}>
            {t("followTopics.seeMore")}
          </ThemedText>
          <HugeIcon icon={ArrowRight01Icon} size={14} color={theme.primary} />
        </Pressable>
      </View>
      <CarouselHost>
        <FlatList
          horizontal
          nestedScrollEnabled
          directionalLockEnabled
          // 快速横滑时，等到 onScrollBeginDrag 才禁用父级翻页已经太晚。
          onTouchStart={() => setPagerSwipeEnabled?.(false)}
          onTouchEnd={(event) => {
            if (!event.nativeEvent.touches.length) setPagerSwipeEnabled?.(true);
          }}
          onTouchCancel={() => setPagerSwipeEnabled?.(true)}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.row}
          data={users.slice(0, PREVIEW_COUNT)}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => {
            const cover = getImageUrl(item.avatar, "large");
            return (
              <View style={[styles.card, { backgroundColor: theme.secondaryBackground }]}>
                <Pressable
                  accessibilityRole="button"
                  style={styles.profile}
                  onPress={() => router.push({ pathname: "/user/[id]", params: { id: item.id } })}
                >
                  <View style={[styles.cover, { backgroundColor: theme.primary + "26" }]}>
                    <AsyncImage
                      source={cover}
                      placeholder={backgroundPlaceholder}
                      errorImage={backgroundPlaceholder}
                      style={StyleSheet.absoluteFill}
                      contentFit="cover"
                      placeholderContentFit="cover"
                    />
                  </View>
                  <Avatar
                    uri={item.avatar}
                    size={AVATAR_SIZE}
                    border
                    avatarFrameUri={item.equipped_decorations?.AVATAR_FRAME?.image_url}
                  />
                  <View style={styles.name}>
                    <ThemedText variant="bodySmall" fontWeight="600" numberOfLines={1} style={{ flexShrink: 1 }}>
                      {item.nickname || item.username}
                    </ThemedText>
                    <CertificationBadge certification={item.certification} size={14} />
                  </View>
                  <ThemedText variant="caption" color={theme.secondary} numberOfLines={1}>
                    {t("recommendedUsers.followers", { total: formatter.format(item.follower_count ?? 0) })}
                  </ThemedText>
                </Pressable>
                <View style={styles.action}>
                  <Button size="sm" shape="pill" fullWidth
                    variant={item.is_followed ? "outline" : "primary"}
                    icon={item.is_followed ? Tick02Icon : PlusSignIcon}
                    label={item.is_followed ? t("followsPage.followed") : t("article.follow")}
                    loading={pending.includes(item.id)}
                    onPress={() => toggle(item)}
                  />
                </View>
              </View>
            );
          }}
        />
      </CarouselHost>
    </View>
  );
}

const styles = StyleSheet.create({
  seeMore: { flexDirection: "row", alignItems: "center", gap: 2, paddingVertical: 2 },
  section: { paddingBottom: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  header: { paddingHorizontal: 16, marginBottom: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  row: { paddingHorizontal: 16, gap: GAP },
  card: { width: 212, borderRadius: 12, overflow: "hidden" },
  profile: { alignItems: "center" },
  cover: { width: "100%", height: 92, marginBottom: -AVATAR_SIZE / 2, overflow: "hidden" },
  name: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 12, marginVertical: 6 },
  action: { padding: 12 },
});
