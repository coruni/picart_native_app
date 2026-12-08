import angry from "@/assets/images/reaction/angry.png";
import dislike from "@/assets/images/reaction/dislike.png";
import haha from "@/assets/images/reaction/haha.png";
import like from "@/assets/images/reaction/like.png";
import love from "@/assets/images/reaction/love.png";
import sad from "@/assets/images/reaction/sad.png";
import wow from "@/assets/images/reaction/wow.png";
import ShareModal from "@/components/article/ShareModal";
import CollectionActionSheet, { CollectionActionMode } from "@/components/collection/CollectionActionSheet";
import GestureImageViewer from "@/components/media/GestureImageViewer";
import AsyncImage from "@/components/ui/AsyncImage";
import { Avatar } from "@/components/ui/Avatar";
import HugeIcon from "@/components/ui/HugeIcon";
import ThemedIcon from "@/components/ui/ThemedIcon";
import ThemedText from "@/components/ui/ThemedText";
import CertificationBadge from "@/components/user/CertificationBadge";
import { useTheme } from "@/hooks/useTheme";
import { useTranslate } from "@/hooks/useTranslate";
import { getImageUrl } from "@/lib/image";
import { formatRelativeTime } from "@/lib/time";
import { ArticleData } from "@/types/article";
import { BottomSheetModal } from "@gorhom/bottom-sheet";
import FileImageIcon from "@hugeicons/core-free-icons/FileImageIcon";
import Image01Icon from "@hugeicons/core-free-icons/Image01Icon";
import MessageCircleMoreIcon from "@hugeicons/core-free-icons/MessageCircleMoreIcon";
import MoreVerticalIcon from "@hugeicons/core-free-icons/MoreVerticalIcon";
import PlayIcon from "@hugeicons/core-free-icons/PlayIcon";
import ThumbsUpIcon from "@hugeicons/core-free-icons/ThumbsUpIcon";
import ViewIcon from "@hugeicons/core-free-icons/ViewIcon";
import { useGlobalSearchParams, usePathname, useRouter } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Animated, Pressable, StyleSheet, View } from "react-native";

type ArticleCardProps = {
  data: ArticleData;
  isLast?: boolean;
  // 合集详情里的卡片：菜单只提供「移出合集」
  collectionId?: string;
  onCollectionChanged?: () => void;
};

type ReactionType =
  | "like"
  | "love"
  | "haha"
  | "wow"
  | "sad"
  | "angry"
  | "dislike";

const reactionImageMap: Record<ReactionType, any> = {
  like,
  love,
  haha,
  wow,
  sad,
  angry,
  dislike,
};

const reactionTypes: ReactionType[] = [
  "like",
  "love",
  "haha",
  "wow",
  "sad",
  "angry",
  "dislike",
];

