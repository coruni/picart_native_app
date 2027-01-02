import { loadEditArticle } from "@/lib/editArticle";
import { api, isAuthRedirectedError } from "@/api";
import { ArticleCache } from "@/hooks/useArticleCache";
import { isHandledApiError } from "@/lib/apiMessage";
import type { CreateArticleDtoTypeEnum } from "@/api/generated";
import ArticleRichTextInput from "@/components/publish/ArticleRichTextInput";
import ArticleRichTextToolbar from "@/components/publish/ArticleRichTextToolbar";
import ImageCropperSheet, {
  type ImageCropperSheetRef,
} from "@/components/media/ImageCropperSheet";
import PublishSettingsSheet, {
  DEFAULT_PUBLISH_SETTINGS,
  type PublishSettings,
  type PublishSettingsSheetRef,
} from "@/components/publish/PublishSettingsSheet";
import VideoEditorSheet, {
  type VideoEditorSheetRef,
} from "@/components/publish/VideoEditorSheet";
import SectionPickerSheet, {
  type SectionPickerSheetRef,
} from "@/components/publish/SectionPickerSheet";
import TopicPickerSheet, {
  getTopicKey,
  isSameTopic,
  type PublishTopic,
  type TopicPickerSheetRef,
} from "@/components/publish/TopicPickerSheet";
import { useArticleRichText } from "@/components/publish/useArticleRichText";
import AsyncImage from "@/components/ui/AsyncImage";
import Button from "@/components/ui/Button";
import Chip from "@/components/ui/Chip";
import HugeIcon, { TOPIC_STROKE_WIDTH } from "@/components/ui/HugeIcon";
import ThemedText from "@/components/ui/ThemedText";
import { useAuth } from "@/hooks/useAuth";
import { useConfirm } from "@/hooks/useConfirm";
import { useTheme } from "@/hooks/useTheme";
import { toast } from "@/hooks/useToast";
import {
  getEditorContentWidth,
  looksLikeHtml,
  prepareArticleHtml,
  toArticleHtml,
} from "@/lib/editorHtml";
import {
  type InlineArticleMeta,
  upgradeInlinePosts,
} from "@/lib/inlineArticle";
import { getImageUrl } from "@/lib/image";
import { invalidateArticleCache } from "@/store/articleStore";
import { formatVideoSize, formatVideoTime } from "@/lib/video";
import {
  FileTooLargeError,
  getUploadSizeLimit,
  prepareContentImage,
  uploadSingleImage,
  uploadSingleVideo,
} from "@/lib/uploadImage";
import type { ImageData } from "@/types/api";
import {
  getCachedCategories,
  prefetchCategories,
  type ParentCategory,
} from "@/store/categoryStore";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import GridViewIcon from "@hugeicons/core-free-icons/GridViewIcon";
import HashtagIcon from "@hugeicons/core-free-icons/HashtagIcon";
import ImageAdd01Icon from "@hugeicons/core-free-icons/ImageAdd01Icon";
import PencilEdit01Icon from "@hugeicons/core-free-icons/PencilEdit01Icon";
import PlusSignIcon from "@hugeicons/core-free-icons/PlusSignIcon";
import Settings01Icon from "@hugeicons/core-free-icons/Settings01Icon";
import Video01Icon from "@hugeicons/core-free-icons/Video01Icon";
import { useNavigation, usePreventRemove } from "expo-router/build/react-navigation";
import * as ImagePicker from "expo-image-picker";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Dimensions,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
  type TextInputContentSizeChangeEvent,
} from "react-native";
import {
  KeyboardAvoidingView,
  KeyboardController,
  KeyboardEvents,
  useKeyboardState,
} from "react-native-keyboard-controller";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

type PublishType = "image" | "mixed" | "video";

