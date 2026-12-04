import { api } from "@/api";
import type { DtoTagDto } from "@/api/generated";
import TopicListItem, {
  TopicListItemSkeleton,
} from "@/components/topic/TopicListItem";
import HugeIcon from "@/components/ui/HugeIcon";
import ThemedText from "@/components/ui/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import { router } from "expo-router";
import { memo, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";

const TOPIC_LIMIT = 3;

/**
 * 首页「关注」tab 顶部的话题区块。
 *
 * 只在挂载时拉一次：下拉刷新不再重新请求，避免 header 在
 * skeleton（2 行）→ 话题（最多 3 行）→ 不展示 之间反复切换，
 * 导致 FlatList 内容高度多次变化、下拉刷新时列表整体跳动。
 * 换号会先经过未登录态，组件随之卸载重挂，数据仍会重新拉取。
 */
function FollowTopics() {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const [topics, setTopics] = useState<
    DtoTagDto[]
  >([]);
  const [loading, setLoading] = useState(true);

  const fetchTopics = useCallback(async () => {
    setLoading(true);
    try {
      // 这里只露出前 3 条，直接按 3 条请求，不拉满整页
      const { data: res } = await api.tagControllerGetFollowedTags({
        page: 1,
        limit: TOPIC_LIMIT,
      });
      setTopics(res.data?.list || []);
    } catch (error) {
      console.error("FollowTopics fetchTopics:", error);
      setTopics([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const task = setTimeout(() => {
      fetchTopics();
    }, 0);

    return () => clearTimeout(task);
  }, [fetchTopics]);

  if (!loading && topics.length === 0) {
    return null;
  }

  return (
    <View
      style={[
        styles.section,
        {
          backgroundColor: theme.card,
          borderColor: theme.border,
          borderBottomWidth: StyleSheet.hairlineWidth,
        },
      ]}
    >
      <View style={styles.header}>
        <ThemedText size={16} fontWeight="700" color={theme.foreground}>
          {t("followTopics.title")}
        </ThemedText>
        {/* 只在确实有关注话题时露出入口，避免空区块里挂一个点了就空的链接 */}
        {topics.length > 0 ? (
          <Pressable
            hitSlop={8}
            style={styles.seeMore}
            onPress={() =>
              router.push({
                pathname: "/topics",
                params: { mode: "followed" },
              })
            }
          >
            <ThemedText size={12} color={theme.secondary}>
              {t("followTopics.seeMore")}
            </ThemedText>
            <HugeIcon
              icon={ArrowRight01Icon}
              size={14}
              color={theme.secondary}
            />
          </Pressable>
        ) : null}
      </View>

      {/* skeleton 与真实行等高，数量也按上限给，尽量让首屏只发生一次高度变化 */}
      {loading
        ? Array.from({ length: TOPIC_LIMIT }).map((_, index) => (
            <TopicListItemSkeleton key={index} />
          ))
        : topics.map((topic) => (
            <TopicListItem key={topic.id} topic={topic} showChevron />
          ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingHorizontal: 16,
    paddingBottom: 10,
    marginBottom: 8,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  seeMore: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingVertical: 2,
  },
});

export default memo(FollowTopics);
