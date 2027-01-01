import ReactionPicker, { type ReactionAnchor } from "@/components/feedback/ReactionPicker";
import { applyReaction, type ReactionCounts } from "@/lib/articleReaction";
import {
  api,
  DtoArticleReactionRequestReactionTypeEnum,
  isAuthRedirectedError,
} from "@/api";
import { reactArticle } from "@/api/compat";
import { ArticleData } from "@/types/article";
import { TipBubble } from "@/constants/theme";
import ShareModal from "@/components/article/ShareModal";
import CommentComposerModal from "@/components/comment/CommentComposerModal";
import ImageActionSheet, {
  type ImageSaveState,
} from "@/components/media/ImageActionSheet";
import { useConfirm } from "@/hooks/useConfirm";
import { ReportDismissHandle, ReportProvider } from "@/hooks/useReport";
import { useTheme } from "@/hooks/useTheme";
import { useTranslate } from "@/hooks/useTranslate";
import { ensureLoggedInForAction } from "@/lib/authGate";
import { getImageUrl } from "@/lib/image";
import { saveImageToLibrary } from "@/lib/saveImage";
import { useAuthStore } from "@/store/authStore";
import type { ImageSource } from "@/lib/image";
import {
  BottomSheetModal,
  BottomSheetModalProvider,
} from "@gorhom/bottom-sheet";
import { Image } from "expo-image";
import {
  isReactionType,
  type ReactionType,
  REACTION_IMAGES,
  REACTION_LABEL_KEYS,
  REACTION_TYPES,
} from "@/constants/reactions";
import { StatusBar } from "expo-status-bar";
import { useOpenDetail } from "@/hooks/useOpenDetail";
import { useRoute } from "expo-router";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import Message02Icon from "@hugeicons/core-free-icons/Message02Icon";
import PlusSignIcon from "@hugeicons/core-free-icons/PlusSignIcon";
import StarIcon from "@hugeicons/core-free-icons/StarIcon";
import ThumbsUpIcon from "@hugeicons/core-free-icons/ThumbsUpIcon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import HugeIcon, { TOPIC_STROKE_WIDTH } from "@/components/ui/HugeIcon";
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import {
  Animated,
  Keyboard,
  Modal,
  Pressable,
  FlatList,
  Platform,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { GestureHandlerRootView, Gesture, GestureDetector } from "react-native-gesture-handler";
import {
  GestureViewer,
  useGestureViewerEvent,
  useGestureViewerState,
} from "react-native-gesture-image-viewer";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "../ui/Avatar";
import ThemedText from "../ui/ThemedText";

// 实心气泡内的三个点镂空，透出图片底色。
const solidMessageIcon = [
  ["path", {
    fillRule: "evenodd",
    d: Message02Icon[0][1].d + [8, 12, 16].map(
      (x) => `M${x - 1.15} 11.5a1.15 1.15 0 1 0 2.3 0a1.15 1.15 0 1 0 -2.3 0Z`,
    ).join(""),
  }],
] as const;

export type GestureImageViewerItem = {
  imageData?: ImageSource;
  previewUrl: string;
  viewerUrl: string;
  originalUrl?: string;
  width?: number;
  height?: number;
  sizeBytes?: number;
};

export type GestureImageViewerAuthor = {
  avatar?: ImageSource;
  equipped_decorations?: {
    AVATAR_FRAME?: {
      image_url?: string | null;
    } | null;
  } | null;
};

type GestureImageViewerVariant = "article" | "comment";

type GestureImageViewerCommentAction = {
  article_id?: string;
  parent_id?: number | string;
  replyToName?: string;
  is_liked?: boolean;
  likeCount?: number;
  onLike?: () => void;
  onSubmitted?: () => void;
};

type ArticleInteractionPatch = Partial<
  Pick<
    ArticleData,
    "is_liked" | "likes" | "reaction_stats" | "user_reaction" | "is_favorited" | "favorite_count" | "comment_count"
  >
>;

type GestureImageViewerProps = {
  article?: ArticleData | undefined;
  author?: GestureImageViewerAuthor | undefined;
  variant?: GestureImageViewerVariant;
  commentAction?: GestureImageViewerCommentAction;
  images: GestureImageViewerItem[];
  onCommentSubmitted?: () => void;
  onArticleInteractionChange?: (updates: ArticleInteractionPatch) => void;
  children: (helpers: { open: (index?: number) => void }) => ReactNode;
};

// 查看器本体。只在真正打开时挂载 —— 它持有十几个 hook 订阅（安全区、屏幕尺寸、路由参数、登录态、i18n…），列表里每张卡片各挂一份代价很高。
type ViewerModalProps = Omit<GestureImageViewerProps, "children"> & {
  initialIndex: number;
  onClose: () => void;
};

type ViewerChromeProps = {
  id: string;
  images: GestureImageViewerItem[];
  originalUrls: ReadonlySet<string>;
  article?: ArticleData | undefined;
  author?: GestureImageViewerAuthor | undefined;
  variant: GestureImageViewerVariant;
  commentAction?: GestureImageViewerCommentAction;
  visible: boolean;
  articleLiked: boolean;
  articleLikeCount: number;
  articleCommentCount: number;
  articleFavorited: boolean;
  articleFavoriteCount: number;
  articleAuthorFollowed: boolean;
  canOpenCommentComposer: boolean;
  canToggleArticleAuthorFollow: boolean;
  articleLikeLoading: boolean;
  articleFavoriteLoading: boolean;
  showViewArticle: boolean;
  onClose: () => void;
  onOpenShare: () => void;
  onOpenCommentComposer: () => void;
  onOpenOriginal: (url: string, cached?: boolean) => void;
  onOpenArticle: () => void;
  onToggleArticleAuthorFollow: () => void;
  onReaction: (type: ReactionType) => void;
  onArticleFavorite: () => void;
  /** 浮层内任意控件被按下时回调，用于让 viewer 的单击手势别再抢这次点击 */
  onChromeTouchStart: () => void;
};

function formatFileSize(bytes?: number) {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return null;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function ViewerChrome({
  id,
  images,
  originalUrls,
  article,
  author,
  variant,
  commentAction,
  visible,
  articleLiked,
  articleLikeCount,
  articleCommentCount,
  articleFavorited,
  articleFavoriteCount,
  articleAuthorFollowed,
  canOpenCommentComposer,
  canToggleArticleAuthorFollow,
  articleLikeLoading,
  articleFavoriteLoading,
  showViewArticle,
  onClose,
  onOpenShare,
  onOpenCommentComposer,
  onOpenOriginal,
  onOpenArticle,
  onToggleArticleAuthorFollow,
  onReaction,
  onArticleFavorite,
  onChromeTouchStart,
}: ViewerChromeProps) {
  const { t } = useTranslation();
  const { currentIndex, totalCount } = useGestureViewerState(id);
  const likeRef = useRef<View>(null);
  const [anchor, setAnchor] = useState<ReactionAnchor | null>(null);
  const selected = isReactionType(article?.user_reaction)
    ? article.user_reaction
    : articleLiked ? "like" : null;
  const insets = useSafeAreaInsets();
  const [chromeOpacity] = useState(() => new Animated.Value(1));
  const [topTranslateY] = useState(() => new Animated.Value(0));
  const [bottomTranslateY] = useState(() => new Animated.Value(0));
  const [rightTranslateX] = useState(() => new Animated.Value(0));
  const [controlsHidden, setControlsHidden] = useState(!visible);
  const chromeHiddenTargetRef = useRef(!visible);
  const profile = useAuthStore((state) => state.profile);
  const user = useAuthStore((state) => state.user);
  const currentAccount = profile?.id === user?.id ? profile : user;
  const commentAvatarUrl =
    getImageUrl(currentAccount?.avatar, "large") ||
    getImageUrl(user?.avatar, "large");
  const { theme } = useTheme();

  // 文章标题跟随「自动翻译」开关，与列表卡片同一套策略
  const { displayText: articleTitleText, fadeAnim: articleTitleFade } =
    useTranslate(article?.title ?? "", { auto: true });

  const activeImage = images[currentIndex] ?? images[0];
  const originalSize = formatFileSize(activeImage?.sizeBytes);
  const originalUrl = originalSource(activeImage);
  const canUpgrade = originalUrl && originalUrl !== largeSource(activeImage);
  const shouldShowOriginalButton = canUpgrade && !originalUrls.has(originalUrl);

  // 重启后只检查当前图片的磁盘缓存，不扫描整个相册。
  useEffect(() => {
    if (!canUpgrade || !totalCount || !originalUrl || originalUrls.has(originalUrl)) return;
    let cancelled = false;
    Image.getCachePathAsync(originalUrl)
      .then((path) => {
        if (path && !cancelled) onOpenOriginal(originalUrl, true);
      })
      .catch(() => {}); // 无磁盘缓存时保留手动入口
    return () => { cancelled = true; };
  }, [canUpgrade, originalUrl, originalUrls, totalCount, onOpenOriginal]);
  const originalLabel = originalSize
    ? t("imageViewer.viewOriginalWithSize", { size: originalSize })
    : t("imageViewer.viewOriginal");
  const isArticleVariant = variant === "article" && Boolean(article);
  const { width } = useWindowDimensions();
  // 左侧留白 16，右侧预留头像、操作按钮及其点击热区。
  const maxWidth = Math.max(0, width - 16 - 80 - insets.right);
  const reactions = isArticleVariant
    ? REACTION_TYPES.map((type) => ({
        type,
        count: Number(article?.reaction_stats?.[type] ?? 0),
      })).filter(({ count }) => Number.isFinite(count) && count > 0)
    : [];
  const showCommentBar = canOpenCommentComposer || !isArticleVariant;

  const animateChrome = useCallback(
    (hidden: boolean) => {
      if (chromeHiddenTargetRef.current === hidden) {
        return;
      }

      chromeHiddenTargetRef.current = hidden;

      if (!hidden) {
        requestAnimationFrame(() => setControlsHidden(false));
      }

      Animated.parallel([
        Animated.timing(chromeOpacity, {
          toValue: hidden ? 0 : 1,
          duration: hidden ? 160 : 220,
          useNativeDriver: true,
        }),
        Animated.timing(topTranslateY, {
          toValue: hidden ? -14 : 0,
          duration: hidden ? 160 : 220,
          useNativeDriver: true,
        }),
        Animated.timing(bottomTranslateY, {
          toValue: hidden ? 18 : 0,
          duration: hidden ? 160 : 220,
          useNativeDriver: true,
        }),
        Animated.timing(rightTranslateX, {
          toValue: hidden ? 34 : 0,
          duration: hidden ? 160 : 220,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished && hidden) {
          setControlsHidden(true);
        }
      });
    },
    [bottomTranslateY, chromeOpacity, rightTranslateX, topTranslateY],
  );

  useEffect(() => {
    chromeHiddenTargetRef.current = visible;
    animateChrome(!visible);
  }, [animateChrome, visible]);

  useGestureViewerEvent(id, "zoomChange", ({ scale }) => {
    animateChrome(scale > 1.001);
  });

  return (
    // onTouchStart 只在浮层子树内向上冒泡（根节点是 box-none，点在空白处不会经过这里），正好用来标记「这次按下落在控件上」
    <View
      pointerEvents="box-none"
      style={StyleSheet.absoluteFill}
      onTouchStart={onChromeTouchStart}
    >
      <Animated.View
        pointerEvents={controlsHidden ? "none" : "box-none"}
        style={[
          styles.topBar,
          {
            paddingTop: insets.top + 12,
            opacity: chromeOpacity,
            transform: [{ translateY: topTranslateY }],
          },
        ]}
      >
        <Pressable hitSlop={10} onPress={onClose} style={styles.iconButton}>
          <HugeIcon icon={Cancel01Icon} color="#FFFFFF" size={24} strokeWidth={2.25} />
        </Pressable>

        {totalCount > 0 ? (
          <ThemedText color="#FFFFFF" fontWeight="500" size={13}>
            {`${currentIndex + 1}/${totalCount}`}
          </ThemedText>
        ) : (
          <View />
        )}

        {isArticleVariant ? (
          <Pressable
            hitSlop={10}
            onPress={onOpenShare}
            style={styles.iconButton}
          >
            <HugeIcon icon={MoreHorizontalIcon} color="#FFFFFF" size={24} strokeWidth={TOPIC_STROKE_WIDTH} />
          </Pressable>
        ) : (
          <View style={styles.iconButton} />
        )}
      </Animated.View>

      {anchor ? (
        <ReactionPicker
          visible
          anchor={anchor}
          selected={selected}
          onSelect={(type) => {
            setAnchor(null);
            onReaction(type);
          }}
          onClose={() => setAnchor(null)}
        />
      ) : null}

      {isArticleVariant ? (
        <Animated.View
          pointerEvents={controlsHidden ? "none" : "box-none"}
          style={[
            styles.rightRail,
            {
              bottom: insets.bottom + 100,
              opacity: chromeOpacity,
              transform: [{ translateX: rightTranslateX }],
            },
          ]}
        >
          <Pressable
            disabled={!canToggleArticleAuthorFollow}
            hitSlop={10}
            onPress={onToggleArticleAuthorFollow}
            style={styles.avatarAction}
          >
            <Avatar
              size={46}
              border
              rounded
              uri={author?.avatar ?? undefined}
              avatarFrameUri={
                author?.equipped_decorations?.AVATAR_FRAME?.image_url ?? undefined
              }
            />
            <View style={[styles.avatarPlus, { backgroundColor: theme.primary }]}>
              {articleAuthorFollowed ? (
                <HugeIcon icon={Tick02Icon} color="white" size={16} strokeWidth={3} />
              ) : (
                <HugeIcon icon={PlusSignIcon} color="white" size={16} />
              )}
            </View>
          </Pressable>

          <Pressable
            hitSlop={10}
            disabled={articleLikeLoading}
            ref={likeRef}
            onPressIn={onChromeTouchStart}
            onPress={() => onReaction("like")}
            delayLongPress={320}
            onLongPress={() => {
              onChromeTouchStart();
              likeRef.current?.measureInWindow((x, y, width, height) =>
                setAnchor({ x, y, width, height }),
              );
            }}
            style={styles.railAction}
          >
            <HugeIcon
              icon={ThumbsUpIcon}
              color={articleLiked ? theme.primary : "white"}
              strokeWidth={0}
              fill={articleLiked ? theme.primary : "white"}
              size={28}
            />
            <ThemedText
              color={articleLiked ? theme.primary : "white"}
              size={12}
            >
              {articleLikeCount}
            </ThemedText>
          </Pressable>

          <Pressable
            hitSlop={10}
            disabled={!canOpenCommentComposer}
            onPress={onOpenCommentComposer}
            style={styles.railAction}
          >
            <HugeIcon icon={solidMessageIcon} strokeWidth={0} fill="white" size={28} />
            <ThemedText color="white" size={12}>
              {articleCommentCount}
            </ThemedText>
          </Pressable>

          <Pressable
            hitSlop={10}
            disabled={articleFavoriteLoading}
            onPress={onArticleFavorite}
            style={styles.railAction}
          >
            <HugeIcon
              icon={StarIcon}
              color={articleFavorited ? theme.primary : "white"}
              strokeWidth={0}
              fill={articleFavorited ? theme.primary : "white"}
              size={28}
            />
            <ThemedText
              color={articleFavorited ? theme.primary : "white"}
              size={12}
            >
              {articleFavoriteCount}
            </ThemedText>
          </Pressable>
        </Animated.View>
      ) : null}

      <Animated.View
        pointerEvents={controlsHidden ? "none" : "box-none"}
        style={[
          styles.bottomBar,
          {
            paddingBottom: Math.max(insets.bottom, 16),
            opacity: chromeOpacity,
            transform: [{ translateY: bottomTranslateY }],
          },
        ]}
      >
        {shouldShowOriginalButton ? (
          <Pressable
            hitSlop={10}
            onPress={() => onOpenOriginal(originalUrl)}
            style={[
              styles.originalButton,
              isArticleVariant ? { maxWidth } : styles.originalButtonCentered,
            ]}
          >
            <ThemedText color="#FFFFFF" size={12} lineHeight={16}>
              {originalLabel}
            </ThemedText>
          </Pressable>
        ) : null}

        {isArticleVariant ? (
          <View pointerEvents="box-none" style={[styles.articleTitleRow, { maxWidth }]}>
            <Animated.Text
              pointerEvents="none"
              numberOfLines={2}
              style={[
                styles.articleTitle,
                { color: "white", opacity: articleTitleFade },
              ]}
            >
              {articleTitleText}
            </Animated.Text>
            {showViewArticle ? (
              <Pressable hitSlop={8} onPress={onOpenArticle}>
                <ThemedText color={theme.primary}>
                  {t("imageViewer.viewArticle")}
                </ThemedText>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {reactions.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={[styles.reactionScroll, { maxWidth }]}
            contentContainerStyle={styles.reactionList}
          >
            {reactions.map(({ type, count }) => (
              <Pressable
                key={type}
                accessibilityRole="button"
                accessibilityState={{ selected: selected === type }}
                disabled={articleLikeLoading}
                onPress={() => onReaction(type)}
                accessibilityLabel={`${t(REACTION_LABEL_KEYS[type])} ${count}`}
                style={({ pressed }) => [
                  styles.reactionChip,
                  selected === type && { borderColor: theme.primary },
                  pressed && { opacity: 0.65 },
                ]}
              >
                <Image source={REACTION_IMAGES[type]} style={styles.reactionIcon} />
                <ThemedText color="white" size={12} lineHeight={16}>
                  {count}
                </ThemedText>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}

        {showCommentBar ? (
          <View style={styles.commentActionRow}>
            <Pressable
              disabled={!canOpenCommentComposer}
              style={[
                styles.commentInputStub,
                !canOpenCommentComposer && styles.commentInputStubDisabled,
              ]}
              onPress={onOpenCommentComposer}
            >
              <Avatar uri={commentAvatarUrl} size={24} />
              <ThemedText color="white">
                {t("commentComposer.placeholder")}
              </ThemedText>
            </Pressable>
            {!isArticleVariant ? (
              <Pressable
                hitSlop={8}
                style={styles.commentLikeButton}
                onPress={commentAction?.onLike}
              >
                <HugeIcon
                  icon={ThumbsUpIcon}
                  color={commentAction?.is_liked ? theme.primary : "white"}
                  strokeWidth={0}
                  fill={commentAction?.is_liked ? theme.primary : "white"}
                  size={22}
                />
                <ThemedText color="white" size={12}>
                  {commentAction?.likeCount ?? 0}
                </ThemedText>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </Animated.View>
    </View>
  );
}

function originalSource(item?: GestureImageViewerItem) {
  return getImageUrl(item?.imageData, "original") || item?.originalUrl || "";
}

function largeSource(item?: GestureImageViewerItem) {
  return getImageUrl(item?.imageData, "large") || item?.viewerUrl || "";
}

// 只记住成功显示的地址，不持有解码后的位图，也不依赖相册下标。
const viewedOriginals = new Set<string>();

function rememberOriginal(url: string) {
  if (url.length > 4096 || url.startsWith("data:")) return;
  viewedOriginals.delete(url);
  viewedOriginals.add(url);
  if (viewedOriginals.size > 256) {
    const oldest = viewedOriginals.values().next().value;
    if (oldest) viewedOriginals.delete(oldest);
  }
}

const ViewerImage = memo(function ViewerImage({
  item, index, original, onImageTouchStart, onLongPress, onOriginalError, viewerId,
}: {
  item: GestureImageViewerItem;
  index: number;
  original: boolean;
  viewerId: string;
  onImageTouchStart: (index: number) => void;
  onLongPress: (index: number) => void;
  onOriginalError: (url: string) => void;
}) {
  const gesture = useMemo(() =>
    Gesture.LongPress().minDuration(450).maxDistance(12).runOnJS(true)
      .onStart(() => onLongPress(index)), [index, onLongPress]);
  const url = originalSource(item);
  const large = largeSource(item);
  const { currentIndex, totalCount } = useGestureViewerState(viewerId);
  const active = totalCount > 0 && currentIndex === index;
  const upgraded = active && original && url !== large;
  const uri = upgraded ? url : large;
  // 超大图保留系统降采样，避免一次分配过大的 Android 位图。
  const oversized = (item.width ?? 0) * (item.height ?? 0) > 20_000_000;
  return (
    <GestureDetector gesture={gesture}>
      <View
        style={styles.viewerImage}
        collapsable={false}
        onTouchStart={(event) => {
          if (event.nativeEvent.touches.length === 1) onImageTouchStart(index);
        }}
      >
        <Image
          source={{ uri }}
          cachePolicy={uri === url ? "disk" : "memory-disk"}
          allowDownscaling={!active || uri !== url || oversized}
          onLoad={upgraded ? () => rememberOriginal(url) : undefined}
          onError={upgraded ? () => onOriginalError(url) : undefined}
          contentFit="contain"
          style={styles.viewerImage}
        />
      </View>
    </GestureDetector>
  );
});

function ViewerModal({
  images,
  article,
  author,
  variant = "article",
  commentAction,
  onCommentSubmitted,
  onArticleInteractionChange,
  initialIndex,
  onClose,
}: ViewerModalProps) {
  const rawId = useId();
  const viewerId = useMemo(
    () => `gesture-image-viewer-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`,
    [rawId],
  );
  const { t } = useTranslation();
  const {
    dismiss: dismissConfirm,
    visible: confirmVisible,
    consumeCancelCloseGuard,
  } = useConfirm();
  const insets = useSafeAreaInsets();
  const { width: viewportWidth, height: viewportHeight } = useWindowDimensions();
  const openDetail = useOpenDetail();
  const route = useRoute();
  const currentUserId = useAuthStore(
    (state) => state.profile?.id ?? state.user?.id,
  );
  const isLoggedIn = useAuthStore((state) => state.isLoggedIn);

  const [chromeVisible, setChromeVisible] = useState(true);
  const [originalUrls, setOriginalUrls] = useState(
    () => new Set(images.map(originalSource).filter((url) => viewedOriginals.has(url))),
  );
  const failedOriginals = useRef(new Set<string>());
  const [showShare, setShowShare] = useState(false);
  const [showCommentComposer, setShowCommentComposer] = useState(false);
  const [saveSheetOpen, setSaveSheetOpen] = useState(false);
  const [saveTargetIndex, setSaveTargetIndex] = useState(0);
  const [saveState, setSaveState] = useState<ImageSaveState>("idle");
  const [reportSheetOpen, setReportSheetOpen] = useState(false);
  const [articleLikeLoading, setArticleLikeLoading] = useState(false);
  const [articleFavoriteLoading, setArticleFavoriteLoading] = useState(false);
  const [articleAuthorFollowLoading, setArticleAuthorFollowLoading] =
    useState(false);
  const [articleAuthorFollowState, setArticleAuthorFollowState] = useState(() => ({
    author_id: article?.author?.id,
    is_followed: article?.author?.is_followed ?? false,
  }));
  const reactionPending = useRef(false);
  const [articleInteraction, setArticleInteraction] = useState(() => ({
    is_liked: article?.is_liked ?? false,
    likes: article?.likes ?? 0,
    reaction_stats: article?.reaction_stats,
    user_reaction: article?.user_reaction,
    is_favorited: article?.is_favorited ?? false,
    favorite_count: article?.favorite_count ?? 0,
    comment_count: article?.comment_count ?? 0,
  }));

  // 失败提示只能画在 Modal 里面：root 层的 ToastProvider 会被原生 Modal 盖住，系统 Alert 又和全站样式不统一。
  const [hint, setHint] = useState<string | null>(null);
  // 用 useState 的惰性初始化而不是 useRef(...).current，避免渲染期读 ref
  const [hintOpacity] = useState(() => new Animated.Value(0));
  const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showHint = useCallback(
    (message: string) => {
      if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
      setHint(message);
      Animated.timing(hintOpacity, {
        toValue: 1,
        duration: 150,
        useNativeDriver: true,
      }).start();
      hintTimerRef.current = setTimeout(() => {
        Animated.timing(hintOpacity, {
          toValue: 0,
          duration: 200,
          useNativeDriver: true,
        }).start(({ finished }) => {
          if (finished) setHint(null);
        });
      }, 2000);
    },
    [hintOpacity],
  );

  useEffect(() => {
    return () => {
      if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
    };
  }, []);

  // 注意 onSingleTap 要等双击判定失败后才回调（开了双击缩放，会晚几百毫秒），所以不能按「触摸起点 + 固定时间窗」判断，只能按「一次消费」。
  const chromeTouchGuardRef = useRef(false);
  const chromeTouchGuardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  // 原生长按识别器也可能收到浮层下面的触摸。只接受实际命中图片的那次按下，
  // 不依赖单击防穿透的超时，下一次按图可以立即长按保存。
  const imageTouchIndex = useRef<number | null>(null);
  const markImageTouch = useCallback((index: number) => {
    imageTouchIndex.current = index;
    chromeTouchGuardRef.current = false;
  }, []);

  const markChromeTouch = useCallback(() => {
    imageTouchIndex.current = null;
    chromeTouchGuardRef.current = true;
    if (chromeTouchGuardTimerRef.current) {
      clearTimeout(chromeTouchGuardTimerRef.current);
    }
    chromeTouchGuardTimerRef.current = setTimeout(() => {
      chromeTouchGuardRef.current = false;
      chromeTouchGuardTimerRef.current = null;
    }, 1200);
  }, []);

  const handleViewerSingleTap = useCallback(() => {
    if (chromeTouchGuardRef.current) {
      chromeTouchGuardRef.current = false;
      if (chromeTouchGuardTimerRef.current) {
        clearTimeout(chromeTouchGuardTimerRef.current);
        chromeTouchGuardTimerRef.current = null;
      }
      return;
    }

    setChromeVisible((current) => !current);
  }, []);

  useEffect(() => {
    return () => {
      if (chromeTouchGuardTimerRef.current) {
        clearTimeout(chromeTouchGuardTimerRef.current);
      }
    };
  }, []);

  const shareRef = useRef<BottomSheetModal>(null);
  const commentComposerRef = useRef<BottomSheetModal>(null);
  const saveSheetRef = useRef<BottomSheetModal>(null);
  // 保存成功后让「已保存到相册」停留一下再收面板，不然一瞬间就消失等于没有反馈
  const saveDoneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keyboardVisibleRef = useRef(false);
  // 举报 sheet 挂在 Modal 里的 ReportProvider 上，这里只留一个收起它的入口：原生 Modal 会吞掉 Android 返回键
  const reportDismissRef = useRef<(() => void) | null>(null);
  const registerReportDismiss = useCallback((dismiss: (() => void) | null) => {
    reportDismissRef.current = dismiss;
  }, []);
  const composerArticleId =
    variant === "comment" ? commentAction?.article_id : article?.id;
  const canOpenCommentComposer = Boolean(composerArticleId);
  const articleAuthorId = article?.author?.id;
  const canToggleArticleAuthorFollow =
    Boolean(articleAuthorId) &&
    isLoggedIn &&
    !articleAuthorFollowLoading &&
    !!currentUserId &&
    String(currentUserId) !== String(articleAuthorId);
  const articleAuthorFollowed =
    articleAuthorFollowState.author_id === articleAuthorId
      ? articleAuthorFollowState.is_followed
      : (article?.author?.is_followed ?? false);
  const resolvedArticle = useMemo(() => {
    if (!article?.author) {
      return article;
    }

    return {
      ...article,
      author: {
        ...article.author,
        is_followed: articleAuthorFollowed,
      },
    };
  }, [article, articleAuthorFollowed]);

  const viewerTopInset =
    variant === "article"
      ? Math.max(insets.top + 72, 96)
      : Math.max(insets.top + 56, 84);
  const viewerBottomInset =
    variant === "article"
      ? Math.max(insets.bottom + 168, 192)
      : Math.max(insets.bottom + 112, 136);
  const viewerHeight = Math.max(
    260,
    viewportHeight - viewerTopInset - viewerBottomInset,
  );

  useEffect(() => {
    const showSubscription = Keyboard.addListener("keyboardDidShow", () => {
      keyboardVisibleRef.current = true;
    });
    const hideSubscription = Keyboard.addListener("keyboardDidHide", () => {
      keyboardVisibleRef.current = false;
    });

    return () => {
      keyboardVisibleRef.current = false;
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, []);

  // 这个组件只在打开时挂载，卸载即丢弃全部内部状态，因此关闭时不需要手动重置 chromeVisible / originalUrls / showShare。
  const close = useCallback(() => {
    if (reportSheetOpen) {
      reportDismissRef.current?.();
    }
    if (showShare) {
      shareRef.current?.dismiss();
    }
    if (showCommentComposer) {
      commentComposerRef.current?.dismiss();
    }
    if (saveSheetOpen) {
      saveSheetRef.current?.dismiss();
    }
    onClose();
  }, [onClose, reportSheetOpen, saveSheetOpen, showCommentComposer, showShare]);

  const handleRequestClose = useCallback(() => {
    if (consumeCancelCloseGuard()) {
      return;
    }

    if (keyboardVisibleRef.current) {
      Keyboard.dismiss();
      return;
    }

    if (confirmVisible) {
      dismissConfirm();
      return;
    }

    if (reportSheetOpen) {
      reportDismissRef.current?.();
      return;
    }

    if (saveSheetOpen) {
      saveSheetRef.current?.dismiss();
      return;
    }

    if (showCommentComposer) {
      commentComposerRef.current?.dismiss();
      return;
    }

    if (showShare) {
      shareRef.current?.dismiss();
      return;
    }

    close();
  }, [
    close,
    confirmVisible,
    consumeCancelCloseGuard,
    dismissConfirm,
    reportSheetOpen,
    saveSheetOpen,
    showCommentComposer,
    showShare,
  ]);

  const handleOpenShare = useCallback(() => {
    if (!resolvedArticle) {
      return;
    }

    setShowShare(true);
    requestAnimationFrame(() => {
      shareRef.current?.present();
    });
  }, [resolvedArticle]);

  const handleOpenCommentComposer = useCallback(() => {
    if (!composerArticleId || showCommentComposer) {
      return;
    }

    setShowCommentComposer(true);
    requestAnimationFrame(() => {
      commentComposerRef.current?.present();
    });
  }, [composerArticleId, showCommentComposer]);

  const isCurrentArticle = route.name === "article/[id]" &&
    (route.params as { id?: string } | undefined)?.id === String(resolvedArticle?.id);

  const handleOpenArticle = useCallback(() => {
    if (!resolvedArticle?.id) {
      return;
    }

    close();

    if (isCurrentArticle) {
      return;
    }

    openDetail("/article/[id]", String(resolvedArticle.id), {
      author: JSON.stringify(resolvedArticle.author),
    });
  }, [close, isCurrentArticle, resolvedArticle, openDetail]);

  const handleToggleArticleAuthorFollow = useCallback(async () => {
    if (
      !article?.author?.id ||
      articleAuthorFollowLoading ||
      String(currentUserId) === String(article.author.id)
    ) {
      return;
    }

    const nextFollowed = !articleAuthorFollowed;
    setArticleAuthorFollowLoading(true);

    try {
      if (nextFollowed) {
        await api.userControllerFollow({ id: String(article.author.id) });
      } else {
        await api.userControllerUnfollow({ id: String(article.author.id) });
      }

      setArticleAuthorFollowState({
        author_id: article.author.id,
        is_followed: nextFollowed,
      });
    } catch (error) {
      if (isAuthRedirectedError(error)) {
        return;
      }

    } finally {
      setArticleAuthorFollowLoading(false);
    }
  }, [
    article,
    articleAuthorFollowLoading,
    articleAuthorFollowed,
    currentUserId,
  ]);

  const handleReaction = useCallback(async (next: ReactionType) => {
    if (!article?.id || reactionPending.current || !ensureLoggedInForAction()) return;
    const { is_liked, likes, reaction_stats, user_reaction } = articleInteraction;
    const before = { is_liked, likes, reaction_stats, user_reaction };
    const result = applyReaction({
      reactionStats: reaction_stats as ReactionCounts | undefined,
      userReaction: isReactionType(user_reaction) ? user_reaction : is_liked ? "like" : null,
      likes,
      next,
    });
    const update = (patch: typeof before) => {
      setArticleInteraction((current) => ({ ...current, ...patch }));
      onArticleInteractionChange?.(patch);
    };

    reactionPending.current = true;
    setArticleLikeLoading(true);
    try {
      update({
        is_liked: result.isLiked,
        likes: result.likes,
        reaction_stats: result.reactionStats as ArticleData["reaction_stats"],
        user_reaction: result.userReaction ?? "",
      });
      if (result.userReaction) {
        await reactArticle(
          String(article.id),
          result.userReaction as DtoArticleReactionRequestReactionTypeEnum,
        );
      } else {
        await api.articleControllerDislikeArticle({ id: String(article.id) });
      }
    } catch (error) {
      update(before);
      if (!isAuthRedirectedError(error)) showHint(t("article.actionFailed"));
    } finally {
      reactionPending.current = false;
      setArticleLikeLoading(false);
    }
  }, [article, articleInteraction, onArticleInteractionChange, showHint, t]);

  const handleArticleFavorite = useCallback(async () => {
    if (!article?.id || articleFavoriteLoading) {
      return;
    }
    // 未登录直接引导登录，不先翻本地状态
    if (!ensureLoggedInForAction()) {
      return;
    }

    const previousState = {
      is_favorited: articleInteraction.is_favorited,
      favorite_count: articleInteraction.favorite_count,
    };
    const nextFavorited = !previousState.is_favorited;
    const nextFavoriteCount = Math.max(
      0,
      previousState.favorite_count + (nextFavorited ? 1 : -1),
    );

    setArticleFavoriteLoading(true);
    setArticleInteraction((current) => ({
      ...current,
      is_favorited: nextFavorited,
      favorite_count: nextFavoriteCount,
    }));
    onArticleInteractionChange?.({
      is_favorited: nextFavorited,
      favorite_count: nextFavoriteCount,
    });

    try {
      if (nextFavorited) {
        await api.articleControllerFavoriteArticle({ id: String(article.id) });
      } else {
        await api.articleControllerUnfavoriteArticle({ id: String(article.id) });
      }
    } catch (error) {
      setArticleInteraction((current) => ({
        ...current,
        is_favorited: previousState.is_favorited,
        favorite_count: previousState.favorite_count,
      }));
      onArticleInteractionChange?.(previousState);
      if (isAuthRedirectedError(error)) {
        return;
      }
    } finally {
      setArticleFavoriteLoading(false);
    }
  }, [
    article,
    articleFavoriteLoading,
    articleInteraction.favorite_count,
    articleInteraction.is_favorited,
    onArticleInteractionChange,
  ]);

  const handleViewerCommentSubmitted = useCallback(() => {
    if (variant === "comment") {
      commentAction?.onSubmitted?.();
      return;
    }

    const nextCommentCount = articleInteraction.comment_count + 1;
    setArticleInteraction((current) => ({
      ...current,
      comment_count: nextCommentCount,
    }));
    onCommentSubmitted?.();
  }, [
    articleInteraction.comment_count,
    commentAction,
    onCommentSubmitted,
    variant,
  ]);

  const handleOpenOriginal = useCallback((url: string, cached = false) => {
    if (cached && failedOriginals.current.has(url)) return;
    setOriginalUrls((prev) => prev.has(url) ? prev : new Set(prev).add(url));
  }, []);

  const handleOriginalError = useCallback((url: string) => {
    viewedOriginals.delete(url);
    failedOriginals.current.add(url);
    setOriginalUrls((prev) => {
      const next = new Set(prev);
      next.delete(url);
      return next;
    });
    showHint(t("imageViewer.originalFailed"));
  }, [showHint, t]);

  const handleLongPressImage = useCallback((index: number) => {
    if (imageTouchIndex.current !== index) return;
    imageTouchIndex.current = null;
    setSaveTargetIndex(index);
    setSaveState("idle");
    setSaveSheetOpen(true);
  }, []);

  // 打开面板统一在这里 present：长按回调会被 useMemo 捕获，里面碰 ref 会被 React Compiler 拦下
  useEffect(() => {
    if (!saveSheetOpen) {
      return;
    }

    if (saveDoneTimerRef.current) {
      clearTimeout(saveDoneTimerRef.current);
      saveDoneTimerRef.current = null;
    }
    saveSheetRef.current?.present();
  }, [saveSheetOpen]);

  // 存原图，没有原图才退到查看器那张
  const handleSaveImage = useCallback(async () => {
    if (saveState !== "idle") {
      return;
    }

    const target = images[saveTargetIndex];
    const url = originalSource(target) || largeSource(target);

    if (!url) {
      showHint(t("imageViewer.saveFailed"));
      return;
    }

    setSaveState("saving");
    const result = await saveImageToLibrary(url);

    if (result === "saved") {
      setSaveState("saved");
      saveDoneTimerRef.current = setTimeout(() => {
        saveDoneTimerRef.current = null;
        saveSheetRef.current?.dismiss();
      }, 900);
      return;
    }

    setSaveState("idle");
    saveSheetRef.current?.dismiss();
    showHint(
      result === "denied"
        ? t("imageViewer.saveDenied")
        : t("imageViewer.saveFailed"),
    );
  }, [images, saveState, saveTargetIndex, showHint, t]);

  const renderItem = useCallback(
    (item: GestureImageViewerItem, index: number) => (
      <ViewerImage
        item={item}
        viewerId={viewerId}
        index={index}
        original={originalUrls.has(originalSource(item))}
        onImageTouchStart={markImageTouch}
        onLongPress={handleLongPressImage}
        onOriginalError={handleOriginalError}
      />
    ),
    [handleLongPressImage, handleOriginalError, markImageTouch, originalUrls, viewerId],
  );

  return (
    <>
      <Modal
        transparent
        visible
        animationType="none"
        statusBarTranslucent
        presentationStyle="overFullScreen"
        onRequestClose={handleRequestClose}
      >
        {/* 跟查看器一起挂载，别等图片加载或弹窗动画完成才切白色图标。 */}
        <StatusBar style="light" animated={false} />
        {/* Android 原生 Modal 会切断根节点 GestureHandlerRootView，必须在这里补一层 */}
        <GestureHandlerRootView style={styles.modalRoot}>
          <BottomSheetModalProvider>
            <View style={styles.modalRoot}>
            <GestureViewer
              id={viewerId}
              data={images}
              initialIndex={initialIndex}
              onDismiss={close}
              width={viewportWidth}
              height={viewerHeight}
              onSingleTap={handleViewerSingleTap}
              renderItem={renderItem}
              ListComponent={FlatList}
              listProps={{ initialNumToRender: 1, removeClippedSubviews: false }}
              backdropStyle={styles.backdrop}
              containerStyle={[
                styles.viewerContainer,
                { marginTop: viewerTopInset },
              ]}
              dismiss={{
                enabled: true,
              }}
              enableHorizontalSwipe={images.length > 1}
              enableDoubleTapZoom
              enablePinchZoom
              maxZoomScale={3}
            />

            <ViewerChrome
              id={viewerId}
              article={resolvedArticle && { ...resolvedArticle, ...articleInteraction }}
              author={author}
              variant={variant}
              commentAction={commentAction}
              images={images}
              originalUrls={originalUrls}
              visible={chromeVisible}
              articleLiked={articleInteraction.is_liked}
              articleLikeCount={articleInteraction.likes}
              articleCommentCount={articleInteraction.comment_count}
              articleFavorited={articleInteraction.is_favorited}
              articleFavoriteCount={articleInteraction.favorite_count}
              articleAuthorFollowed={articleAuthorFollowed}
              canOpenCommentComposer={canOpenCommentComposer}
              canToggleArticleAuthorFollow={canToggleArticleAuthorFollow}
              articleLikeLoading={articleLikeLoading}
              articleFavoriteLoading={articleFavoriteLoading}
              showViewArticle={!isCurrentArticle}
              onClose={close}
              onOpenShare={handleOpenShare}
              onOpenCommentComposer={handleOpenCommentComposer}
              onOpenOriginal={handleOpenOriginal}
              onOpenArticle={handleOpenArticle}
              onToggleArticleAuthorFollow={handleToggleArticleAuthorFollow}
              onReaction={handleReaction}
              onArticleFavorite={handleArticleFavorite}
              onChromeTouchStart={markChromeTouch}
            />

            {/* 失败提示画在 Modal 里：root 层 toast 会被原生 Modal 盖住 */}
            {hint ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.hintWrap,
                  {
                    bottom: viewerBottomInset + 12,
                    opacity: hintOpacity,
                  },
                ]}
              >
                <View style={styles.hintBubble}>
                  <ThemedText
                    size={14}
                    lineHeight={20}
                    color={TipBubble.color}
                    style={styles.hintText}
                  >
                    {hint}
                  </ThemedText>
                </View>
              </Animated.View>
            ) : null}

            <View pointerEvents="none" style={styles.bottomFadeWrap}>
              <View
                style={[
                  styles.bottomFade,
                  {
                    opacity: 0.08,
                  },
                ]}
              />
            </View>

            {/* 举报 sheet 需挂在原生 Modal 内部，否则会渲染到 Modal 之下 */}
            <ReportProvider onVisibilityChange={setReportSheetOpen}>
              <ReportDismissHandle register={registerReportDismiss} />
              <ShareModal
                ref={shareRef}
                data={showShare ? resolvedArticle : undefined}
                onError={showHint}
                onFollowChange={(isFollowed) =>
                  setArticleAuthorFollowState({
                    author_id: articleAuthorId,
                    is_followed: isFollowed,
                  })
                }
                onClose={() => setShowShare(false)}
              />
            </ReportProvider>
            <ImageActionSheet
              ref={saveSheetRef}
              state={saveState}
              onSave={handleSaveImage}
              onClose={() => {
                if (saveDoneTimerRef.current) {
                  clearTimeout(saveDoneTimerRef.current);
                  saveDoneTimerRef.current = null;
                }
                setSaveSheetOpen(false);
                setSaveState("idle");
              }}
            />
            <CommentComposerModal
              ref={commentComposerRef}
              articleId={
                showCommentComposer && composerArticleId
                  ? String(composerArticleId)
                  : undefined
              }
              parentId={
                showCommentComposer ? commentAction?.parent_id : undefined
              }
              replyToName={
                showCommentComposer ? commentAction?.replyToName : undefined
              }
              onClose={() => setShowCommentComposer(false)}
              onSubmitted={handleViewerCommentSubmitted}
            />
            </View>
          </BottomSheetModalProvider>
        </GestureHandlerRootView>
      </Modal>
    </>
  );
}

function GestureImageViewer({
  images,
  children,
  ...rest
}: GestureImageViewerProps) {
  // 打开之前不挂载 ViewerModal：列表里每张卡片就只剩两个 state。
  const [openedIndex, setOpenedIndex] = useState<number | null>(null);

  const open = useCallback(
    (index = 0) => {
      if (!images.length) {
        return;
      }
      // Android Dialog 在 show 时复制 Activity 的图标颜色，必须在创建弹窗之前设置。
      if (Platform.OS === "android") StatusBar.setStyle("light", false);
      setOpenedIndex(index);
    },
    [images.length],
  );

  const close = useCallback(() => setOpenedIndex(null), []);

  return (
    <>
      {children({ open })}
      {openedIndex !== null ? (
        <ViewerModal
          {...rest}
          images={images}
          initialIndex={openedIndex}
          onClose={close}
        />
      ) : null}
    </>
  );
}

const controlBackground = "rgba(70, 70, 70, 0.6)";

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    backgroundColor: "#000000",
  },
  hintWrap: {
    position: "absolute",
    left: 24,
    right: 24,
    alignItems: "center",
    zIndex: 30,
  },
  hintBubble: {
    maxWidth: "100%",
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: TipBubble.backgroundColor,
  },
  hintText: {
    textAlign: "center",
  },
  viewerContainer: {
    alignSelf: "center",
  },
  backdrop: {
    backgroundColor: "#000000",
  },
  viewerImage: {
    width: "100%",
    height: "100%",
  },
  topBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
  },
  iconButton: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  rightRail: {
    position: "absolute",
    right: 16,
    gap: 16,
    alignItems: "center",
  },
  avatarAction: {
    position: "relative",
  },
  avatarPlus: {
    position: "absolute",
    bottom: -5,
    left: "50%",
    width: 20,
    height: 20,
    borderWidth: 1,
    borderColor: "white",
    borderRadius: 999,
    padding: 2,
    alignItems: "center",
    justifyContent: "center",
    transform: [{ translateX: -10 }],
  },
  railAction: {
    alignItems: "center",
    gap: 4,
  },
  bottomBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    gap: 8,
  },
  originalButton: {
    alignSelf: "flex-start",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
    backgroundColor: controlBackground,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  originalButtonCentered: {
    alignSelf: "center",
  },
  articleTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  articleTitle: {
    flex: 1,
    fontSize: 14,
  },
  reactionScroll: {
    alignSelf: "flex-start",
    flexGrow: 0,
  },
  reactionList: {
    gap: 6,
  },
  reactionChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: "transparent",
    backgroundColor: controlBackground,
  },
  reactionIcon: {
    width: 16,
    height: 16,
  },
  commentActionRow: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 10,
  },
  commentInputStub: {
    flex: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: controlBackground,
  },
  commentInputStubDisabled: {
    opacity: 0.6,
  },
  commentLikeButton: {
    minWidth: 54,
    height: "100%",
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    backgroundColor: controlBackground,
  },
  bottomFadeWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 140,
    justifyContent: "flex-end",
  },
  bottomFade: {
    height: 140,
  },
});

export default memo(GestureImageViewer);