const MAX_IMAGES = 100;
const IMAGE_UPLOAD_BATCH_SIZE = 4;
const BODY_MIN_HEIGHT = 120;
const ARTICLE_BODY_MIN_HEIGHT = 220;
const IMAGE_GAP = 8;
const PAGE_PADDING = 16;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 纯文本正文转成文章详情使用的 HTML 段落 */
function plainTextToHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map(
      (paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, "<br/>")}</p>`,
    )
    .join("");
}

// 打开 BottomSheet 前先收键盘。
function dismissKeyboardBeforeSheet() {
  void KeyboardController.dismiss();
}

/** 富文本编辑器空内容常是 `<p><br></p>`，不能只用 trim 判断 */
function htmlHasContent(html: string): boolean {
  if (!html) return false;
  if (/<img\b/i.test(html)) return true;

  return (
    html
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .trim().length > 0
  );
}

/** 编辑纯文本文章时把已有 HTML 还原成文本，段落间用空行隔开 */
function htmlToPlainText(html: string): string {
  if (!html) return "";

  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, "&")
    .trim();
}

export default function PublishScreen() {
  const { theme, colors, isDark } = useTheme();
  const [initialEditorDark] = useState(isDark);
  const { t } = useTranslation();
  const { isLoggedIn, hasHydrated } = useAuth();
  const { confirm } = useConfirm();
  const navigation = useNavigation();
  const exitCheckPendingRef = useRef(false);
  const publishedRef = useRef(false);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  // 带 id 进来就是编辑已有文章
  const params = useLocalSearchParams<{ id?: string }>();
  const editId = typeof params.id === "string" && params.id ? params.id : null;
  const isEditing = editId !== null;

  const [type, setType] = useState<PublishType>("image");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const imageStripRef = useRef<ScrollView>(null);
  const revealUploadRef = useRef(false);
  const [images, setImages] = useState<ImagePicker.ImagePickerAsset[]>([]);
  const [video, setVideo] = useState<ImagePicker.ImagePickerAsset | null>(null);
  // 封面：本地裁剪后的 uri 或远端地址，空串表示没有
  const [cover, setCover] = useState("");
  // 发布设置（权限 / 付费）
  const [settings, setSettings] = useState<PublishSettings>(
    DEFAULT_PUBLISH_SETTINGS,
  );
  // 编辑模式下首次回填完成前不渲染表单，避免闪烁
  const [loadingArticle, setLoadingArticle] = useState(isEditing);
  const [categories, setCategories] = useState<ParentCategory[]>(
    () => getCachedCategories() ?? [],
  );
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [topics, setTopics] = useState<PublishTopic[]>([]);
  const [submitting, setSubmitting] = useState(false);
  // 正文编辑器高度随内容增长，换行时外层容器一起撑开
  const [bodyHeight, setBodyHeight] = useState(BODY_MIN_HEIGHT);
  // 富文本编辑器挂载时的初始 HTML：在文章 / 图片 / 视频之间切换时用它还原排版
  const [editorInitialHtml, setEditorInitialHtml] = useState("");
  // 正文内嵌图片上传中：此时 HTML 还没写进编辑器，发布要等一下
  const [inlineImageUploading, setInlineImageUploading] = useState(false);
  // 富文本纯文本长度：判断光标是否在末尾时不用等 React 状态更新
  const richTextBodyLengthRef = useRef(0);
  // 离开文章模式时缓存 HTML 和当时的纯文本，切回来可以无损还原
  const mixedHtmlRef = useRef("");
  const mixedPlainRef = useRef("");
  // 富文本正文的纯文本本体放 ref，不放 state：每敲一个字 setState 会把整个发布页（工具栏 + 一堆 sheet）重渲染一遍。
  const richTextPlainRef = useRef("");
  const [hasRichTextPlain, setHasRichTextPlain] = useState(false);
  const handleRichTextChange = useCallback((text: string) => {
    richTextBodyLengthRef.current = text.length;
    richTextPlainRef.current = text;
    const hasText = text.trim().length > 0;
    setHasRichTextPlain((prev) => (prev === hasText ? prev : hasText));
  }, []);
  const richText = useArticleRichText({ onChangeText: handleRichTextChange });
  const {
    inputRef: richTextInputRef,
    selectionRef: richTextSelectionRef,
    handleSelectionChange: handleRichSelectionChangeBase,
    markContentChanged: markRichContentChanged,
    getHTML: getRichTextHTML,
    resetHistory: resetRichTextHistory,
  } = richText;

  // 富文本插图不一定触发纯文本更新，离开时再读一次 HTML，避免漏掉只有图片的正文。
  usePreventRemove(isLoggedIn && !loadingArticle, ({ data }) => {
    if (publishedRef.current) {
      navigation.dispatch(data.action);
      return;
    }
    if (exitCheckPendingRef.current) return;
    exitCheckPendingRef.current = true;

    void (async () => {
      const richHtml = type === "mixed" ? await getRichTextHTML() : mixedHtmlRef.current;
      const hasContent =
        title.trim().length > 0 ||
        body.trim().length > 0 ||
        richTextPlainRef.current.trim().length > 0 ||
        htmlHasContent(richHtml) ||
        images.length > 0 ||
        video !== null ||
        cover.length > 0 ||
        inlineImageUploading;

      if (!hasContent) {
        exitCheckPendingRef.current = false;
        navigation.dispatch(data.action);
        return;
      }

      confirm({
        title: t("publish.exitTitle"),
        message: t("publish.exitMessage"),
        confirmText: t("publish.exitConfirm"),
        onConfirm: () => {
          exitCheckPendingRef.current = false;
          navigation.dispatch(data.action);
        },
        onCancel: () => {
          exitCheckPendingRef.current = false;
        },
      });
    })();
  });

  const sectionSheetRef = useRef<SectionPickerSheetRef>(null);
  const topicSheetRef = useRef<TopicPickerSheetRef>(null);
  const settingsSheetRef = useRef<PublishSettingsSheetRef>(null);
  const cropperRef = useRef<ImageCropperSheetRef>(null);
  const videoEditorRef = useRef<VideoEditorSheetRef>(null);
  // 内联帖子选择器确认的元数据：编辑器存不下 ql-inline-article-list 块，正文里只放普通链接
  const inlinePostsRef = useRef<Record<string, InlineArticleMeta>>({});
  const keyboardVisible = useKeyboardState((state) => state.isVisible);
  // 富文本编辑器是否处于编辑状态：只在键盘收起时复位，这样点工具栏、开链接弹窗时工具栏不会被卸载
  const [editorEngaged, setEditorEngaged] = useState(false);
  // 工具栏上的表情面板 / 链接面板打开时，键盘会先收起，靠这个标记让工具栏继续挂载，否则面板会跟着一起被卸载
  const [toolbarOverlayOpen, setToolbarOverlayOpen] = useState(false);
  const overlayReleaseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  // 用 keyboardWillShow / keyboardWillHide 自己维护键盘显隐
  const [keyboardShown, setKeyboardShown] = useState(() =>
    KeyboardController.isVisible(),
  );
  useEffect(() => {
    const subscriptions = [
      KeyboardEvents.addListener("keyboardWillShow", () =>
        setKeyboardShown(true),
      ),
      KeyboardEvents.addListener("keyboardWillHide", () =>
        setKeyboardShown(false),
      ),
    ];
    return () => {
      subscriptions.forEach((subscription) => subscription.remove());
    };
  }, []);

  // 键盘的 willShow 要下一帧才到，这里留一小段缓冲再释放挂载，否则工具栏会「消失一下又回来」。
  const handleToolbarOverlayChange = useCallback((open: boolean) => {
    if (overlayReleaseTimerRef.current) {
      clearTimeout(overlayReleaseTimerRef.current);
      overlayReleaseTimerRef.current = null;
    }
    if (open) {
      setToolbarOverlayOpen(true);
      return;
    }
    overlayReleaseTimerRef.current = setTimeout(() => {
      overlayReleaseTimerRef.current = null;
      setToolbarOverlayOpen(false);
    }, 300);
  }, []);

  useEffect(
    () => () => {
      if (overlayReleaseTimerRef.current) {
        clearTimeout(overlayReleaseTimerRef.current);
      }
    },
    [],
  );

  // 圈子页的已选版区可能还没写进缓存，这里补一次预加载
  useEffect(() => {
    if (getCachedCategories()?.length) return;

    let active = true;
    void prefetchCategories().then(() => {
      if (active) setCategories(getCachedCategories() ?? []);
    });
    return () => {
      active = false;
    };
  }, []);

  // 直接打开发布页时也要兜住登录态
  useEffect(() => {
    if (hasHydrated && !isLoggedIn) {
      router.replace("/auth");
    }
  }, [hasHydrated, isLoggedIn]);

  // 当前选中的版区（子分类），用于顶部版区入口的展示。
  let selectedSection: { name: string; avatar?: string | null } | null = null;
  if (categoryId) {
    for (const parent of categories) {
      if (String(parent.id) === categoryId) {
        selectedSection = {
          name: parent.name ?? "",
          avatar: getImageUrl(parent.avatar, "large"),
        };
        break;
      }

      const child = parent.children?.find(
        (item) => String(item.id) === categoryId,
      );
      if (child) {
        selectedSection = {
          name: child.name ?? "",
          avatar:
            getImageUrl(child.avatar, "large") ??
            getImageUrl(parent.avatar, "large"),
        };
        break;
      }
    }
  }

  const imageTileSize = Math.floor(
    (width - PAGE_PADDING * 2 - IMAGE_GAP * 3) / 3.5,
  );

  const bodyMinHeight =
    type === "mixed" ? ARTICLE_BODY_MIN_HEIGHT : BODY_MIN_HEIGHT;

  // 多行输入默认会在内部滚动、外层容器不跟着长；这里按内容高度撑开
  const handleBodyContentSizeChange = useCallback(
    (event: TextInputContentSizeChangeEvent) => {
      const nextHeight = Math.max(
        bodyMinHeight,
        Math.ceil(event.nativeEvent.contentSize.height) + 16,
      );
      setBodyHeight((prev) => (prev === nextHeight ? prev : nextHeight));
    },
    [bodyMinHeight],
  );

  // 编辑区不做任何自动跟随滚动：内容长高时保持当前偏移量不动，否则每敲一次回车整个正文都要滑一下，长文里非常晕。

  // 切换发布类型：离开文章模式前先缓存 HTML，切回来按需还原排版
  const handleSelectType = useCallback(
    async (next: PublishType) => {
      if (isEditing || next === type) return;

      if (type === "mixed") {
        mixedPlainRef.current = richTextPlainRef.current;
        // 富文本的纯文本交给纯文本输入框，切过去文字不丢
        setBody(richTextPlainRef.current);
        try {
          mixedHtmlRef.current = (await getRichTextHTML()) ?? "";
        } catch {
          mixedHtmlRef.current = "";
        }
      }

      let initialHtml = "";
      if (next === "mixed") {
        const plainNow = body.trim();
        initialHtml =
          mixedHtmlRef.current && body === mixedPlainRef.current
            ? mixedHtmlRef.current
            : plainNow
              ? plainTextToHtml(plainNow)
              : "";
      }

      setEditorInitialHtml(initialHtml);
      setType(next);
      setEditorEngaged(false);
      resetRichTextHistory(initialHtml);
    },
    [body, getRichTextHTML, isEditing, resetRichTextHistory, type],
  );

  const types = useMemo(
    () => [
      { value: "image" as const, label: t("publish.image") },
      { value: "mixed" as const, label: t("publish.article") },
      { value: "video" as const, label: t("publish.video") },
    ],
    [t],
  );

  /** 体积超限的提示：把实际大小和上限都写出来，用户才知道该怎么改 */
  const showTooLargeToast = useCallback(
    (kind: "image" | "video", size: number, limit: number) => {
      toast.show({
        message: t(
          kind === "video" ? "publish.videoTooLarge" : "publish.imageTooLarge",
          {
            size: formatVideoSize(size) ?? "",
            limit: formatVideoSize(limit) ?? "",
          },
        ),
        // 这行比普通提示长，2 秒不够读完
        duration: 3200,
      });
    },
    [t],
  );

  const pickImages = useCallback(async () => {
    const remaining = MAX_IMAGES - images.length;
    if (remaining <= 0) return;

    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      toast.show(t("article.actionFailed"));
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: remaining > 1,
      selectionLimit: remaining,
      // quality 必须给 1：Android 原生解析器在 quality < 1 时会把图解码成位图重压，GIF 只取首帧、动画直接丢
      quality: 1,
    });
    if (result.canceled) return;

    revealUploadRef.current = true;
    setImages((prev) => [...prev, ...result.assets].slice(0, MAX_IMAGES));
  }, [images.length, t]);

  const pickVideo = useCallback(async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      toast.show(t("article.actionFailed"));
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["videos"],
      allowsMultipleSelection: false,
      quality: 1,
    });
    if (result.canceled) return;

    const asset = result.assets[0];
    if (!asset) return;

    // 选完就比一次上限。超限的视频注定传不上去，与其让用户等一个长时间转圈再收到「发布失败」，不如当场告诉他到底超了多少。
    const limit = await getUploadSizeLimit("video");
    if (limit && asset.fileSize && asset.fileSize > limit) {
      showTooLargeToast("video", asset.fileSize, limit);
      return;
    }

    setVideo(asset);
    // 换视频了，上一段视频抽出来的封面不再适用
    setCover("");
  }, [showTooLargeToast, t]);

  const removeImage = useCallback((index: number) => {
    setImages((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const pickCover = useCallback(() => {
    // 走裁剪面板：选图后按 16:9 裁切，和文章卡片的封面比例一致
    dismissKeyboardBeforeSheet();
    cropperRef.current?.present();
  }, []);

  const handleCoverCropped = useCallback((uri: string) => {
    setCover(uri);
  }, []);

  // 视频的封面在视频编辑器里挑（从视频里抽帧），不再单独挂一个「截取封面」入口
  const openVideoEditor = useCallback(() => {
    if (!video) return;
    dismissKeyboardBeforeSheet();
    videoEditorRef.current?.present();
  }, [video]);

  const handleVideoCoverChosen = useCallback((uri: string | null) => {
    if (uri) setCover(uri);
  }, []);

  const removeVideo = useCallback(() => {
    setVideo(null);
    setCover("");
  }, []);

  const removeCover = useCallback(() => {
    setCover("");
  }, []);

  // 编辑模式：拉一次文章详情回填表单
  useEffect(() => {
    if (!editId) return;
    let cancelled = false;

    (async () => {
      try {
        const { data: res } = await loadEditArticle(editId);
        if (cancelled) return;
        const article = res.data;
        if (!article) {
          setLoadingArticle(false);
          return;
        }

        setTitle(article.title ?? "");
        // 回填必须是原图（origin）：填缩略图的话再发布一次等于把压缩图当原图存回去，越编辑越糊
        setCover(getImageUrl(article.cover, "original") ?? "");
        setSettings({
          require_login: article.require_login ?? false,
          require_follow: article.require_follow ?? false,
          require_membership: article.require_membership ?? false,
          require_payment: article.require_payment ?? false,
          view_price: Number(article.view_price) || 0,
        });
        setCategoryId(
          article.category?.id != null ? String(article.category.id) : null,
        );
        setTopics(
          (article.tags ?? []).map((tag) => ({
            id: tag.id,
            name: tag.name,
          })) as PublishTopic[],
        );

        const nextType: PublishType =
          article.type === "mixed" || article.type === "video"
            ? article.type
            : "image";
        setType(nextType);

        // images 只属于图片类型（图集）
        const remoteImages =
          nextType === "image"
            ? ((article.images ?? []) as (string | ImageData)[])
            : [];
        setImages(
          remoteImages
            .map((item) => {
              // 同上：回填只取原图 origin，取不到就跳过这一张，绝不拿缩略图顶替
              const uri = getImageUrl(item, "original");
              if (!uri) return null;
              return typeof item === "string"
                ? ({ uri } as ImagePicker.ImagePickerAsset)
                : ({
                    uri,
                    width: item.width,
                    height: item.height,
                  } as ImagePicker.ImagePickerAsset);
            })
            .filter((asset): asset is ImagePicker.ImagePickerAsset => !!asset),
        );
        if (nextType === "video" && article.video_url) {
          setVideo({ uri: article.video_url } as ImagePicker.ImagePickerAsset);
        }

        const html = article.content ?? "";
        if (nextType === "mixed") {
          // web 存的 HTML 里图片没有尺寸，原生会排成 0×0，回填前统一补齐
          const sizes = new Map<string, { width: number; height: number }>();
          for (const image of (article.images ?? []) as (string | ImageData)[]) {
            if (!image || typeof image === "string") continue;
            const uri = getImageUrl(image, "original");
            if (uri && image.width && image.height) {
              sizes.set(uri, { width: image.width, height: image.height });
            }
          }
          const prepared = await prepareArticleHtml(
            html,
            getEditorContentWidth(Dimensions.get("window").width),
            initialEditorDark,
            sizes,
          );
          if (cancelled) return;
          setEditorInitialHtml(prepared);
          resetRichTextHistory(prepared);
        } else {
          // 老数据是 HTML 要还原成纯文本
          setBody(looksLikeHtml(html) ? htmlToPlainText(html) : html);
        }
      } catch (error) {
        if (isAuthRedirectedError(error)) return;
        console.error("Failed to load article for editing:", error);
        if (!isHandledApiError(error)) toast.show(t("article.actionFailed"));
      } finally {
        if (!cancelled) setLoadingArticle(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [editId, initialEditorDark, resetRichTextHistory, t]);

  const removeTopic = useCallback((target: PublishTopic) => {
    setTopics((prev) => prev.filter((topic) => !isSameTopic(topic, target)));
  }, []);

  const trimmedTitle = title.trim();
  // 视频卡片副标题：时长 · 大小，缺哪个就少哪段
  const videoMetaText = [
    video?.duration ? formatVideoTime(video.duration / 1000) : null,
    formatVideoSize(video?.fileSize),
  ]
    .filter(Boolean)
    .join(" · ");
  const canSubmit =
    !inlineImageUploading &&
    !!categoryId &&
    trimmedTitle.length > 0 &&
    (type === "image"
      ? images.length > 0
      : type === "mixed"
        ? hasRichTextPlain
        : !!video);

  const handleSubmit = useCallback(async () => {
    if (!canSubmit || submitting || !categoryId) return;

    setSubmitting(true);
    try {
      let imageUrls: string[] | undefined;
      let videoUrl = "";

      if (type === "image") {
        // 编辑时回填的是远端地址，不用再传一遍
        const prepared: { uri: string; remote: boolean }[] = [];
        // 逐张压缩，避免同时解码多张原图占用过多内存。
        for (const asset of images) {
          if (/^https?:\/\//i.test(asset.uri)) {
            prepared.push({ uri: asset.uri, remote: true });
            continue;
          }
          const preparedUri = await prepareContentImage(
            asset.uri,
            asset.width ?? 0,
            asset.height ?? 0,
            asset.mimeType,
          );
          prepared.push({ uri: preparedUri, remote: false });
        }
        // 分批上传，限制并发，并保留本地图片和已发布图片的混排顺序。
        imageUrls = [];
        for (let i = 0; i < prepared.length; i += IMAGE_UPLOAD_BATCH_SIZE) {
          const batch = prepared.slice(i, i + IMAGE_UPLOAD_BATCH_SIZE);
          const urls = await Promise.all(
            batch.map((item) =>
              item.remote ? item.uri : uploadSingleImage(item.uri),
            ),
          );
          imageUrls.push(...urls);
        }
      } else if (type === "video" && video) {
        videoUrl = /^https?:\/\//i.test(video.uri)
          ? video.uri
          : await uploadSingleVideo(video.uri, video.mimeType);
      }

      // 选了新封面就上传，远端地址直接沿用
      const nextCover =
        cover && !/^https?:\/\//i.test(cover)
          ? await uploadSingleImage(cover)
          : cover;

      // 文章正文用富文本编辑器产出的 HTML，纯文本兜底。
      const plainBody = (
        type === "mixed" ? richTextPlainRef.current : body
      ).trim();
      let content = plainBody;
      if (type === "mixed") {
        const html = (await getRichTextHTML()).trim();
        // 把内联帖子选择器插入的链接升级成 ql-inline-article-list 卡片块，元数据来自 inlinePostsRef（编辑器本身存不下这种块）。
        const upgraded = upgradeInlinePosts(html, inlinePostsRef.current);
        content = htmlHasContent(upgraded)
          ? toArticleHtml(upgraded)
          : plainBody
            ? plainTextToHtml(plainBody)
            : "";
      }

      // 已选的走 tag_ids，手动输入的名字没有 id，走 tag_names 让后端现建
      const tag_ids = topics
        .map((topic) => topic.id)
        .filter((id): id is string => !!id);
      const tag_names = topics
        .filter((topic) => !topic.id)
        .map((topic) => (topic.name ?? "").trim())
        .filter(Boolean);

      const payload = {
        title: trimmedTitle,
        content,
        // 只有文章和视频带封面，图片类型忽略
        cover: type === "image" ? undefined : nextCover || undefined,
        images: imageUrls,
        video_url: videoUrl,
        sort: 0,
        category_id: categoryId,
        tag_ids,
        tag_names,
        status: "PUBLISHED" as const,
        require_login: settings.require_login,
        require_follow: settings.require_follow,
        require_payment: settings.require_payment,
        require_membership: settings.require_membership,
        // 列表页是否也要登录，跟随正文的登录限制
        list_require_login: settings.require_login,
        view_price: settings.require_payment ? settings.view_price : 0,
        type: type as CreateArticleDtoTypeEnum,
      };

      if (editId) {
        await api.articleControllerUpdate({ id: editId, dtoUpdateArticleRequest: payload });
        invalidateArticleCache("home");
        publishedRef.current = true;
        router.back();
      } else {
        const { data: response } = await api.articleControllerCreate({ dtoCreateArticleRequest: payload });
        const created = response.data;
        invalidateArticleCache("home");
        publishedRef.current = true;
        if (created?.id) {
          ArticleCache.set(String(created.id), { ...created, images: created.images ?? [] });
          router.replace({ pathname: "/article/[id]", params: { id: String(created.id) } });
        } else {
          // 保存已经成功，响应缺少 ID 时不留在发布页让用户重复提交。
          router.back();
        }
      }
    } catch (error) {
      if (isAuthRedirectedError(error)) return;
      console.error("Failed to publish article:", error);

      // 体积超限：把实际大小和上限都报出来，用户才知道该换多大的文件
      if (error instanceof FileTooLargeError) {
        showTooLargeToast(error.kind, error.size, error.limit);
        return;
      }

      if (!isHandledApiError(error)) toast.show(t("publish.failed"));
    } finally {
      setSubmitting(false);
    }
  }, [
    canSubmit,
    categoryId,
    cover,
    editId,
    getRichTextHTML,
    images,
    settings,
    showTooLargeToast,
    submitting,
    t,
    topics,
    body,
    trimmedTitle,
    type,
    video,
  ]);

  return (
    <SafeAreaView
      edges={["top"]}
      style={[styles.root, { backgroundColor: theme.card }]}
    >
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <View style={styles.headerSide}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("publish.back")}
            hitSlop={10}
            onPress={() => router.back()}
          >
            <HugeIcon
              icon={ArrowLeft01Icon}
              size={24}
              color={theme.foreground}
            />
          </Pressable>
        </View>
        <ThemedText size={18} fontWeight="600">
          {isEditing ? t("publish.editTitle") : t("publish.title")}
        </ThemedText>
        <View style={[styles.headerSide, styles.headerRight]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("publish.settings.title")}
            hitSlop={10}
            onPress={() => {
              // 顶栏的设置按钮常在键盘弹起时被点，先收键盘再展开面板
              dismissKeyboardBeforeSheet();
              settingsSheetRef.current?.present();
            }}
            style={styles.settingsButton}
          >
            <HugeIcon
              icon={Settings01Icon}
              size={22}
              color={theme.foreground}
            />
          </Pressable>
          <Button
            size="sm"
            shape="pill"
            label={t("publish.submit")}
            disabled={!canSubmit}
            loading={submitting}
            onPress={handleSubmit}
          />
        </View>
      </View>

      <View style={[styles.flex, isEditing && { paddingBottom: insets.bottom }]}>
        {loadingArticle ? (
          <View style={styles.editLoading}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : (
          <>
        <View style={styles.editorArea}>
          {/* 固定在上方，底部留白让滚动内容贴上来时不会紧挨着选择版区 */}
          <View style={styles.topOptions}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                dismissKeyboardBeforeSheet();
                sectionSheetRef.current?.present();
              }}
            style={[styles.optionRow, styles.sectionRow, { backgroundColor: theme.muted }]}
          >
            {selectedSection?.avatar ? (
              <AsyncImage
                source={{ uri: selectedSection.avatar }}
                style={styles.sectionAvatar}
                contentFit="cover"
                showLoading={false}
              />
            ) : (
              <HugeIcon
                icon={GridViewIcon}
                size={18}
                color={theme.mutedForeground}
              />
            )}
            <ThemedText
              size={13}
              color={selectedSection ? theme.foreground : theme.mutedForeground}
              style={styles.sectionLabel}
              numberOfLines={1}
            >
              {selectedSection?.name ?? t("publish.selectSection")}
            </ThemedText>
            <HugeIcon
              icon={ArrowDown01Icon}
              size={16}
              color={theme.mutedForeground}
            />
          </Pressable>

          {/* 封面：只有文章需要；视频的封面在视频编辑器里从视频里挑 */}
          {type === "mixed" ? (
            <View style={[styles.optionRow, styles.coverRow]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  cover ? t("publish.changeCover") : t("publish.addCover")
                }
                onPress={pickCover}
                style={styles.coverPick}
              >
                {cover ? (
                  <AsyncImage
                    source={{ uri: cover }}
                    style={styles.coverPreview}
                    contentFit="cover"
                    showLoading={false}
                  />
                ) : (
                  <HugeIcon
                    icon={ImageAdd01Icon}
                    size={18}
                    color={theme.mutedForeground}
                  />
                )}
                <ThemedText
                  size={13}
                  color={cover ? theme.foreground : theme.mutedForeground}
                  style={styles.coverLabel}
                  numberOfLines={1}
                >
                  {cover ? t("publish.changeCover") : t("publish.addCover")}
                </ThemedText>
              </Pressable>
              {cover ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("publish.removeCover")}
                  hitSlop={10}
                  onPress={removeCover}
                >
                  <HugeIcon
                    icon={Cancel01Icon}
                    size={16}
                    color={theme.mutedForeground}
                  />
                </Pressable>
              ) : null}
            </View>
          ) : null}
          </View>

          <KeyboardAvoidingView
            style={styles.flex}
            behavior="padding"
            automaticOffset
          >
            <ScrollView
              style={styles.flex}
              contentContainerStyle={styles.editorContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {type === "image" ? (
                <ScrollView
                  horizontal
                  ref={imageStripRef}
                  style={{ flexGrow: 0, height: imageTileSize }}
                  contentContainerStyle={styles.imageStrip}
                  keyboardShouldPersistTaps="handled"
                  showsHorizontalScrollIndicator={false}
                  onContentSizeChange={() => {
                    if (!revealUploadRef.current) return;
                    revealUploadRef.current = false;
                    imageStripRef.current?.scrollToEnd({ animated: true });
                  }}
                >
                  {images.map((asset, index) => (
                    <View
                      key={`${asset.assetId ?? asset.uri}-${index}`}
                      style={{ width: imageTileSize, height: imageTileSize }}
                    >
                      <AsyncImage
                        source={{ uri: asset.uri }}
                        style={styles.imageTile}
                        contentFit="cover"
                        showLoading={false}
                      />
                      <Pressable
                        hitSlop={6}
                        onPress={() => removeImage(index)}
                        style={styles.removeButton}
                      >
                        <HugeIcon
                          icon={Cancel01Icon}
                          size={14}
                          color="#ffffff"
                        />
                      </Pressable>
                    </View>
                  ))}
                  <Pressable
                    accessibilityRole="button"
                    disabled={images.length >= MAX_IMAGES}
                    onPress={pickImages}
                    style={[
                      styles.addTile,
                      {
                        width: imageTileSize,
                        height: imageTileSize,
                        backgroundColor: theme.muted,
                      },
                    ]}
                  >
                    <HugeIcon
                      icon={PlusSignIcon}
                      size={24}
                      color={theme.mutedForeground}
                    />
                    <ThemedText size={12} color={theme.mutedForeground}>
                      {images.length >= MAX_IMAGES
                        ? `${images.length}/${MAX_IMAGES}`
                        : t("publish.addImage")}
                    </ThemedText>
                  </Pressable>
                </ScrollView>
              ) : null}

              {type === "video" ? (
                video ? (
                  <View style={styles.videoCard}>
                    {/* 封面即入口：点封面进视频编辑器挑帧 */}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t("publish.videoEditor.entry")}
                      onPress={openVideoEditor}
                      style={styles.videoCover}
                    >
                      {cover ? (
                        <AsyncImage
                          source={{ uri: cover }}
                          style={styles.videoCoverImage}
                          contentFit="cover"
                          showLoading={false}
                        />
                      ) : (
                        <View style={styles.videoCoverFallback}>
                          <HugeIcon
                            icon={Video01Icon}
                            size={26}
                            color="#ffffff"
                          />
                        </View>
                      )}

                      <View
                        style={styles.videoCoverScrim}
                        pointerEvents="none"
                      />

                      <View style={styles.videoEditBadge}>
                        <HugeIcon
                          icon={PencilEdit01Icon}
                          size={13}
                          color="#ffffff"
                        />
                        <ThemedText size={12} fontWeight="600" color="#ffffff">
                          {t("publish.videoEditor.entry")}
                        </ThemedText>
                      </View>

                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t("publish.removeVideo")}
                        hitSlop={8}
                        onPress={removeVideo}
                        style={styles.videoRemove}
                      >
                        <HugeIcon
                          icon={Cancel01Icon}
                          size={14}
                          color="#ffffff"
                        />
                      </Pressable>
                    </Pressable>

                    <View style={styles.videoMeta}>
                      <ThemedText
                        size={13}
                        numberOfLines={1}
                        style={styles.flex}
                      >
                        {video.fileName ?? t("publish.video")}
                      </ThemedText>
                      <View style={styles.videoMetaRow}>
                        <ThemedText
                          size={11}
                          color={theme.mutedForeground}
                          numberOfLines={1}
                          style={styles.flex}
                        >
                          {videoMetaText}
                        </ThemedText>
                        <Pressable hitSlop={8} onPress={pickVideo}>
                          <ThemedText size={12} color={colors.primary}>
                            {t("publish.changeVideo")}
                          </ThemedText>
                        </Pressable>
                      </View>
                    </View>
                  </View>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    onPress={pickVideo}
                    style={[
                      styles.videoEmpty,
                      { backgroundColor: theme.muted },
                    ]}
                  >
                    <HugeIcon
                      icon={Video01Icon}
                      size={26}
                      color={theme.mutedForeground}
                    />
                    <ThemedText size={13} color={theme.mutedForeground}>
                      {t("publish.selectVideo")}
                    </ThemedText>
                    <ThemedText size={11} color={theme.mutedForeground}>
                      {t("publish.videoHint")}
                    </ThemedText>
                  </Pressable>
                )
              ) : null}

              <TextInput
                value={title}
                onChangeText={setTitle}
                placeholder={t("publish.titlePlaceholder")}
                placeholderTextColor={theme.mutedForeground}
                maxLength={200}
                onFocus={() => setEditorEngaged(false)}
                cursorColor={colors.primary}
                selectionColor={colors.primary}
                style={[
                  styles.titleInput,
                  {
                    color: theme.foreground,
                    borderBottomColor: theme.border,
                  },
                ]}
              />

              {type === "mixed" ? (
                <ArticleRichTextInput
                  ref={richTextInputRef}
                  // 编辑器是非受控的；切换类型后重新挂载时用缓存的 HTML 还原排版
                  defaultValue={editorInitialHtml}
                  placeholder={t("publish.articleBodyPlaceholder")}
                  onChangeText={richText.handleChangeText}
                  onFocus={() => {
                    setEditorEngaged(true);
                    richText.handleFocus();
                  }}
                  onBlur={richText.handleBlur}
                  onChangeSelection={handleRichSelectionChangeBase}
                  onChangeState={richText.handleStateChange}
                  onLinkDetected={richText.handleLinkDetected}
                />
              ) : (
                <TextInput
                  value={body}
                  onChangeText={setBody}
                  placeholder={t("publish.bodyPlaceholder")}
                  placeholderTextColor={theme.mutedForeground}
                  multiline
                  scrollEnabled={false}
                  onFocus={() => setEditorEngaged(false)}
                  onContentSizeChange={handleBodyContentSizeChange}
                  textAlignVertical="top"
                  cursorColor={colors.primary}
                  selectionColor={colors.primary}
                  style={[
                    styles.bodyInput,
                    {
                      color: theme.foreground,
                      height: Math.max(bodyHeight, bodyMinHeight),
                    },
                  ]}
                />
              )}
            </ScrollView>

            {type === "mixed" &&
            ((editorEngaged && keyboardShown) || toolbarOverlayOpen || richText.activeCard !== null) ? (
              // 工具栏要贴边铺满，抵消掉 editorArea 的左右内边距
              <View style={styles.toolbarBleed}>
                <ArticleRichTextToolbar
                  editorRef={richTextInputRef}
                  selectionRef={richTextSelectionRef}
                  activeState={richText.activeState}
                  activeLink={richText.activeLink}
                  activeCard={richText.activeCard}
                  onDismissCard={richText.dismissCard}
                  canUndo={richText.historyState.canUndo}
                  canRedo={richText.historyState.canRedo}
                  onUndo={richText.undo}
                  onRedo={richText.redo}
                  onContentChanged={markRichContentChanged}
                  onUploadingChange={setInlineImageUploading}
                  onOverlayChange={handleToolbarOverlayChange}
                  inlinePostsRef={inlinePostsRef}
                />
              </View>
            ) : null}
          </KeyboardAvoidingView>

          {/* 键盘展开或表情/sheet 顶替键盘时话题栏让位，收起后再恢复 */}
          {keyboardVisible || toolbarOverlayOpen ? null : (
            <View style={styles.topicSection}>
              <View style={styles.topicRow}>
                <Pressable
                  onPress={() => {
                    dismissKeyboardBeforeSheet();
                    topicSheetRef.current?.present();
                  }}
                  style={[styles.topicButton, { backgroundColor: theme.muted }]}
                >
                  <HugeIcon
                    icon={HashtagIcon}
                    size={16}
                    color={colors.primary}
                    strokeWidth={TOPIC_STROKE_WIDTH}
                  />
                  <ThemedText size={13} color={theme.mutedForeground}>
                    {t("publish.addTopic")}
                  </ThemedText>
                  <HugeIcon
                    icon={ArrowRight01Icon}
                    size={14}
                    color={theme.mutedForeground}
                  />
                </Pressable>
              </View>

              {topics.length > 0 ? (
                <View style={styles.topicChips}>
                  {topics.map((topic) => (
                    <Chip
                      key={getTopicKey(topic)}
                      size="sm"
                      selected
                      label={`#${topic.name}`}
                      style={styles.topicChip}
                      onClose={() => removeTopic(topic)}
                    />
                  ))}
                </View>
              ) : null}
            </View>
          )}
        </View>

        {!isEditing && (
          <View
            style={[
              styles.typeBar,
              {
                backgroundColor: theme.card,
                borderTopColor: theme.border,
                paddingBottom: Math.max(insets.bottom, 8),
              },
            ]}
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={styles.typeScroll}
              contentContainerStyle={styles.typeScrollContent}
            >
              {types.map((item) => {
                const active = item.value === type;

                return (
                  <Pressable
                    key={item.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      void handleSelectType(item.value);
                    }}
                    style={styles.typeItem}
                  >
                    <ThemedText
                      size={15}
                      fontWeight={active ? "600" : "400"}
                      color={active ? colors.primary : theme.mutedForeground}
                    >
                      {item.label}
                    </ThemedText>
                    <View
                      style={[
                        styles.typeIndicator,
                        {
                          backgroundColor: colors.primary,
                          // 用透明度切换选中态：Android 上改 backgroundColor 会重建背景 drawable，把 borderRadius 丢掉
                          opacity: active ? 1 : 0,
                        },
                      ]}
                    />
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}
          </>
        )}
      </View>

      <SectionPickerSheet
        ref={sectionSheetRef}
        parents={categories}
        selectedValue={categoryId}
        onSelect={setCategoryId}
      />

      <TopicPickerSheet
        ref={topicSheetRef}
        selectedTopics={topics}
        onConfirm={setTopics}
      />

      <PublishSettingsSheet
        ref={settingsSheetRef}
        value={settings}
        onChange={setSettings}
      />

      {/* 封面裁剪：和文章卡片一致的 16:9 */}
      <ImageCropperSheet
        ref={cropperRef}
        mode="banner"
        bannerSize={{ width: 1600, height: 900 }}
        shape="rect"
        onCrop={handleCoverCropped}
      />

      {/* 视频编辑器：预览 + 拖进度 + 挑封面帧，封面也在这里定 */}
      <VideoEditorSheet
        ref={videoEditorRef}
        videoUri={video?.uri ?? ""}
        duration={video?.duration ?? 0}
        fileName={video?.fileName ?? undefined}
        fileSize={video?.fileSize ?? undefined}
        onConfirm={handleVideoCoverChosen}
      />

      {submitting ? (
        <View style={styles.uploadingOverlay}>
          <ActivityIndicator color="#ffffff" />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  /** 编辑模式载入详情时的占位 */
  editLoading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  flex: {
    flex: 1,
  },
  header: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerSide: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
  },
  /** 顶部栏右侧：设置 + 发布按钮 */
  settingsButton: {
    marginRight: 12,
  },
  headerRight: {
    justifyContent: "flex-end",
  },
  editorArea: {
    flex: 1,
    paddingHorizontal: PAGE_PADDING,
  },
  topOptions: {
    paddingBottom: 16,
  },
  editorContent: {
    flexGrow: 1,
    paddingTop: 0,
    paddingBottom: 16,
    gap: 20,
  },
  /** 工具栏贴满屏宽：抵消 editorArea 的 PAGE_PADDING */
  toolbarBleed: {
    marginHorizontal: -PAGE_PADDING,
  },
  optionRow: {
    height: 40,
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    maxWidth: "100%",
    gap: 8,
    paddingHorizontal: 12,
  },
  sectionRow: {
    marginTop: 16,
    borderRadius: 8,
  },
  sectionAvatar: {
    width: 24,
    height: 24,
    borderRadius: 8,
  },
  sectionLabel: {
    flexShrink: 1,
  },
  coverRow: {
    marginTop: 8,
  },
  coverPick: {
    height: "100%",
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  coverPreview: {
    width: 24,
    height: 24,
    borderRadius: 8,
  },
  coverLabel: {
    flexShrink: 1,
  },
  imageStrip: {
    gap: IMAGE_GAP,
  },
  imageTile: {
    width: "100%",
    height: "100%",
    borderRadius: 8,
  },
  addTile: {
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  removeButton: {
    position: "absolute",
    top: 4,
    right: 4,
    width: 20,
    height: 20,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.6)",
    alignItems: "center",
    justifyContent: "center",
  },
  videoCard: {
    gap: 10,
  },
  /** 16:9 封面：既是缩略图，也是进入视频编辑器的入口 */
  videoCover: {
    width: "100%",
    aspectRatio: 16 / 9,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: "#000000",
  },
  videoCoverImage: {
    width: "100%",
    height: "100%",
  },
  videoCoverFallback: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#1c1c1e",
  },
  /** 底部压一层深色，保证任何画面上白字都读得清 */
  videoCoverScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 56,
    backgroundColor: "rgba(0,0,0,0.38)",
  },
  videoEditBadge: {
    position: "absolute",
    left: 10,
    bottom: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  videoRemove: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  videoMeta: {
    gap: 4,
  },
  videoMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  videoEmpty: {
    height: 132,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  titleInput: {
    // 标题只比正文略大一点就够，20/700 在手机上又大又重，压过下面的正文。
    fontSize: 18,
    fontWeight: "600",
    // Android 的 TextInput 自带一点左右内边距，不清零标题文字会比正文往右缩几像素，和下方正文 / 富文本编辑器的左边缘对不齐。
    paddingHorizontal: 0,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bodyInput: {
    // 和富文本编辑器同一套正文排版：16 / 26（1.6 倍），两种模式切换时字号和行距不会跳
    fontSize: 16,
    lineHeight: 26,
    paddingVertical: 8,
    paddingHorizontal: 0,
  },
  topicSection: {
    gap: 12,
    paddingVertical: 12,
  },
  topicRow: {
    flexDirection: "row",
  },
  topicButton: {
    height: 32,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
  },
  topicChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  topicChip: {
    maxWidth: "100%",
  },
  typeBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
  },
  /** 横向滚动，类型多了可以左右滑 */
  typeScroll: {
    flexGrow: 0,
  },
  typeScrollContent: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 24,
    paddingHorizontal: 16,
  },
  typeItem: {
    alignItems: "center",
    justifyContent: "center",
    // 给底部的胶囊指示器留出位置，和项目 tab 的 bottom: 4 对应
    paddingBottom: 14,
  },
  /** 和 app/(tabs) 的 tabIndicator 一致：20×4 主色胶囊，贴底居中 */
  typeIndicator: {
    position: "absolute",
    bottom: 4,
    left: "50%",
    marginLeft: -10,
    width: 20,
    height: 4,
    borderRadius: 2,
  },
  uploadingOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
});
