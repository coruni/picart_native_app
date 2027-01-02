import { api, ArticleControllerFindAll200Response } from "@/api";
import ArticleCard from "@/components/article/ArticleCard";
import ArticleCardSkeletonList from "@/components/article/ArticleCardSkeleton";
import { ListFooterLoadingComponent } from "@/components/ui/Loading";
import ThemedText from "@/components/ui/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { getCachedArticles, setCachedArticles } from "@/store/articleStore";
import { useAuthStore } from "@/store/authStore";
import { toArticleCardData } from "@/types/article";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
  Animated,
  FlatList,
  ListRenderItem,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { TabView } from "react-native-tab-view";

import { TAB_HEIGHT, useTopicContext, type TopicSort } from "./_layout";

type ArticleData = NonNullable<
  NonNullable<ArticleControllerFindAll200Response["data"]>["list"]
>[number];

const PAGE_SIZE = 20;

const AnimatedFlatList = Animated.createAnimatedComponent(
  FlatList<ArticleData>,
);

interface TopicArticleListProps {
  tagId: string;
  sortMode: TopicSort;
  /** 外层下拉刷新信号：自增即重拉第一页 */
  refreshSignal: number;
}

/**
 * 列表只负责「取数据 + 分页」；下拉刷新由 layout 层的外层 PullToRefresh 统一驱动
 * （与 profile / user 页同一套做法），列表不再自己挂 RefreshControl。
 */
const TopicArticleList = React.memo(function TopicArticleList({
  tagId,
  sortMode,
  refreshSignal,
}: TopicArticleListProps) {
  const cacheKey = `topic:${tagId}:${sortMode}`;
  const { theme } = useTheme();
  const { t } = useTranslation();
  const initialCachedArticles = useMemo(
    () => getCachedArticles(cacheKey),
    [cacheKey],
  );
  const [articles, setArticles] = useState<ArticleData[]>(
    () => initialCachedArticles ?? [],
  );
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [initialLoading, setInitialLoading] = useState(
    () => !initialCachedArticles,
  );
  const [hasMore, setHasMore] = useState(
    () => (initialCachedArticles?.length ?? PAGE_SIZE) >= PAGE_SIZE,
  );
  const pageRef = useRef(1);
  const loadingRef = useRef(false);
  const hasMoreRef = useRef(hasMore);
  const initialLoadingRef = useRef(initialLoading);

  const updateHasMore = useCallback((next: boolean) => {
    hasMoreRef.current = next;
    setHasMore(next);
  }, []);

  const fetchArticles = useCallback(
    async (isRefresh = false) => {
      if (!tagId || loadingRef.current) return;
      if (isRefresh) {
        pageRef.current = 1;
        updateHasMore(true);
        if (!initialLoadingRef.current) setRefreshing(true);
      } else if (!hasMoreRef.current) {
        return;
      } else {
        setLoadingMore(true);
      }
      loadingRef.current = true;
      try {
        const { data: res } = await api.articleControllerFindAll({
          page: pageRef.current,
          limit: PAGE_SIZE,
          tagId: tagId,
          sort: sortMode,
        });
        const list = res.data?.list ?? [];
        if (list.length > 0) {
          setArticles((prev) => {
            if (isRefresh) return list;
            const ids = new Set(prev.map((a) => a.id));
            return [...prev, ...list.filter((a) => !ids.has(a.id))];
          });
          if (isRefresh) setCachedArticles(cacheKey, list);
          if (list.length < PAGE_SIZE) {
            updateHasMore(false);
          }
          pageRef.current += 1;
        } else {
          if (isRefresh) {
            setArticles([]);
            setCachedArticles(cacheKey, []);
          }
          updateHasMore(false);
        }
      } catch (e) {
        console.error("fetchTopicArticles:", e);
      } finally {
        loadingRef.current = false;
        if (isRefresh) setRefreshing(false);
        else setLoadingMore(false);
        initialLoadingRef.current = false;
        setInitialLoading(false);
      }
    },
    [tagId, cacheKey, sortMode, updateHasMore],
  );

  useEffect(() => {
    const task = setTimeout(() => {
      fetchArticles(true);
    }, 0);
    return () => clearTimeout(task);
  }, [fetchArticles]);

  // 外层下拉刷新：refreshSignal 自增时重拉第一页（初始值即当前 signal，避免和挂载时那一次双发）
  const fetchedSignalRef = useRef(refreshSignal);
  useEffect(() => {
    if (fetchedSignalRef.current === refreshSignal) return;
    fetchedSignalRef.current = refreshSignal;

    const task = setTimeout(() => {
      void fetchArticles(true);
    }, 0);
    return () => clearTimeout(task);
  }, [fetchArticles, refreshSignal]);

  // 换号后列表里的 is_liked / is_followed 都是上一个人的，整份丢掉重拉
  const viewerId = useAuthStore((s) => s.user?.id);
  const viewerIdRef = useRef(viewerId);
  useEffect(() => {
    if (viewerIdRef.current === viewerId) return;
    viewerIdRef.current = viewerId;
    pageRef.current = 1;
    hasMoreRef.current = true;
    initialLoadingRef.current = true;
    setArticles([]);
    setInitialLoading(true);
    fetchArticles(true);
  }, [fetchArticles, viewerId]);

  const renderItem: ListRenderItem<ArticleData> = useCallback(
    ({ item, index }) => (
      <ArticleCard
        data={toArticleCardData(item)}
        isLast={index === articles.length - 1}
      />
    ),
    [articles.length],
  );

  const keyExtractor = useCallback(
    (item: ArticleData) => String(item.id ?? ""),
    [],
  );

  return (
    <AnimatedFlatList
      style={styles.flex1}
      contentContainerStyle={[
        styles.listContainer,
        { paddingBottom: TAB_HEIGHT + 16 },
      ]}
      data={articles}
      keyExtractor={keyExtractor}
      renderItem={renderItem}
      removeClippedSubviews={false}
      initialNumToRender={6}
      maxToRenderPerBatch={6}
      windowSize={10}
      onEndReached={() => {
        if (articles.length > 0 && !loadingRef.current && !refreshing) {
          fetchArticles(false);
        }
      }}
      onEndReachedThreshold={1}
      showsVerticalScrollIndicator={false}
      scrollEventThrottle={16}
      nestedScrollEnabled
      bounces={false}
      ListEmptyComponent={
        initialLoading ? (
          <ArticleCardSkeletonList count={5} />
        ) : (
          <View style={styles.emptyWrap}>
            <ThemedText size={14} color={theme.secondary}>
              {t("noContent")}
            </ThemedText>
          </View>
        )
      }
      ListFooterComponent={
        articles.length > 0 ? (
          <ListFooterLoadingComponent loading={loadingMore} hasMore={hasMore} />
        ) : null
      }
    />
  );
});

