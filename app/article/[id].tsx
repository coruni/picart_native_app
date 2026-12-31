import {
  api,
  isAuthRedirectedError,
} from "@/api";
import ArticleBottomBar from "@/components/article/ArticleBottomBar";
import ArticleCollectionNav from "@/components/article/ArticleCollectionNav";
import ArticleHeader from "@/components/article/ArticleHeader";
import ArticleSwiper from "@/components/article/ArticleSwiper";
import ArticleVideoPlayer from "@/components/article/ArticleVideoPlayer";
import ArticleActions from "@/components/article/ReactionsStats";
import { ArticleCache } from "@/hooks/useArticleCache";
import { useTheme } from "@/hooks/useTheme";
import { useToast } from "@/hooks/useToast";
import { useTranslate } from "@/hooks/useTranslate";
import {
  getCachedTranslation,
  getCurrentTargetLang,
  getDetectedLang,
  hasTranslatableContent,
  translateHtml,
} from "@/lib/translate";
import { useSettingsStore } from "@/store/settingsStore";
import { router, useLocalSearchParams } from "expo-router";

import MicroSoftPng from "@/assets/images/microsoft-color.png";
import ArticleCommentList, {
  ArticleCommentListLabel,
  type CommentSortKey,
} from "@/components/comment/ArticleCommentList";
import ArticleHtmlWebView from "@/components/article/ArticleHtmlWebView";
import AsyncImage from "@/components/ui/AsyncImage";
import Loading from "@/components/ui/Loading";
import ThemedText from "@/components/ui/ThemedText";
import { formatRelativeTime } from "@/lib/time";
import { getImageUrl, hasImage } from "@/lib/image";
import { useAuthStore } from "@/store/authStore";
import type { ArticleData } from "@/types/article";
import BanIcon from "@hugeicons/core-free-icons/BanIcon";
import Clock01Icon from "@hugeicons/core-free-icons/Clock01Icon";
import ViewIcon from "@hugeicons/core-free-icons/ViewIcon";
import Forward01Icon from "@hugeicons/core-free-icons/Forward01Icon";
import HugeIcon from "@/components/ui/HugeIcon";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { useTranslation } from "react-i18next";
import {
  Animated,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
const PADDING_H = 16;

function getComparableArticleImageValue(image: ArticleData["images"][number]) {
  if (typeof image === "string") {
    return image;
  }

  return {
    origin: image.origin,
    large: image.large,
    medium: image.medium,
    small: image.small,
    original: image.original,
    url: image.url,
    width: image.width,
    height: image.height,
    size: image.size,
    thumbnails: image.thumbnails,
  };
}

function getArticleRenderSignature(article?: Partial<ArticleData>) {
  if (!article) return "";

  return JSON.stringify({
    title: article.title ?? "",
    content: article.content ?? "",
    type: article.type ?? "",
    cover: article.cover ?? "",
    video_url: article.video_url ?? "",
    image_count: (article.images ?? []).length,
    images: (article.images ?? []).map(getComparableArticleImageValue),
  });
}

function getArticleAuthorSignature(author?: ArticleData["author"]) {
  if (!author) return "";

  return JSON.stringify({
    id: author.id,
    username: author.username,
    nickname: author.nickname,
    avatar: author.avatar,
    is_followed: author.is_followed,
    equipped_decorations: author.equipped_decorations,
  });
}

function mergeArticlePreservingContent(
  current: ArticleData | undefined,
  incoming: ArticleData,
) {
  if (!current || String(current.id) !== String(incoming.id)) {
    return incoming;
  }

  const hasSameRenderContent =
    getArticleRenderSignature(current) === getArticleRenderSignature(incoming);
  const hasSameAuthor =
    getArticleAuthorSignature(current.author) ===
    getArticleAuthorSignature(incoming.author);

  if (!hasSameRenderContent && !hasSameAuthor) {
    return incoming;
  }

  const merged: ArticleData = {
    ...incoming,
    ...(hasSameRenderContent
      ? {
          title: current.title,
          content: current.content,
          type: current.type,
          cover: current.cover,
          video_url: current.video_url,
          image_count: (current.images ?? []).length,
          images: current.images,
        }
      : {}),
    ...(hasSameAuthor ? { author: current.author } : {}),
  };

  return JSON.stringify(current) === JSON.stringify(merged) ? current : merged;
}

export default function ArticleScreen() {
  const { id, author } = useLocalSearchParams();
  const articleId = id as string;
  const { t } = useTranslation();
  const { theme } = useTheme();
  const { showToast } = useToast();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const contentWidth = width - PADDING_H * 2;
  const profile = useAuthStore((state) => state.user);
  const currentUserId = profile?.id;

  const [, startTransition] = useTransition();

  const [refreshing, setRefreshing] = useState(false);
  const [followLoading, setFollowLoading] = useState(false);
  const [commentRefreshSignal, setCommentRefreshSignal] = useState(0);
  const [commentSortKey, setCommentSortKey] = useState<CommentSortKey>("all");
  const [commentStickyHeaderHeight, setCommentStickyHeaderHeight] =
    useState(44);
  // 正文 WebView 首次回报尺寸后置 true
  const [renderReady, setRenderReady] = useState(false);
  // 正文是否已经渲染过。只有「第一次渲染」才需要整屏 loading，后续换文章 / 刷新都靠缓存直出，不再盖一层加载遮罩。
  const [contentRendered, setContentRendered] = useState(
    () => !!(articleId && ArticleCache.has(articleId)),
  );
  const contentRenderedRef = useRef(contentRendered);

  const [fadeAnim] = useState(() => new Animated.Value(1));
  const hasFadedIn = useRef(false);
  const htmlReadyRef = useRef(false);
  const activeArticleIdRef = useRef(articleId);
  const previousArticleIdRef = useRef(articleId);
  const scrollViewRef = useRef<ScrollView>(null);
  const commentSectionY = useRef(0);
  const [stableTopInset] = useState(() => insets.top);

  const tryFadeIn = useCallback(() => {
    if (hasFadedIn.current) return;
    if (!htmlReadyRef.current) return;
    hasFadedIn.current = true;
    setRenderReady(true);
  }, []);

  const cachedAuthor = useMemo(() => {
    if (articleId && ArticleCache.has(articleId)) {
      return ArticleCache.get(articleId)!.author;
    }
    try {
      return JSON.parse(author as string);
    } catch {
      return undefined;
    }
  }, [articleId, author]);

  const [articleAuthor, setArticleAuthor] =
    useState<ArticleData["author"]>(cachedAuthor);

  const [article, setArticle] = useState<ArticleData | undefined>(() => {
    if (articleId && ArticleCache.has(articleId)) {
      return ArticleCache.get(articleId);
    }
    return undefined;
  });
  const articleStateRef = useRef<ArticleData | undefined>(article);
  const currentArticle =
    article && String(article.id) === String(articleId) ? article : undefined;

  // 进入详情页自动翻译标题
  const {
    displayText: translatedTitle,
    translated: titleTranslation,
    toggle: toggleTitle,
    reset: resetTitle,
  } = useTranslate(currentArticle?.title ?? "", { auto: true });

  // 自动翻译 HTML 正文
  const autoTranslate = useSettingsStore((s) => s.autoTranslate);
  const [translatedContent, setTranslatedContent] = useState<string | null>(
    null,
  );
  const [detectedLang, setDetectedLang] = useState<string | null>(null);
  const [translateStatus, setTranslateStatus] = useState<
    "idle" | "loading" | "done" | "error"
  >("idle");
  // 用户手动切换到原文视图（不清缓存，可随时切回译文）
  const [showingOriginal, setShowingOriginal] = useState(false);

  // 只要标题或正文真的被换掉了，就得给用户一个切回原文的入口。
  // 不看语言是否相同（以前用 detectedLang 和 appLang 比对来隐藏，混排文章被判成同语言时按钮会整个消失）；
  // 也不靠「译文 !== 原文」比较 —— 换文章 / 内容刷新时两边可能不同步，漏掉标识比多显示烦人得多。
  const titleWasTranslated =
    titleTranslation !== null &&
    titleTranslation.trim() !== (currentArticle?.title ?? "").trim();
  // "done" 由 translateHtml 的 translated 结论决定（有段落真的换了），不是靠字符串比对
  const contentWasTranslated = translateStatus === "done" && translatedContent !== null;
  const showTranslateBanner = titleWasTranslated || contentWasTranslated;
  const [contentFadeAnim] = useState(() => new Animated.Value(1));
  // 正在翻译中的内容（同一份内容不重复发请求）
  const translatingContentRef = useRef<string | null>(null);
  // 已经翻译完成的内容（含确认无需翻译），效果里据它跳过重复翻译
  const translatedSourceRef = useRef<string | null>(null);
  // 失败重试次数（按内容计），同一份内容失败后最多再试一次，避免断网时无限重试
  const translateRetryRef = useRef<{ source: string; count: number }>({
    source: "",
    count: 0,
  });

  useEffect(() => {
    const html = currentArticle?.content;

    // 开关关闭、文章未加载，或正文里没有可翻的文字（纯数字 / 只有图片）：一律还原成原文，不要空跑一次翻译再挂个什么也没变的标语
    if (!html || !autoTranslate || !hasTranslatableContent(html)) {
      // 已处于该状态时直接返回，避免 effect 跑一次就触发一轮无意义的重渲染
      if (
        translateStatus === "idle" &&
        translatingContentRef.current === null &&
        translatedContent === null &&
        detectedLang === null
      ) {
        return;
      }
      setTranslatedContent(null);
      setDetectedLang(null);
      setTranslateStatus("idle");
      setShowingOriginal(false);
      translatingContentRef.current = null;
      translatedSourceRef.current = null;
      translateRetryRef.current = { source: "", count: 0 };
      contentFadeAnim.setValue(1);
      return;
    }

    // 同一份内容正在翻译中就跳过。翻译结束后守卫会放开，失败才能重试。
    if (translatingContentRef.current === html) return;
    // 这份内容已经翻完（成功或确认无需翻译），effect 因状态变化重跑时不必再来一遍
    if (translatedSourceRef.current === html) return;
    // 同一份内容失败过一次后允许自动重试一次；再失败就不再自动重试，避免断网时反复请求
    if (
      translateRetryRef.current.source === html &&
      translateRetryRef.current.count >= 2
    ) {
      return;
    }
    translatingContentRef.current = html;
    setShowingOriginal(false);

    // 命中缓存（刷新同一篇、手动切回译文）时同步出结果，不计入 loading，避免正文已经看得见时又盖一层加载动画。
    const cachedTranslation = getCachedTranslation(html, getCurrentTargetLang());
    if (cachedTranslation !== null) {
      setTranslatedContent(cachedTranslation);
      setDetectedLang(getDetectedLang(html));
      // 缓存里存的就是原文，说明这篇本来没有可翻内容
      setTranslateStatus(cachedTranslation === html ? "idle" : "done");
      translatedSourceRef.current = html;
      translatingContentRef.current = null;
      return;
    }

    setTranslateStatus("loading");

    void translateHtml(html)
      .then(({ html: translated, detectedLang: detected, translated: didTranslate }) => {
        if (translatingContentRef.current !== html) return;
        setTranslatedContent(translated);
        setDetectedLang(detected);
        // 以翻译函数自己的结论为准：它知道有没有段落真的被换掉
        setTranslateStatus(didTranslate ? "done" : "idle");
        translatedSourceRef.current = html;
      })
      .catch(() => {
        if (translatingContentRef.current !== html) return;
        // 失败回到原文；translatedSourceRef 保持为空，让 effect 有机会重试一次
        setTranslateStatus("error");
        translateRetryRef.current = {
          source: html,
          count:
            translateRetryRef.current.source === html
              ? translateRetryRef.current.count + 1
              : 1,
        };
      })
      .finally(() => {
        // 放开守卫：以前这里不清，一次失败之后 effect 再跑都会被拦住，
        // 正文就永远停在原文（标题走 useTranslate 早就翻好了，看起来像「只翻了标题」）。
        if (translatingContentRef.current === html) {
          translatingContentRef.current = null;
        }
      });
  }, [
    currentArticle?.content,
    autoTranslate,
    contentFadeAnim,
    detectedLang,
    translateStatus,
    translatedContent,
  ]);

  useEffect(() => {
    articleStateRef.current = article;
  }, [article]);

  const applyIncomingArticle = useCallback(
    (incoming: ArticleData) => {
      const mergedArticle = mergeArticlePreservingContent(
        articleStateRef.current,
        incoming,
      );

      articleStateRef.current = mergedArticle;
      ArticleCache.set(articleId, mergedArticle);

      startTransition(() => {
        setArticle((prev) => (prev === mergedArticle ? prev : mergedArticle));
        setArticleAuthor((prev) =>
          prev === mergedArticle.author ? prev : mergedArticle.author,
        );
      });
    },
    [articleId, startTransition],
  );

  const fetchArticleData = useCallback(
    async (forceRefresh = false) => {
      if (!articleId) return;

      // 命中缓存：直接更新数据，等正文 WebView 报告尺寸后淡入
      if (!forceRefresh && ArticleCache.has(articleId)) {
        const cached = ArticleCache.get(articleId)!;
        if (activeArticleIdRef.current !== articleId) return;
        applyIncomingArticle(cached);
        return;
      }

      // 未命中缓存：仅触发数据请求，overlay 由 renderReady 控制
      try {
        const { data } = await api.articleControllerFindOne({ id: articleId });
        if (activeArticleIdRef.current !== articleId) return;
        if (data.data) {
          applyIncomingArticle(data.data as ArticleData);
        }
      } catch (error) {
        console.error("Failed to fetch article:", error);
      }
    },

    [applyIncomingArticle, articleId],
  );

  const handleRenderReady = useCallback(() => {
    if (!currentArticle) return;
    if (htmlReadyRef.current) return;
    htmlReadyRef.current = true;
    setContentRendered(true);
    tryFadeIn();
  }, [currentArticle, tryFadeIn]);

  useEffect(() => {
    const hasArticleChanged = previousArticleIdRef.current !== articleId;
    previousArticleIdRef.current = articleId;
    activeArticleIdRef.current = articleId;
    const cachedArticle =
      articleId && ArticleCache.has(articleId)
        ? ArticleCache.get(articleId)
        : undefined;

    // 首帧就有缓存正文（从列表点进来）：内容已经在同一帧画出来了，不需要再等一次「WebView 回报尺寸」才放行，省掉一次可见的加载动画。
    if (!hasArticleChanged && !contentRenderedRef.current && cachedArticle) {
      contentRenderedRef.current = true;
      setContentRendered(true);
    }

    if (hasArticleChanged) {
      setRenderReady(false);
      setArticle(cachedArticle);
      setArticleAuthor(cachedArticle?.author ?? cachedAuthor);
      articleStateRef.current = cachedArticle;
      hasFadedIn.current = false;
      htmlReadyRef.current = false;
      // 换文章时若有缓存，直接认为内容已就绪，避免再盖一层整屏遮罩
      const nextRendered = Boolean(cachedArticle);
      contentRenderedRef.current = nextRendered;
      setContentRendered(nextRendered);
    }

    fetchArticleData();
  }, [articleId, cachedAuthor, fadeAnim, fetchArticleData]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await fetchArticleData(true);
      setCommentRefreshSignal((prev) => prev + 1);
    } finally {
      setRefreshing(false);
    }
  }, [fetchArticleData]);

  const renderCover = useCallback(
    () => (
      <View style={{ aspectRatio: 16 / 9 }}>
        <AsyncImage
          cachePolicy={"disk"}
          source={{ uri: getImageUrl(currentArticle?.cover, "large") }}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      </View>
    ),
    [currentArticle?.cover],
  );

  const handleScrollToComments = useCallback(() => {
    scrollViewRef.current?.scrollTo({
      y: commentSectionY.current,
      animated: true,
    });
  }, []);

  const handleCommentSubmitted = useCallback(() => {
    setCommentRefreshSignal((prev) => prev + 1);
    setArticle((prev) => {
      if (!prev) return prev;
      const nextArticle = {
        ...prev,
        commentCount: (prev.comment_count || 0) + 1,
      };
      articleStateRef.current = nextArticle;
      if (articleId) ArticleCache.set(articleId, nextArticle);
      return nextArticle;
    });
    requestAnimationFrame(() => {
      handleScrollToComments();
    });
  }, [articleId, handleScrollToComments]);

  const handleCommentDeleted = useCallback(() => {
    setArticle((prev) => {
      if (!prev) return prev;
      const nextArticle = {
        ...prev,
        commentCount: Math.max(0, (prev.comment_count || 0) - 1),
      };
      articleStateRef.current = nextArticle;
      if (articleId) ArticleCache.set(articleId, nextArticle);
      return nextArticle;
    });
  }, [articleId]);

  const handleCommentLabelLayout = useCallback((event: LayoutChangeEvent) => {
    setCommentStickyHeaderHeight(event.nativeEvent.layout.height);
  }, []);

  const handleArticleInteractionChange = useCallback(
    (
      updates: Partial<
        Pick<
          ArticleData,
          | "is_liked"
          | "likes"
          | "is_favorited"
          | "favorite_count"
          | "comment_count"
          | "reaction_stats"
          | "user_reaction"
        >
      >,
    ) => {
      setArticle((prev) => {
        if (!prev) {
          return prev;
        }

        const nextArticle = {
          ...prev,
          ...updates,
        };
        articleStateRef.current = nextArticle;
        if (articleId) {
          ArticleCache.set(articleId, nextArticle);
        }
        return nextArticle;
      });
    },
    [articleId],
  );

  const updateAuthorFollowState = useCallback(
    (followed: boolean) => {
      // 字段是 DTO 的蛇形 is_followed：写成驼峰 isFollowed 只是往对象上加了个没人读的键，
      // 界面依旧按旧值渲染，表现为点关注按钮没反应、要重新拉一次文章才变。
      setArticleAuthor((prev) => (prev ? { ...prev, is_followed: followed } : prev));
      setArticle((prev) => {
        if (!prev?.author) return prev;
        const nextArticle = {
          ...prev,
          author: {
            ...prev.author,
            is_followed: followed,
          },
        };
        articleStateRef.current = nextArticle;
        if (articleId) ArticleCache.set(articleId, nextArticle);
        return nextArticle;
      });
    },
    [articleId],
  );

  const handleToggleFollow = useCallback(async () => {
    // uid 是 UUID：Number() 两端都是 NaN，NaN === NaN 恒 false，判自己会一直判不出来
    if (!!currentUserId && String(currentUserId) === String(articleAuthor?.id)) {
      showToast(t("article.cannotFollowSelf"));
      return;
    }
    if (!articleAuthor?.id || followLoading) return;

    const nextFollowed = !articleAuthor.is_followed;
    setFollowLoading(true);
    updateAuthorFollowState(nextFollowed);

    try {
      if (nextFollowed) {
        await api.userControllerFollow({ id: String(articleAuthor.id) });
      } else {
        await api.userControllerUnfollow({ id: String(articleAuthor.id) });
      }
    } catch (error) {
      updateAuthorFollowState(!nextFollowed);
      if (isAuthRedirectedError(error)) return;
    } finally {
      setFollowLoading(false);
    }
  }, [
    articleAuthor,
    currentUserId,
    followLoading,
    showToast,
    t,
    updateAuthorFollowState,
  ]);

  const articleTags = currentArticle?.tags ?? [];

  const handleOpenTag = useCallback((tag: NonNullable<ArticleData["tags"]>[number]) => {
    router.push(
      {
        pathname: "/topic/[id]",
        params: { id: String(tag.id), topic: JSON.stringify(tag) },
      },
      { dangerouslySingular: true },
    );
  }, []);

  const renderArticleMedia = () => {
    if (currentArticle?.type === "image" && currentArticle.images) {
      return (
        <ArticleSwiper
          article={currentArticle}
          images={currentArticle.images}
          onCommentSubmitted={handleCommentSubmitted}
          onArticleInteractionChange={handleArticleInteractionChange}
        />
      );
    }

    if (currentArticle?.type === "video") {
      return (
        <View
          style={{
            position: "sticky",
            top: 0,
          }}
        >
          <ArticleVideoPlayer
            videoUrl={currentArticle.video_url}
            cover={currentArticle.cover}
          />
        </View>
      );
    }

    if (currentArticle?.type === "mixed" && hasImage(currentArticle.cover)) {
      return renderCover();
    }

    return null;
  };

  // 整屏加载遮罩只在「还没有任何正文渲染过」时出现，翻译进度不参与：翻译是原地替换正文，不该把整屏重新盖住。
  const showLoading = !contentRendered;

  // 正文只在这一处切成译文/原文，WebView 内部据此走原地替换，不重新加载文档，已经加载好的图片也就不会因为重新渲染而闪一下。
  const contentSource = useMemo(
    () => ({
      html:
        (translateStatus === "done" && !showingOriginal
          ? translatedContent
          : null) ??
        currentArticle?.content ??
        "",
    }),
    [
      currentArticle?.content,
      showingOriginal,
      translateStatus,
      translatedContent,
    ],
  );

  // 视频文章：视频作为固定头部置于 ScrollView 上方（始终吸顶），此时 ScrollView 内少了媒体子节点，评论标签索引比普通文章少 1。
  // 合集导航只在有合集时才挂进 children（没合集直接不渲染），节点数会变，索引得跟着算。
  // 非视频：媒体 0 / 正文 1 / 话题 2 / [合集] / 统计 / 操作 / 分隔条 / 评论标签 → 6（有合集 7）；视频整体前移一位 → 5（有合集 6）。
  const isVideoArticle = currentArticle?.type === "video";
  const hasCollectionNav = !!currentArticle?.collection?.id;
  const stickyHeaderIndices = useMemo(() => {
    const labelIndex = (isVideoArticle ? 5 : 6) + (hasCollectionNav ? 1 : 0);
    return [labelIndex];
  }, [hasCollectionNav, isVideoArticle]);

  return (
    <SafeAreaView
      edges={["left", "right", "bottom"]}
      style={{ flex: 1, backgroundColor: theme.card }}
    >
      <ArticleHeader
        data={currentArticle ?? ({} as ArticleData)}
        author={articleAuthor}
        followLoading={followLoading}
        onToggleFollow={handleToggleFollow}
        onFollowChange={updateAuthorFollowState}
        topInset={stableTopInset}
      />

      <View style={{ flex: 1, position: "relative" }}>
        {currentArticle && <Animated.View
          style={{
            flex: 1,
            opacity: fadeAnim,
          }}
          pointerEvents={currentArticle && renderReady ? "auto" : "none"}
        >
          {/* 视频文章：媒体区作为固定头部始终吸顶 */}
          {isVideoArticle ? (
            <View style={{ backgroundColor: theme.card, zIndex: 2 }}>
              {renderArticleMedia()}
            </View>
          ) : null}

          <ScrollView
            ref={scrollViewRef}
            style={{ flex: 1, backgroundColor: theme.card }}
            stickyHeaderIndices={stickyHeaderIndices}
            stickyHeaderHiddenOnScroll={false}
            showsVerticalScrollIndicator={false}
            showsHorizontalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={handleRefresh}
                tintColor={theme.primary}
                colors={[theme.primary]}
              />
            }
          >
            {/* 非视频文章：媒体区在 ScrollView 内随内容滚动 */}
            {isVideoArticle ? null : (
              <View style={{ backgroundColor: theme.card, zIndex: 2 }}>
                {renderArticleMedia()}
              </View>
            )}

            <View style={{ padding: PADDING_H }}>
              {/* 翻译标语：有缓存译文时持续显示，按钮在原文/译文间切换 */}
              {showTranslateBanner && (
                <View style={translateBannerStyles.wrap}>
                  <Image
                    source={MicroSoftPng}
                    style={translateBannerStyles.logo}
                    resizeMode="contain"
                  />
                  <ThemedText size={12} color={theme.secondary}>
                    {" "}
                    {t("article.translated")}
                  </ThemedText>
                  {showingOriginal ? (
                    <Pressable
                      hitSlop={8}
                      onPress={() => {
                        toggleTitle();
                        setShowingOriginal(false);
                      }}
                    >
                      <ThemedText
                        size={12}
                        color={theme.primary}
                        style={translateBannerStyles.viewOriginal}
                      >
                        {t("article.viewTranslation")}
                      </ThemedText>
                    </Pressable>
                  ) : (
                    <Pressable
                      hitSlop={8}
                      onPress={() => {
                        resetTitle();
                        setShowingOriginal(true);
                      }}
                    >
                      <ThemedText
                        size={12}
                        color={theme.primary}
                        style={translateBannerStyles.viewOriginal}
                      >
                        {t("article.viewOriginal")}
                      </ThemedText>
                    </Pressable>
                  )}
                </View>
              )}

              <View style={{ marginBottom: 8 }}>
                <ThemedText size={18} fontWeight={500}>
                  {translatedTitle || currentArticle?.title}
                </ThemedText>
              </View>

              <ArticleHtmlWebView
                article={currentArticle}
                selectable
                source={contentSource}
                contentWidth={contentWidth}
                onReady={handleRenderReady}
                onCommentSubmitted={handleCommentSubmitted}
                onArticleInteractionChange={handleArticleInteractionChange}
              />
            </View>
            {/* 话题标签：始终渲染外层容器，保证 stickyHeaderIndices 稳定 */}
            <View style={tagRowStyles.row}>
              {articleTags.map((tag) => (
                <Pressable
                  key={tag.id}
                  hitSlop={6}
                  onPress={() => handleOpenTag(tag)}
                  style={({ pressed }) => [
                    tagRowStyles.tag,
                    pressed && tagRowStyles.tagPressed,
                  ]}
                >
                  <ThemedText
                    size={13}
                    color={theme.primary}
                    numberOfLines={1}
                  >
                    {`#${tag.name}`}
                  </ThemedText>
                </Pressable>
              ))}
            </View>

            {/* 合集导航：文章被作者收进合集时才有数据，没有就整块不渲染 */}
            {hasCollectionNav ? (
              <ArticleCollectionNav
                collection={currentArticle?.collection}
                currentArticleId={articleId}
              />
            ) : null}

            {/* 统计 */}

            <View
              style={{
                paddingHorizontal: PADDING_H,
                gap: 6,
                paddingVertical: 8,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                }}
              >
                <View
                  style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
                >
                  <HugeIcon icon={Clock01Icon} size={16} color={theme.secondary} />
                  <ThemedText size={12} color={theme.secondary}>
                    {formatRelativeTime(currentArticle?.created_at, t)}
                  </ThemedText>
                </View>
                <ThemedText
                  size={12}
                  color={theme.secondary}
                  style={{ marginHorizontal: 8 }}
                >
                  ·
                </ThemedText>
                <View
                  style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
                >
                  <HugeIcon icon={ViewIcon} size={16} color={theme.secondary} />
                  <ThemedText size={12} color={theme.secondary}>
                    {currentArticle?.views ?? 0}
                  </ThemedText>
                </View>
              </View>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                }}
              >
                {currentArticle?.allow_reprint ? (
                  <HugeIcon icon={Forward01Icon} size={16} color={theme.secondary} />
                ) : (
                  <HugeIcon icon={BanIcon} size={16} color={theme.secondary} />
                )}
                <ThemedText size={12} color={theme.secondary}>
                  {currentArticle?.allow_reprint
                    ? t("article.allowReprint")
                    : t("article.notAllowReprint")}
                </ThemedText>
              </View>
            </View>

            <ArticleActions
              article={currentArticle}
              onArticleInteractionChange={handleArticleInteractionChange}
            />

            <View style={{ height: 8, backgroundColor: theme.border }} />

            <ArticleCommentListLabel
              sortKey={commentSortKey}
              onSortKeyChange={setCommentSortKey}
              onLayout={handleCommentLabelLayout}
            />

            {/* Comment List */}
            <View
              onLayout={(e) => {
                commentSectionY.current =
                  e.nativeEvent.layout.y - commentStickyHeaderHeight;
              }}
            >
              {/* 正文完成首次布局后再挂评论，避免开页时同时渲染两个列表。 */}
              {renderReady && <ArticleCommentList
                articleId={articleId}
                articleAuthorId={articleAuthor?.id}
                refreshSignal={commentRefreshSignal}
                hideHeader
                sortKey={commentSortKey}
                onSortKeyChange={setCommentSortKey}
                onCommentDeleted={handleCommentDeleted}
              />}
            </View>
          </ScrollView>
        </Animated.View>}
        {showLoading && (
          <View
            style={{
              flex: 1,
              position: "absolute",
              height: "100%",
              width: "100%",
              backgroundColor: theme.card,
            }}
            pointerEvents="none"
          >
            <Loading loading />
          </View>
        )}
      </View>
      {currentArticle && !showLoading && (
        <ArticleBottomBar
          key={`${currentArticle.id}-${currentArticle.is_liked}-${currentArticle.likes}-${currentArticle.is_favorited}-${currentArticle.favorite_count}-${currentArticle.comment_count}`}
          article={currentArticle}
          onScrollToComments={handleScrollToComments}
          onCommentSubmitted={handleCommentSubmitted}
          onArticleInteractionChange={handleArticleInteractionChange}
        />
      )}
    </SafeAreaView>
  );
}

const tagRowStyles = StyleSheet.create({
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 12,
    rowGap: 6,
    paddingHorizontal: PADDING_H,
  },
  tag: {
    maxWidth: "100%",
  },
  tagPressed: {
    opacity: 0.6,
  },
});

const translateBannerStyles = StyleSheet.create({
  wrap: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  logo: {
    width: 14,
    height: 14,
  },
  viewOriginal: {
    marginLeft: 8,
  },
});
