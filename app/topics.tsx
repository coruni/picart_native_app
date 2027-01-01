import { api, isAuthRedirectedError } from "@/api";
import type { DtoTagDto } from "@/api/generated";
import TopicListItem, {
  TopicListItemSkeleton,
} from "@/components/topic/TopicListItem";
import Button from "@/components/ui/Button";
import { ListFooterLoadingComponent } from "@/components/ui/Loading";
import ThemedText from "@/components/ui/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
  FlatList,
  ListRenderItem,
  RefreshControl,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

type TopicListMode = "followed" | "hot";

const PAGE_SIZE = 20;

/**
 * 话题列表页：
 * - mode=followed：我已关注的话题，数据来自 `/tag/followed`（page/limit 分页，meta 带 total_pages）；
 * - mode=hot：热门话题即全部话题列表，数据来自 `/tag`（同样 page/limit 分页）。
 *
 * 两页都复用 TopicListItem，与首页话题区块、个人页话题 tab 保持同一套行样式：
 * - followed：展示箭头，点行进入话题详情；
 * - hot：行尾给关注按钮，关注/取关结果回写到本页列表。
 */
export default function TopicsScreen() {
  const params = useLocalSearchParams<{ mode?: string }>();
  const rawMode = Array.isArray(params.mode) ? params.mode[0] : params.mode;
  const mode: TopicListMode = rawMode === "hot" ? "hot" : "followed";

  const { theme, colors } = useTheme();
  const { t } = useTranslation();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();

  const [topics, setTopics] = useState<DtoTagDto[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const loadingRef = useRef(false);

  useLayoutEffect(() => {
    navigation.setOptions({
      title:
        mode === "hot"
          ? t("topicsPage.hotTitle")
          : t("topicsPage.followedTitle"),
    });
  }, [navigation, t, mode]);

  const fetchPage = useCallback(
    async (nextPage: number, replace: boolean) => {
      if (loadingRef.current) return;
      loadingRef.current = true;
      if (replace) {
        setRefreshing(true);
        setLoadFailed(false);
      } else {
        setLoadingMore(true);
      }

      try {
        const { data } =
          mode === "hot"
            ? await api.tagControllerFindAll({
                page: nextPage,
                limit: PAGE_SIZE,
              })
            : await api.tagControllerGetFollowedTags({
                page: nextPage,
                limit: PAGE_SIZE,
              });
        const list = data.data?.list ?? [];
        const totalPages = data.data?.meta?.total_pages;

        setTopics((prev) => (replace ? list : [...prev, ...list]));
        setPage(nextPage);
        // 没有 meta 时保守收口，避免到底后继续空转请求
        setHasMore(nextPage < (totalPages ?? nextPage));
      } catch (error) {
        if (isAuthRedirectedError(error)) return;
        console.error("TopicsScreen fetchPage:", error);
        if (replace) {
          setTopics([]);
          setLoadFailed(true);
        }
        // 加载更多失败保持 hasMore 不变：滑到底再滚一次就会重试，不误报「已全部加载」
      } finally {
        loadingRef.current = false;
        setInitialLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    },
    [mode],
  );

  useEffect(() => {
    // 与列表其它页面一致：延到下一拍再拉，避免 effect 体内同步 setState
    const task = setTimeout(() => {
      void fetchPage(1, true);
    }, 0);
    return () => clearTimeout(task);
  }, [fetchPage]);

  const handleRefresh = useCallback(() => {
    setHasMore(true);
    void fetchPage(1, true);
  }, [fetchPage]);

  const handleEndReached = useCallback(() => {
    if (loadingRef.current || !hasMore) return;
    void fetchPage(page + 1, false);
  }, [fetchPage, hasMore, page]);

  const handleFollowChange = useCallback((next: DtoTagDto) => {
    setTopics((prev) =>
      prev.map((item) =>
        item.id === next.id
          ? {
              ...item,
              is_followed: next.is_followed,
              follow_count: next.follow_count,
            }
          : item,
      ),
    );
  }, []);

  const renderItem: ListRenderItem<DtoTagDto> = useCallback(
    ({ item }) =>
      mode === "hot" ? (
        <TopicListItem
          topic={item}
          compact
          withDivider
          onFollowChange={handleFollowChange}
        />
      ) : (
        <TopicListItem topic={item} compact withDivider showChevron />
      ),
    [mode, handleFollowChange],
  );

  const emptyText = loadFailed
    ? t("topicsPage.loadFailed")
    : mode === "hot"
      ? t("topicsPage.emptyHot")
      : t("topicsPage.emptyFollowed");

  if (initialLoading) {
    return (
      <SafeAreaView
        style={[styles.container, { backgroundColor: theme.card }]}
        edges={["bottom", "left", "right"]}
      >
        {Array.from({ length: mode === "hot" ? 8 : 6 }).map((_, index) => (
          <TopicListItemSkeleton key={index} compact withDivider />
        ))}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.card }]}
      edges={["bottom", "left", "right"]}
    >
      <FlatList
        data={topics}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderItem}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 16) },
          topics.length === 0 && styles.emptyContent,
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={[colors.primary]}
            progressBackgroundColor={theme.card}
            tintColor={colors.primary}
          />
        }
        onEndReached={handleEndReached}
        onEndReachedThreshold={0.4}
        showsVerticalScrollIndicator={false}
        ListFooterComponent={
          topics.length > 0 ? (
            <ListFooterLoadingComponent
              loading={loadingMore}
              hasMore={hasMore}
            />
          ) : null
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <ThemedText size={14} color={theme.secondary} style={styles.emptyText}>
              {emptyText}
            </ThemedText>
            {loadFailed ? (
              <Button
                size="sm"
                variant="outline"
                tone="primary"
                label={t("topicsPage.retry")}
                onPress={handleRefresh}
              />
            ) : mode === "followed" ? (
              <Button
                size="sm"
                variant="outline"
                tone="primary"
                label={t("topicsPage.exploreHot")}
                onPress={() =>
                  router.replace({
                    pathname: "/topics",
                    params: { mode: "hot" },
                  })
                }
              />
            ) : null}
          </View>
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingTop: 8 },
  emptyContent: { flexGrow: 1 },
  empty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 80,
    gap: 12,
  },
  emptyText: { textAlign: "center", paddingHorizontal: 32 },
});
