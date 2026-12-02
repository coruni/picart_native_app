import { api } from "@/api";
import type { DtoTagDto } from "@/api/generated";
import TopicListItem, {
    TopicListItemSkeleton,
} from "@/components/topic/TopicListItem";
import { ListFooterLoadingComponent } from "@/components/ui/Loading";
import ThemedText from "@/components/ui/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { useAuthStore } from "@/store/authStore";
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
  const pageRef = useRef(1);
  const loadingRef = useRef(false);
  const hasMoreRef = useRef(true);
  const limit = 20;
  const [topics, setTopics] = useState<
    DtoTagDto[]
  >([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [hasMore, setHasMore] = useState(true);

  const updateHasMore = useCallback((next: boolean) => {
    hasMoreRef.current = next;
    setHasMore(next);
  }, []);

  const fetchTopics = useCallback(
    async (isRefresh = false) => {
      if (!currentUserId || loadingRef.current) return;
      loadingRef.current = true;

      if (isRefresh) {
        pageRef.current = 1;
        updateHasMore(true);
      } else if (!hasMoreRef.current) {
        loadingRef.current = false;
        return;
      } else {
        setLoadingMore(true);
      }

      try {
        // 后端关注话题接口现在一次返回全量，没有分页
        const { data: res } = await api.tagControllerGetFollowedTags();
        const newData = res.data?.list ?? [];
        setTopics((prev) => {
          if (isRefresh) return newData;
          const existingIds = new Set(prev.map((item) => item.id));
          return [
            ...prev,
            ...newData.filter((item) => !existingIds.has(item.id)),
          ];
        });
        pageRef.current += 1;
        if (!newData.length) {
          updateHasMore(false);
        }
      } catch (error) {
        console.error("TopicsTab fetchTopics:", error);
        if (isRefresh) setTopics([]);
      } finally {
        loadingRef.current = false;
        if (!isRefresh) setLoadingMore(false);
        setInitialLoading(false);
      }
    },
    [updateHasMore, currentUserId],
  );

  useEffect(() => {
    const task = setTimeout(() => {
      fetchTopics(true);
    }, 0);

    return () => clearTimeout(task);
  }, [fetchTopics]);

  useEffect(() => {
    if (refreshSignal <= 0) return;
    const task = setTimeout(() => {
      fetchTopics(true);
    }, 0);
    return () => clearTimeout(task);
  }, [fetchTopics, refreshSignal]);

  const handleFollowChange = useCallback(
    (topic: DtoTagDto) => {
      setTopics((prev) =>
        topic.is_followed
          ? prev.map((item) => (item.id === topic.id ? topic : item))
          : prev.filter((item) => item.id !== topic.id),
      );
    },
    [],
  );

  const renderItem: ListRenderItem<DtoTagDto> =
    useCallback(
      ({ item }) => (
        <TopicListItem
          topic={item}
          showChevron={false}
          compact
          withDivider
          onFollowChange={handleFollowChange}
        />
      ),
      [handleFollowChange],
    );

  const onEndReached = useCallback(() => {
    if (!loadingRef.current) fetchTopics(false);
  }, [fetchTopics]);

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
      onEndReached={onEndReached}
      contentContainerStyle={styles.container}
      ListEmptyComponent={
        !initialLoading ? (
          <View style={styles.emptyWrap}>
            <ThemedText size={14} color={theme.secondary}>
              {t("noContent")}
            </ThemedText>
          </View>
        ) : null
      }
      ListFooterComponent={
        topics.length > 0 ? (
          <ListFooterLoadingComponent
            loading={loadingMore}
            hasMore={hasMore}
            allLoadedText={t("allLoadedTopics")}
          />
        ) : null
      }
      nestedScrollEnabled
      showsVerticalScrollIndicator={false}
      onScroll={onContentScroll}
      scrollEventThrottle={16}
      onEndReachedThreshold={1}
      // 与 profile 其它 tab 保持一致：不回弹，避免与外层 NestedScrollView 的下拉刷新抢手势
      bounces={false}
      overScrollMode="never"
    />
  );
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  container: { paddingVertical: 12 },
  emptyWrap: { paddingTop: 48, alignItems: "center" },
});