export default function TopicScreen() {
  const {
    tagId,
    tabIndex,
    setTabIndex,
    routes,
    tabViewPositionRef,
    tabRefreshSignals,
  } = useTopicContext();
  const { width: windowWidth } = useWindowDimensions();

  const renderScene = useCallback(
    ({ route }: { route: { key: string } }) => (
      // key 里带上 tagId / 排序：换话题或换 Tab 时换新的列表实例，
      // 不会把上一个话题的分页状态和缓存串过来（圈子页同样这么做）
      <TopicArticleList
        key={`${tagId}:${route.key}`}
        tagId={tagId}
        sortMode={route.key as TopicSort}
        refreshSignal={tabRefreshSignals[route.key] ?? 0}
      />
    ),
    [tagId, tabRefreshSignals],
  );

  return (
    <TabView
      style={styles.flex1}
      navigationState={{ index: tabIndex, routes }}
      renderScene={renderScene}
      renderTabBar={(props) => {
        // 把 TabView 的实时手势 position 回写给 layout 的吸顶 TabBar
        tabViewPositionRef.current = props.position;
        return null;
      }}
      onIndexChange={setTabIndex}
      initialLayout={{ width: windowWidth }}
      // 按需挂载：容器高度由屏幕高度算出，不依赖 scene 内容
      lazy
      swipeEnabled
    />
  );
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  // 与圈子页的 listContainer 一致：这里不能加 flexGrow，
  // 内容容器撑满会让列表认为自己不需要滚动，外层下拉就走不到刷新阈值。
  listContainer: {
    paddingVertical: 12,
  },
  emptyWrap: {
    paddingTop: 48,
    alignItems: "center",
    justifyContent: "center",
  },
});