function ArticleCard({ data, isLast, collectionId, onCollectionChanged }: ArticleCardProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const params = useGlobalSearchParams<{ id?: string | string[] }>();
  const shareRef = useRef<BottomSheetModal>(null);
  // 分享面板按需挂载：它内部带着 ReportProvider 和举报/关注逻辑，信息流里几十张卡片常驻一份没有必要。
  const [showShare, setShowShare] = useState(false);
  // 合集面板放在卡片层而不是分享面板内部，避免分享面板被卸载时把合集面板一起带走
  const [collectionMode, setCollectionMode] = useState<CollectionActionMode | null>(null);
  const [commentCount, setCommentCount] = useState(data?.comment_count ?? 0);
  const [authorFollowed, setAuthorFollowed] = useState(
    data?.author?.is_followed ?? false,
  );

  useEffect(() => {
    setCommentCount(data?.comment_count ?? 0);
  }, [data?.comment_count, data?.id]);

  useEffect(() => {
    setAuthorFollowed(data?.author?.is_followed ?? false);
  }, [data?.author?.id, data?.author?.is_followed]);

  // 列表只翻译标题。分类名是后端随语言下发的字典项，不需要客户端翻译；简介在卡片上不展示。
  const { displayText: titleText, fadeAnim: titleFade } = useTranslate(
    data?.title ?? "",
    {
      auto: true,
    },
  );
  const categoryText = data?.category?.name ?? "";

  const shareModalArticle = useMemo(
    () => ({
      ...data,
      author: {
        ...data.author,
        isFollowed: authorFollowed,
      },
    }),
    [authorFollowed, data],
  );

  const handleArticleClick = () => {
    const articleId = data?.id ? String(data.id) : "";
    const currentRouteId = Array.isArray(params.id) ? params.id[0] : params.id;
    const isCurrentArticlePage =
      pathname === `/article/${articleId}` ||
      (pathname === "/article/[id]" && currentRouteId === articleId);

    if (!articleId || isCurrentArticlePage) return;

    router.push(
      {
        pathname: "/article/[id]",
        params: {
          id: articleId,
          author: JSON.stringify(data.author),
        },
      },
      { dangerouslySingular: true },
    );
  };

  const handleAuthorClick = () => {
    const authorId = data?.author?.id ? String(data.author.id) : "";
    const currentRouteId = Array.isArray(params.id) ? params.id[0] : params.id;
    const isCurrentUserPage =
      pathname === `/user/${authorId}` ||
      (pathname === "/user/[id]" && currentRouteId === authorId);

    if (!authorId || isCurrentUserPage) {
      return;
    }

    router.push(
      {
        pathname: "/user/[id]",
        params: { id: authorId, user: JSON.stringify(data.author) },
      },
      { dangerouslySingular: true },
    );
  };

  const handleMoreClick = () => {
    setShowShare(true);
    setTimeout(() => shareRef.current?.present(), 50);
  };

  const openCollectionSheet = useCallback((mode: CollectionActionMode) => {
    setCollectionMode(mode);
  }, []);

  // 没封面的文章后端仍下发 { origin:"", large:"", ... }，对象恒为真值，必须看解析出的地址。
  // 封面只认 cover 自身，不能拿 images 顶替 —— 图集要按 1 图 / 2 图 / 3 图的样子铺开，不能被压成一张 16:9 封面。
  const coverUrl = getImageUrl(data?.cover, "small");
  const hasCover = !!coverUrl;

  const renderCover = useCallback(() => {
    if (!coverUrl) return null;

    return (
      <View style={styles.coverContainer}>
        <AsyncImage
          source={coverUrl}
          contentFit="cover"
          style={styles.coverImage}
        />

        {data?.type === "video" && (
          <View style={styles.videoBadge}>
            <HugeIcon icon={PlayIcon} color="white" size={24} />
          </View>
        )}

        {hasCover && data?.type !== "video" && (
          <View style={styles.coverBadge}>
            <HugeIcon icon={FileImageIcon} color="white" size={12} />
          </View>
        )}
      </View>
    );
  }, [coverUrl, data.type, hasCover]);

  const viewerImages = useMemo(
    () =>
      (data?.images ?? [])
        .map((image) => {
          const viewerUrl = getImageUrl(image, "large");
          if (!viewerUrl) return null;

          return {
            imageData: typeof image === "string" ? undefined : image,
            previewUrl: viewerUrl,
            viewerUrl,
            originalUrl: getImageUrl(image, "original") || viewerUrl,
            width: typeof image === "string" ? undefined : image.width,
            height: typeof image === "string" ? undefined : image.height,
            sizeBytes: typeof image === "string" ? undefined : image.size,
          };
        })
        .filter((item) => item !== null),
    [data.images],
  );

  const renderMedia = () => {
    const images = data?.images ?? [];

    if (!images.length || !viewerImages.length) {
      return null;
    }

    return (
      <GestureImageViewer
        article={data}
        author={data.author}
        images={viewerImages}
        onCommentSubmitted={() => {
          setCommentCount((current) => current + 1);
        }}
      >
        {({ open }) => {
          if (images.length === 1) {
            const image = images[0];
            const aspectRatio =
              typeof image !== "string" && image?.width && image?.height
                ? image.width / image.height
                : 16 / 9;
            return (
              <Pressable
                onPress={(event) => {
                  event.stopPropagation();
                  open(0);
                }}
                style={[
                  styles.singleImagePressable,
                  { aspectRatio, borderColor: theme.border },
                ]}
              >
                <AsyncImage
                  source={getImageUrl(image, "small")}
                  contentFit="cover"
                  style={styles.singleImage}
                />
              </Pressable>
            );
          }

          if (images.length === 2) {
            return (
              <View style={styles.imageGrid}>
                <Pressable
                  onPress={(event) => {
                    event.stopPropagation();
                    open(0);
                  }}
                  style={styles.gridImageLeft}
                >
                  <AsyncImage
                    source={getImageUrl(images[0], "small")}
                    contentFit="cover"
                    style={[
                      styles.gridImageFill,
                      { borderColor: theme.border },
                    ]}
                  />
                </Pressable>
                <Pressable
                  onPress={(event) => {
                    event.stopPropagation();
                    open(1);
                  }}
                  style={styles.gridImageRight}
                >
                  <AsyncImage
                    source={getImageUrl(images[1], "small")}
                    contentFit="cover"
                    style={[
                      styles.gridImageFill,
                      { borderColor: theme.border },
                    ]}
                  />
                </Pressable>
              </View>
            );
          }

          return (
            <View style={styles.imageGrid3}>
              <Pressable
                onPress={(event) => {
                  event.stopPropagation();
                  open(0);
                }}
                style={styles.grid3ImageLeft}
              >
                <AsyncImage
                  source={getImageUrl(images[0], "small")}
                  contentFit="cover"
                  style={[styles.gridImageFill, { borderColor: theme.border }]}
                />
              </Pressable>
              <Pressable
                onPress={(event) => {
                  event.stopPropagation();
                  open(1);
                }}
                style={styles.grid3ImageMiddle}
              >
                <AsyncImage
                  source={getImageUrl(images[1], "small")}
                  contentFit="cover"
                  style={[styles.gridImageFill, { borderColor: theme.border }]}
                />
              </Pressable>
              <Pressable
                onPress={(event) => {
                  event.stopPropagation();
                  open(2);
                }}
                style={[styles.grid3ImageRight, { borderColor: theme.border }]}
              >
                <AsyncImage
                  source={getImageUrl(images[2], "small")}
                  contentFit="cover"
                  style={styles.gridImageFill}
                />
                {(data?.images?.length ?? 0) - 3 > 0 && (
                  <View style={[styles.coverBadge, { gap: 4 }]}>
                    <HugeIcon icon={Image01Icon} color="white" size={12} />
                    <ThemedText color="white" size={12}>
                      +{(data?.images?.length ?? 0) - 3}
                    </ThemedText>
                  </View>
                )}
              </Pressable>
            </View>
          );
        }}
      </GestureImageViewer>
    );
  };

  const reactionStats = data?.reaction_stats ?? {};
  const totalReactions = Object.values(reactionStats).reduce(
    (acc, value) => acc + (value || 0),
    0,
  );

  const topReactions = useMemo(() => {
    return reactionTypes
      .map((type) => ({
        type,
        count: data?.reaction_stats?.[type] || 0,
      }))
      .filter((item) => item.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 2);
  }, [data?.reaction_stats]);

  return (
    <>
      <Pressable onPress={handleArticleClick} style={styles.container}>
        <View style={styles.header}>
          <Pressable
            onPress={(e) => {
              e?.stopPropagation?.();
              handleAuthorClick();
            }}
            style={styles.authorPressable}
            hitSlop={8}
          >
            <Avatar
              uri={data.author?.avatar}
              size={40}
              avatarFrameUri={
                data?.author?.equipped_decorations?.AVATAR_FRAME?.image_url
              }
            />
            <View style={styles.headerInfo}>
              <View style={styles.headerInfoUser}>
                <ThemedText variant="bodySmall" fontWeight="500">
                  {data?.author?.nickname || data?.author?.username}
                </ThemedText>
                <CertificationBadge
                  certification={data?.author?.certification}
                  size={14}
                />
                {data?.author?.equipped_decorations?.ACHIEVEMENT_BADGE
                  ?.image_url && (
                  <AsyncImage
                    source={
                      data?.author?.equipped_decorations?.ACHIEVEMENT_BADGE
                        ?.image_url
                    }
                    style={styles.badge}
                  />
                )}
              </View>
              <ThemedText variant="caption" size={10}>
                {formatRelativeTime(data?.created_at, t)} • {categoryText}
              </ThemedText>
            </View>
          </Pressable>
          <View style={styles.headerMenu}>
            <Pressable
              onPress={(e) => {
                e?.stopPropagation?.();
                handleMoreClick();
              }}
              hitSlop={10}
            >
              <ThemedIcon icon={MoreVerticalIcon} variant="muted" size={22} />
            </Pressable>
          </View>
        </View>

        <View style={styles.content}>
          <Animated.Text
            style={[
              styles.titleAnimated,
              { color: theme.text },
              { opacity: titleFade },
            ]}
            numberOfLines={3}
          >
            {titleText}
          </Animated.Text>

          {data?.type === "image" ? (
            // 图集永远按 images 铺 1 / 2 / 3 图，封面在图片类型里不参与
            (data?.images?.length ?? 0) > 0 ? renderMedia() : null
          ) : hasCover ? (
            renderCover()
          ) : (
            renderMedia()
          )}
        </View>

        <View
          style={[
            styles.footer,
            { borderColor: theme.border },
            isLast && { borderBottomWidth: 0 },
          ]}
        >
          <View style={styles.footerInner}>
            <View style={styles.statsItem}>
              <ThemedIcon icon={ViewIcon} variant="muted" size={20} />
              <ThemedText variant="caption">{data?.views}</ThemedText>
            </View>

            <View style={styles.footerRight}>
              <View
                style={[
                  styles.statsItem,
                  totalReactions > 0 && styles.statsItemAbsCenter,
                ]}
              >
                <ThemedIcon
                  icon={MessageCircleMoreIcon}
                  variant="default"
                  size={20}
                />
                <ThemedText size={12}>{commentCount}</ThemedText>
              </View>

              <View style={styles.statsItem}>
                {totalReactions > 0 && (
                  <View style={styles.reactionGroup}>
                    {topReactions.map((reaction, index) => (
                      <AsyncImage
                        key={reaction.type}
                        source={reactionImageMap[reaction.type]}
                        showLoading={false}
                        style={[
                          styles.reactionIcon,
                          { backgroundColor: theme.card },
                          { borderColor: theme.card },
                          index > 0 && styles.reactionIconOverlap,
                        ]}
                      />
                    ))}
                  </View>
                )}
                <ThemedIcon icon={ThumbsUpIcon} variant="default" size={20} />
                <ThemedText size={12}>{data?.likes}</ThemedText>
              </View>
            </View>
          </View>
        </View>
      </Pressable>
      {showShare ? (
        <ShareModal
          ref={shareRef}
          data={shareModalArticle}
          onFollowChange={setAuthorFollowed}
          onClose={() => setShowShare(false)}
          collectionId={collectionId}
          onCollectionChanged={onCollectionChanged}
          onOpenCollection={openCollectionSheet}
        />
      ) : null}
      {collectionMode && (
        <CollectionActionSheet
          visible
          articleId={data?.id ? String(data.id) : undefined}
          mode={collectionMode}
          onClose={() => setCollectionMode(null)}
          onDone={onCollectionChanged}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: 8,
  },
  header: {
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  authorPressable: {
    flexDirection: "row",
    alignItems: "center",
  },
  headerInfo: {
    marginHorizontal: 10,
  },
  headerInfoUser: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  headerMenu: {
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    width: 14,
    height: 14,
  },
  content: {
    paddingHorizontal: 14,
  },
  title: {
    marginVertical: 6,
  },
  summary: {
    marginBottom: 8,
  },
  titleAnimated: {
    fontSize: 16,
    fontWeight: "500",
    marginVertical: 6,
    lineHeight: 22,
  },
  coverContainer: {
    borderRadius: 8,
    overflow: "hidden",
  },
  coverImage: {
    width: "100%",
    aspectRatio: 16 / 9,
  },
  videoBadge: {
    position: "absolute",
    top: "50%",
    left: "50%",
    transform: [{ translateX: -24 }, { translateY: -24 }],
    backgroundColor: "rgba(0,0,0,0.7)",
    borderRadius: 999,
    padding: 12,
  },
  coverBadge: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    position: "absolute",
    bottom: 8,
    right: 8,
    backgroundColor: "rgba(0,0,0,0.6)",
    borderRadius: 20,
    paddingVertical: 1,
    paddingHorizontal: 6,
  },

  imageGrid: {
    flexDirection: "row",
    gap: 2,
    height: 160,
    overflow: "hidden",
  },
  singleImage: {
    width: "100%",
    height: "100%",
  },
  singleImagePressable: {
    width: "80%",
    maxHeight: 280,
    borderRadius: 8,
    overflow: "hidden",
  },
  gridImageLeft: {
    flex: 1,
    borderTopLeftRadius: 8,
    borderBottomLeftRadius: 8,
    overflow: "hidden",
  },
  gridImageRight: {
    flex: 1,
    borderTopRightRadius: 8,
    borderBottomRightRadius: 8,
    overflow: "hidden",
  },
  gridImageFill: {
    width: "100%",
    height: "100%",
  },
  grid3ImageLeft: {
    flex: 1,
    borderTopLeftRadius: 8,
    borderBottomLeftRadius: 8,
    overflow: "hidden",
  },
  grid3ImageMiddle: {
    flex: 1,
  },
  grid3ImageRight: {
    flex: 1,
    borderTopRightRadius: 8,
    borderBottomRightRadius: 8,
    overflow: "hidden",
  },
  imageGrid3: {
    flexDirection: "row",
    gap: 2,
    height: 140,
    overflow: "hidden",
  },
  footer: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderBottomWidth: 0.5,
    flexDirection: "row",
  },
  footerInner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flex: 1,
  },
  footerRight: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    flex: 1,
    gap: 24,
  },
  statsItemAbsCenter: {
    position: "absolute",
    alignSelf: "center",
    left: -18,
    right: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  statsItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  reactionGroup: {
    flexDirection: "row",
    alignItems: "center",
  },
  reactionIcon: {
    width: 20,
    height: 20,
    borderRadius: 8,
    borderWidth: 1,
  },
  reactionIconOverlap: {
    marginLeft: -4,
  },
  actionsGroup: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    gap: 48,
  },
});

export default memo(ArticleCard);
