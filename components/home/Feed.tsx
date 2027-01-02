import { api } from "@/api";
import type { DtoArticleDto } from "@/api/generated";
import ArticleCardSkeletonList from "@/components/article/ArticleCardSkeleton";
import { toArticleCardData } from "@/types/article";
import HomeBanner from "@/components/home/HomeBanner";
import RecommendedUsers, { useRecommendedUsers } from "./RecommendedUsers";
import { useRegisterScrollToTop } from "@/components/home/HomeScrollContext";
import { ListFooterLoadingComponent } from "@/components/ui/Loading";
import ThemedText from "@/components/ui/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { getCachedArticles, setCachedArticles } from "@/store/articleStore";
import { useAuthStore } from "@/store/authStore";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  FlatList,
  ListRenderItem,
  RefreshControl,
  StyleSheet,
  View,
} from "react-native";
import ArticleCard from "../article/ArticleCard";

type ArticleData = DtoArticleDto;

const CACHE_KEY = "home";

export default function HomeScreen() {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const viewerId = useAuthStore((s) => s.user?.id);
  const pageRef = useRef(getCachedArticles(CACHE_KEY) ? 2 : 1);
  const requestId = useRef(0);
  const loadingRef = useRef(false);
  const limit = 20;
  const [data, setData] = useState<ArticleData[]>(
    () => getCachedArticles(CACHE_KEY) ?? [],
  );
  // 同时过滤缓存和分页结果，不将作者的待审内容放进公开首页。
  const published = useMemo(
    () => data.filter((item) => item.status === "PUBLISHED"),
    [data],
  );
  const [hasMore, setHasMore] = useState(true);
  const listRef = useRef<FlatList<ArticleData>>(null);
  const [refreshing, setRefreshing] = useState(false);
  // 下拉刷新时让 banner 和推荐用户 重新抽签决定是否展示
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [recommendations, setRecommendations] = useRecommendedUsers(
    viewerId, refreshSignal, published.length >= 3,
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [initialLoading, setInitialLoading] = useState(
    () => !getCachedArticles(CACHE_KEY),
  );

  const fetchArticleData = useCallback(async (isRefresh = false) => {
    if (!isRefresh && loadingRef.current) return;
    const id = ++requestId.current;
    loadingRef.current = true;

    if (isRefresh) {
      setRefreshing(true);
      pageRef.current = 1;
    } else {
      setLoadingMore(true);
    }

    try {
      const { data: responseData } = await api.articleControllerFindAll({
        page: pageRef.current,
        limit: limit,
      });
      if (id !== requestId.current) return;
      const newData = responseData.data?.list ?? [];
      if (newData.length > 0) {
        setData((prev) => {
          if (isRefresh) return newData;
          const existingIds = new Set(prev.map((item) => item.id));
          const uniqueNewData = newData.filter(
            (item) => !existingIds.has(item.id),
          );
          return [...prev, ...uniqueNewData];
        });
        if (isRefresh) {
          setCachedArticles(CACHE_KEY, newData);
          setHasMore(true);
        }
        pageRef.current += 1;
      } else {
        if (isRefresh) {
          setData([]);
          setCachedArticles(CACHE_KEY, []);
        }
        setHasMore(false);
      }
    } catch (e) {
      console.error("Failed to fetch articles:", e);
    } finally {
      if (id === requestId.current) {
        loadingRef.current = false;
        setRefreshing(false);
        setLoadingMore(false);
        setInitialLoading(false);
      }
    }
  }, []);

  // 发布或编辑后首页通常仍挂载，重新获得焦点时拉取失效的第一页。
  useFocusEffect(
    useCallback(() => {
      const cached = getCachedArticles(CACHE_KEY);
      if (!cached && !loadingRef.current) {
        void fetchArticleData(true);
      } else if (cached && initialLoading && !loadingRef.current) {
        setData(cached);
        pageRef.current = 2;
        setInitialLoading(false);
      }
    }, [fetchArticleData, initialLoading]),
  );

  // 换号后把上一个人的列表丢掉重拉：卡片里的 is_liked / is_followed 都是当前账号的视角
  const viewerIdRef = useRef(viewerId);
  useEffect(() => {
    if (viewerIdRef.current === viewerId) return;
    viewerIdRef.current = viewerId;
    setRecommendations([]);
    pageRef.current = 1;
    setHasMore(true);
    setData([]);
    setInitialLoading(true);
    fetchArticleData(true);
  }, [fetchArticleData, setRecommendations, viewerId]);

  const onRefresh = useCallback(() => {
    setRecommendations([]);
    setRefreshSignal((value) => value + 1);
    fetchArticleData(true);
  }, [fetchArticleData, setRecommendations]);

  const endReachedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onEndReached = useCallback(() => {
    if (!hasMore || refreshing || loadingRef.current) return;
    if (endReachedTimerRef.current) return;
    endReachedTimerRef.current = setTimeout(() => {
      endReachedTimerRef.current = null;
      fetchArticleData(false);
    }, 200);
  }, [fetchArticleData, hasMore, refreshing]);

  const updateFollow = useCallback((id: string, followed: boolean) => {
    setRecommendations((users) => users.map((user) =>
      user.id === id ? { ...user, is_followed: followed } : user,
    ));
    setData((articles) => articles.map((article) =>
      article.author?.id === id
        ? { ...article, author: { ...article.author, is_followed: followed } }
        : article,
    ));
  }, [setRecommendations]);

  const renderItem: ListRenderItem<ArticleData> = useCallback(
    ({ item, index }) => (
      <>
        <ArticleCard data={toArticleCardData(item)} isLast={index === published.length - 1} />
        {index === 2 && recommendations.length > 0 && (
          <RecommendedUsers
            key={refreshSignal}
            users={recommendations}
            onChange={updateFollow}
          />
        )}
      </>
    ),
    [refreshSignal, published.length, recommendations, updateFollow],
  );

  const keyExtractor = useCallback(
    (item: ArticleData) => String(item.id ?? ""),
    [],
  );

  useRegisterScrollToTop("index", () => {
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  });

  if (initialLoading) return <ArticleCardSkeletonList count={5} />;

  return (
    <FlatList
      ref={listRef}
      data={published}
      renderItem={renderItem}
      keyExtractor={keyExtractor}
      contentContainerStyle={styles.container}
      onEndReached={onEndReached}
      onEndReachedThreshold={0.5}
      showsVerticalScrollIndicator={false}
      showsHorizontalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={theme.primary}
          colors={[theme.primary]}
        />
      }
      maxToRenderPerBatch={10}
      windowSize={10}
      removeClippedSubviews={false}
      ListHeaderComponent={
        <View style={{ paddingHorizontal: 16 }}>
          <HomeBanner refreshSignal={refreshSignal} />
        </View>
      }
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
        published.length > 0 ? (
          <ListFooterLoadingComponent
            loading={loadingMore}
            hasMore={hasMore}
          />
        ) : null
      }
    />
  );
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: 12,
  },
  emptyWrap: {
    paddingTop: 48,
    alignItems: "center",
  },
  item: {
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: "#eee",
  },
  title: {
    fontSize: 16,
  },
});
