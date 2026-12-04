import { api } from "@/api";
import type { DtoTagDto } from "@/api/generated";
import TopicListItem, {
    TopicListItemSkeleton,
} from "@/components/topic/TopicListItem";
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
  const loadingRef = useRef(false);
  const [topics, setTopics] = useState<
    DtoTagDto[]
  >([]);
  const [initialLoading, setInitialLoading] = useState(true);

  const fetchTopics = useCallback(async () => {
    if (!currentUserId || loadingRef.current) return;
    loadingRef.current = true;

    try {
      // 后端关注话题接口一次返回全量，没有分页，不需要追加逻辑
      const { data: res } = await api.tagControllerGetFollowedTags();
      setTopics(res.data?.list ?? []);
    } catch (error) {
      console.error("TopicsTab fetchTopics:", error);
      setTopics([]);
    } finally {
      loadingRef.current = false;
      setInitialLoading(false);
    }
  }, [currentUserId]);

  // 挂载时拉一次；之后只在父组件下拉刷新（refreshSignal 自增）时再拉。
  // 合成一个 effect：分开写会在「挂载时 refreshSignal 已非 0」的场景下双发请求。
  const fetchedSignalRef = useRef<number | null>(null);
  useEffect(() => {
    if (fetchedSignalRef.current === refreshSignal) return;
    fetchedSignalRef.current = refreshSignal;

    const task = setTimeout(() => {
      void fetchTopics();
    }, 0);
    return () => clearTimeout(task);
  }, [fetchTopics, refreshSignal]);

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
            <ThemedText size={14} color={theme.secondary}>
              {t("noContent")}
            </ThemedText>
          </View>
        ) : null
      }
      nestedScrollEnabled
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
  emptyWrap: { paddingTop: 48, alignItems: "center" },
});
