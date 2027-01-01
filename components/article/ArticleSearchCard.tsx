import type { DtoArticleDto } from "@/api";
import { useTheme } from "@/hooks/useTheme";
import { useTranslate } from "@/hooks/useTranslate";
import { getImageUrl, hasImage } from "@/lib/image";
import { useRouter } from "expo-router";
import ViewIcon from "@hugeicons/core-free-icons/ViewIcon";
import FileImageIcon from "@hugeicons/core-free-icons/FileImageIcon";
import Image01Icon from "@hugeicons/core-free-icons/Image01Icon";
import PlayCircleIcon from "@hugeicons/core-free-icons/PlayCircleIcon";
import HugeIcon from "@/components/ui/HugeIcon";
import { memo, useCallback } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import AsyncImage from "../ui/AsyncImage";
import { Avatar } from "../ui/Avatar";
import HighlightText from "../ui/HighlightText";
import ThemedText from "../ui/ThemedText";
import CertificationBadge from "../user/CertificationBadge";

type Article = DtoArticleDto;

type ArticleSearchCardProps = {
  data: Article;
  keyword?: string;
};

function formatCount(value?: number | null): string {
  if (!value) return "0";
  if (value >= 10000) {
    return `${(value / 10000).toFixed(value >= 100000 ? 0 : 1)}w`;
  }
  return String(value);
}

function ArticleSearchCard({ data, keyword }: ArticleSearchCardProps) {
  const { theme } = useTheme();
  const router = useRouter();

  const author = data?.author;
  // 没封面时后端下发的是全空串的图片对象（不是 null）。封面只认 cover 自身：
  // 图集要走 images 的 1 / 2 / 3 图布局，拿首图当封面会把它压成一张小图。
  const imageUrl = getImageUrl(data?.cover, "small");

  const { displayText: titleText, fadeAnim: titleFade } = useTranslate(
    data?.title ?? "",
    { auto: true },
  );
  const { displayText: summaryText, fadeAnim: summaryFade } = useTranslate(
    data?.summary ?? "",
    { auto: true },
  );

  const handlePress = useCallback(() => {
    const articleId = data?.id ? String(data.id) : "";
    if (!articleId) return;
    router.push(
      {
        pathname: "/article/[id]",
        params: {
          id: articleId,
          author: author ? JSON.stringify(author) : undefined,
        },
      },
      { dangerouslySingular: true },
    );
  }, [data?.id, author, router]);

  const handleAuthorPress = useCallback(() => {
    const authorId = author?.id ? String(author.id) : "";
    if (!authorId) return;
    router.push(
      {
        pathname: "/user/[id]",
        params: { id: authorId, user: JSON.stringify(author) },
      },
      { dangerouslySingular: true },
    );
  }, [author, router]);

  const renderMedia = () => {
    if (!imageUrl) return null;
    return (
      <View style={{ position: "relative" }}>
        <AsyncImage
          style={[styles.cover, { borderColor: theme.border }]}
          source={{ uri: imageUrl }}
        />
        {data?.type === "video" && (
          <View style={styles.mediaCenter}>
            <HugeIcon icon={PlayCircleIcon} color="white" size={24} />
          </View>
        )}
        {data?.type === "mixed" && hasImage(data?.cover) && (
          <View style={styles.mediaBadge}>
            <HugeIcon icon={FileImageIcon} size={12} color="white" />
          </View>
        )}
        {data?.type === "image" && (data?.images?.length ?? 0) > 1 && (
          <View style={[styles.mediaBadge, styles.mediaBadgeRow]}>
            <HugeIcon icon={Image01Icon} color="white" size={12} />
            <ThemedText color="white" size={12}>
              +{(data?.images?.length ?? 0) - 1}
            </ThemedText>
          </View>
        )}
      </View>
    );
  };

  return (
    <Pressable style={styles.container} onPress={handlePress}>
      <View style={styles.body}>
        <View style={styles.textColumn}>
          <Animated.View style={{ opacity: titleFade }}>
            <HighlightText
              text={titleText}
              keyword={keyword}
              size={14}
              fontWeight={500}
              numberOfLines={2}
            />
          </Animated.View>
          {data?.summary ? (
            <Animated.Text
              style={[
                styles.summaryText,
                { color: theme.secondary, opacity: summaryFade },
              ]}
              numberOfLines={1}
            >
              {summaryText}
            </Animated.Text>
          ) : null}
        </View>
        {renderMedia()}
      </View>
      <View style={styles.footer}>
        <Pressable
          style={styles.authorRow}
          onPress={handleAuthorPress}
          hitSlop={4}
        >
          <Avatar size={20} uri={author?.avatar} />
          <ThemedText variant="caption" numberOfLines={1}>
            {author?.nickname || author?.username}
          </ThemedText>
          <CertificationBadge certification={author?.certification} size={12} />
        </Pressable>
        <View style={styles.viewsRow}>
          <HugeIcon icon={ViewIcon} size={20} color={theme.secondary} />
          <ThemedText size={12} color={theme.secondary}>
            {formatCount(data?.views)}
          </ThemedText>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { paddingVertical: 8 },
  body: {
    flexDirection: "row",
    paddingHorizontal: 16,
    alignItems: "stretch",
    gap: 12,
  },
  textColumn: { flex: 1 },
  summaryText: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 4,
  },
  cover: {
    width: 120,
    height: 68,
    borderRadius: 8,
    borderWidth: 1,
  },
  mediaCenter: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: "center",
    alignItems: "center",
  },
  mediaBadge: {
    position: "absolute",
    right: 4,
    bottom: 4,
    backgroundColor: "rgba(0,0,0,0.65)",
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
  },
  mediaBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 99,
    gap: 4,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 8,
    paddingHorizontal: 16,
    marginTop: 6,
  },
  authorRow: {
    flex: 1,
    marginTop: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  viewsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
});

export default memo(ArticleSearchCard);
