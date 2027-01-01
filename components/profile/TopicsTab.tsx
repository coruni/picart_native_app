import { api } from "@/api";
import type { DtoTagDto } from "@/api/generated";
import TopicListItem, {
    TopicListItemSkeleton,
} from "@/components/topic/TopicListItem";
import Button from "@/components/ui/Button";
import { ListFooterLoadingComponent } from "@/components/ui/Loading";
import ThemedText from "@/components/ui/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { useAuthStore } from "@/store/authStore";
import FireIcon from "@hugeicons/core-free-icons/FireIcon";
import { router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
    FlatList,
    ListRenderItem,
    NativeScrollEvent,
    NativeSyntheticEvent,
    StyleSheet,
    View,
} from "react-native";

const PAGE_SIZE = 20;

type TopicsTabProps = {
  refreshSignal?: number;
  onContentScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
};

export default function TopicsTab({
  refreshSignal = 0,
  onContentScroll,
}: TopicsTabProps) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  // 关注的话题是当前账号的数据，换号要重新拉
  const currentUserId = useAuthStore((s) => s.profile?.id ?? s.user?.id);
  const loadingRef = useRef(false);
  const [topics, setTopics] = useState<
    DtoTagDto[]
  >([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const fetchPage = useCallback(
    async (nextPage: number, replace: boolean) => {
      if (!currentUserId || loadingRef.current) return;
      loadingRef.current = true;
      if (!replace) setLoadingMore(true);

      try {
        // `/tag/followed` 是 page/limit 分页接口，meta.total_pages 决定还有没有下一页
        const { data: res } = await api.tagControllerGetFollowedTags({
          page: nextPage,
          limit: PAGE_SIZE,
          userId: String(currentUserId),
        });
        const list = res.data?.list ?? [];
        const totalPages = res.data?.meta?.total_pages;

        setTopics((prev) => (replace ? list : [...prev, ...list]));
        setPage(nextPage);
        setHasMore(nextPage < (totalPages ?? nextPage));
      } catch (error) {
        console.error("TopicsTab fetchPage:", error);
        // 首屏失败清空；加载更多失败保持 hasMore，滑动可重试
        if (replace) setTopics([]);
      } finally {
        loadingRef.current = false;
        setInitialLoading(false);
        setLoadingMore(false);
      }
    },
    [currentUserId],
  );

  // 挂载时拉一次；之后只在父组件下拉刷新（refreshSignal 自增）时再拉。
  // 合成一个 effect：分开写会在「挂载时 refreshSignal 已非 0」的场景下双发请求。
  const fetchedSignalRef = useRef<number | null>(null);
  useEffect(() => {
    if (fetchedSignalRef.current === refreshSignal) return;
    fetchedSignalRef.current = refreshSignal;

    const task = setTimeout(() => {
      setHasMore(true);
      void fetchPage(1, true);
    }, 0);
    return () => clearTimeout(task);
  }, [fetchPage, refreshSignal]);

  const handleEndReached = useCallback(() => {
    if (loadingRef.current || !hasMore) return;
    void fetchPage(page + 1, false);
  }, [fetchPage, hasMore, page]);

  const renderItem: ListRenderItem<DtoTagDto> =
    useCallback(
      ({ item }) => (
        <TopicListItem topic={item} showChevron compact withDivider />
      ),
      [],
    );

  if (initialLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.card }}>
        {Array.from({ length: 6 }).map((_, index) => (
          <TopicListItemSkeleton key={index} compact withDivider />
        ))}
      </View>
    );
  }

  return (
    <FlatList
      style={[styles.flex1, { backgroundColor: theme.card }]}
      data={topics}
      keyExtractor={(item) => String(item.id)}
      renderItem={renderItem}
      contentContainerStyle={styles.container}
      ListEmptyComponent={
        !initialLoading ? (
          <View style={styles.emptyWrap}>
            <ThemedText
              size={14}
              color={theme.secondary}
              style={styles.emptyText}
            >
              {t("topicsPage.emptyFollowed")}
            </ThemedText>
            <Button
              size="sm"
              variant="outline"
              tone="primary"
              icon={FireIcon}
              label={t("topicsPage.exploreHot")}
              onPress={() =>
                router.push({
                  pathname: "/topics",
                  params: { mode: "hot" },
                })
              }
            />
          </View>
        ) : null
      }
      ListFooterComponent={
        topics.length > 0 ? (
          <ListFooterLoadingComponent
            loading={loadingMore}
            hasMore={hasMore}
          />
        ) : null
      }
      onEndReached={handleEndReached}
      onEndReachedThreshold={0.4}
      scrollEnabled={topics.length > 0}
      nestedScrollEnabled={topics.length > 0}
      showsVerticalScrollIndicator={false}
      onScroll={onContentScroll}
      scrollEventThrottle={16}
      // 与 profile 其它 tab 保持一致：不回弹，避免与外层 NestedScrollView 的下拉刷新抢手势
      bounces={false}
      overScrollMode="never"
    />
  );
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  container: { paddingVertical: 12 },
  emptyWrap: { paddingTop: 48, alignItems: "center", gap: 12 },
  emptyText: { paddingHorizontal: 32, textAlign: "center" },
});
