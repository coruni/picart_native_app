import { api } from "@/api";
import type { DtoPrivateMessageDto } from "@/api/generated";
import EmojiPanel from "@/components/comment/CommentComposerModal/EmojiPanel";
import type {
  EmojiGroup,
  EmojiItem,
} from "@/components/comment/CommentComposerModal/composerTypes";
import {
  getCachedEmojiPayload,
  primeEmojiCache,
  readEmojiCache,
} from "@/components/comment/CommentComposerModal/emojiCache";
import {
  createEmojiImageItem,
  getRichPlainText,
  hasRichContent,
  serializeRichContentToHtml,
} from "@/components/comment/CommentComposerModal/richContent";
import { Avatar } from "@/components/ui/Avatar";
import AsyncImage from "@/components/ui/AsyncImage";
import Clipboard from "@react-native-clipboard/clipboard";

import ChatImageViewer, {
  ChatImageViewerItem,
} from "@/components/media/ChatImageViewer";
import FloatingActionMenu, {
  type FloatingMenuAction,
  type FloatingMenuAnchor,
} from "@/components/feedback/FloatingActionMenu";
import { MenuView, type MenuAction } from "@react-native-menu/menu";
import ThemedText from "@/components/ui/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { toast } from "@/hooks/useToast";
import {
  loadCachedMessagesSync,
  markCachedMessageRecalled,
  upsertCachedMessages,
} from "@/lib/chat-cache";
import { messageSocketClient } from "@/lib/message-socket";
import { toDate } from "@/lib/time";
import { useAuthStore } from "@/store/authStore";
import { getImageUrl } from "@/lib/image";
import { useLocalSearchParams, useNavigation } from "expo-router";
import type { TFunction } from "i18next";
import SentIcon from "@hugeicons/core-free-icons/SentIcon";
import SmileIcon from "@hugeicons/core-free-icons/SmileIcon";
import KeyboardIcon from "@hugeicons/core-free-icons/KeyboardIcon";
import HugeIcon from "@/components/ui/HugeIcon";
import React, {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
  FlatList,
  Image,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type ScrollViewProps,
} from "react-native";
import {
  KeyboardChatScrollView,
  KeyboardController,
  KeyboardEvents,
  KeyboardGestureArea,
  KeyboardStickyView,
  useKeyboardState,
  useReanimatedKeyboardAnimation,
  type KeyboardChatScrollViewProps,
} from "react-native-keyboard-controller";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { CHAT_ENTER } from "@/constants/motion";
import {
  RichTextInput,
  type RichTextContentItem,
  type RichTextInputRef,
} from "react-native-rich-text-fabric";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

type ChatMessage =
  DtoPrivateMessageDto;

type PrivateMessagePayload = {
  urls?: string[];
  imageUrl?: string;
  url?: string;
};

// 本地乐观消息的 id 前缀，服务端回包后整条替换掉
const LOCAL_ID_PREFIX = "local-";
const CHAT_PAGE_SIZE = 30;

const RE_HTML_TAG = /<[^>]+>/;
const RE_HTML_BR = /<br\s*\/?>/gi;
const RE_HTML_TAGS = /<[^>]*>/g;
const RE_BUBBLE_EMOJI_IMG =
  /<img\b[^>]*class="[^"]*ql-emoji-embed__img[^"]*"[^>]*>/gi;
const RE_BUBBLE_EMOJI_SPAN =
  /<span\s+class="ql-emoji-embed"[^>]*\btitle="([^"]*)"[^>]*>[\s\S]*?<\/span>/gi;
const RE_BUBBLE_EMOJI_SPAN_NO_TITLE =
  /<span\s+class="ql-emoji-embed"[^>]*>[\s\S]*?<\/span>/gi;
const RE_IMG_SRC = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;

// Inline emoji and bubble text share a line-box.
const BUBBLE_EMOJI_SIZE = 28;
const BUBBLE_LINE_HEIGHT = 28;

type BubbleSegment =
  | { type: "text"; text: string }
  | { type: "emoji"; src: string };

function decodeBasicEntities(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ");
}

function looksLikeHtml(value: string): boolean {
  return RE_HTML_TAG.test(value);
}

// 复制到剪贴板的纯文本：表情 span 换成 [标题]，其余标签丢掉
function messageToPlainText(content: string): string {
  if (!content) return "";
  if (!looksLikeHtml(content)) return content;
  return decodeBasicEntities(
    content
      .replace(RE_BUBBLE_EMOJI_SPAN, (_, title: string) =>
        title ? `[${title}]` : "[emoji]",
      )
      .replace(RE_BUBBLE_EMOJI_SPAN_NO_TITLE, "[emoji]")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(RE_HTML_TAGS, ""),
  ).trim();
}

// Parse the HTML produced by serializeRichContentToHtml into a flat list of text / emoji segments.
function parseBubbleHtml(html: string): BubbleSegment[] {
  const segments: BubbleSegment[] = [];
  let lastIndex = 0;
  RE_BUBBLE_EMOJI_IMG.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = RE_BUBBLE_EMOJI_IMG.exec(html))) {
    if (match.index > lastIndex) {
      const textChunk = html.slice(lastIndex, match.index);
      const plain = decodeBasicEntities(
        textChunk.replace(RE_HTML_BR, "\n").replace(RE_HTML_TAGS, ""),
      );
      if (plain) segments.push({ type: "text", text: plain });
    }
    const srcMatch = match[0].match(RE_IMG_SRC);
    const src = srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3] ?? "";
    if (src) segments.push({ type: "emoji", src });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < html.length) {
    const tail = html.slice(lastIndex);
    const plain = decodeBasicEntities(
      tail.replace(RE_HTML_BR, "\n").replace(RE_HTML_TAGS, ""),
    );
    if (plain) segments.push({ type: "text", text: plain });
  }
  return segments;
}

// Baseline (collapsed) height of the bottom input row.
const INPUT_MIN_HEIGHT = 40;
// Vertical padding around the input row inside the sticky bar.
const INPUT_BAR_V_PADDING = 16; // 8 top + 8 bottom, see inputRow style
const EMOJI_PANEL_HEIGHT = 260;
const BASE_BOTTOM_HEIGHT = INPUT_MIN_HEIGHT + INPUT_BAR_V_PADDING;

function resolveMessageImageUrls(payload?: PrivateMessagePayload): string[] {
  if (Array.isArray(payload?.urls)) {
    return payload.urls.filter(
      (url): url is string => typeof url === "string" && Boolean(url.trim()),
    );
  }

  if (payload) {
    if (typeof payload.imageUrl === "string" && payload.imageUrl.trim()) {
      return [payload.imageUrl];
    }
    if (typeof payload.url === "string" && payload.url.trim()) {
      return [payload.url];
    }
  }

  return [];
}

function getMessagePayloadUrls(payload?: PrivateMessagePayload): string[] {
  if (Array.isArray(payload?.urls)) {
    return payload.urls.filter(
      (url): url is string => typeof url === "string" && Boolean(url.trim()),
    );
  }

  if (typeof payload?.url === "string" && payload.url.trim()) {
    return [payload.url];
  }

  if (typeof payload?.imageUrl === "string" && payload.imageUrl.trim()) {
    return [payload.imageUrl];
  }

  return [];
}

function matchesPendingMessage(
  pending: ChatMessage,
  incoming: ChatMessage,
): boolean {
  if (!pending.id || !pending.id.startsWith(LOCAL_ID_PREFIX)) {
    return false;
  }

  // uid 是 UUID，Number() 恒为 NaN，NaN !== NaN 会让匹配永远失败（乐观气泡永远换不掉）
  if (
    String(pending.sender_id ?? "") !== String(incoming.sender_id ?? "") ||
    pending.message_kind !== incoming.message_kind ||
    (pending.content || "") !== (incoming.content || "")
  ) {
    return false;
  }

  const pendingUrls = getMessagePayloadUrls(
    (pending.payload as PrivateMessagePayload) || undefined,
  );
  const incomingUrls = getMessagePayloadUrls(
    (incoming.payload as PrivateMessagePayload) || undefined,
  );

  if (pendingUrls.length !== incomingUrls.length) {
    return false;
  }

  return pendingUrls.every((url, index) => url === incomingUrls[index]);
}

// FIX: dismiss-after-send is a single toggle
const DISMISS_KEYBOARD_ON_SEND = true;

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

// Day label for group divider
function getDayLabel(dateStr: string, t: TFunction): string {
  const date = toDate(dateStr);
  if (!date) return "";

  const now = new Date();

  if (isSameDay(date, now)) {
    return t("chat.today");
  }

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (isSameDay(date, yesterday)) {
    return t("chat.yesterday");
  }

  const diffDays = Math.floor((now.getTime() - date.getTime()) / 86400000);
  if (diffDays < 7) {
    const weekdayKeys = [
      "sunday",
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
    ];
    return t(`chat.${weekdayKeys[date.getDay()]}`);
  }

  return t("chat.monthDay", {
    month: date.getMonth() + 1,
    day: date.getDate(),
  });
}

// Grouped message item - either a day divider or a message
type GroupedMessageItem =
  | { type: "divider"; label: string; key: string }
  | { type: "message"; data: ChatMessage };

function groupMessagesByDay(
  messages: ChatMessage[],
  t: TFunction,
): GroupedMessageItem[] {
  // Messages from API are newest-first, reverse for chronological grouping
  const reversed = [...messages].reverse();

  const result: GroupedMessageItem[] = [];
  let lastDayKey = "";

  for (const msg of reversed) {
    const date = new Date(msg.created_at ?? "");
    const dayKey = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

    if (dayKey !== lastDayKey) {
      lastDayKey = dayKey;
      result.push({
        type: "divider",
        label: getDayLabel(msg.created_at ?? "", t),
        key: `divider-${dayKey}`,
      });
    }
    result.push({ type: "message", data: msg });
  }

  // Reverse back so newest is at index 0 (bottom when inverted)
  return result.reverse();
}

// Day divider component
function DayDivider({ label }: { label: string }) {
  const { theme } = useTheme();
  return (
    <View style={styles.dayDividerContainer}>
      <View
        style={[styles.dayDividerLine, { backgroundColor: theme.border }]}
      />
      <View
        style={[
          styles.dayDividerBadge,
          { backgroundColor: theme.secondaryBackground },
        ]}
      >
        <ThemedText size={12} color={theme.mutedForeground}>
          {label}
        </ThemedText>
      </View>
      <View
        style={[styles.dayDividerLine, { backgroundColor: theme.border }]}
      />
    </View>
  );
}

type ChatScrollRef = React.ElementRef<typeof KeyboardChatScrollView>;

const VirtualizedListScrollView = forwardRef<
  ChatScrollRef,
  ScrollViewProps & KeyboardChatScrollViewProps
>(({ inverted, ...props }, ref) => {
  const { bottom } = useSafeAreaInsets();

  return (
    <KeyboardChatScrollView
      ref={ref}
      automaticallyAdjustContentInsets={false}
      contentInsetAdjustmentBehavior="never"
      keyboardDismissMode="interactive"
      // 不能用 "persistent" —— 它按「底部栏浮在列表上方」的场景设计，键盘收起后内容不会回落，会永久多出一段键盘高度的空白，看起来就是页面被顶上去不还原。
      keyboardLiftBehavior="always"
      inverted={inverted}
      // 所以只需抬 K - bottom 就正好贴住键盘顶边 —— 这个值和 KeyboardStickyView 的 opened 必须互为相反数（见下方底部栏）。
      offset={bottom}
      {...props}
    />
  );
});
VirtualizedListScrollView.displayName = "VirtualizedListScrollView";

// Image item component with aspect ratio support
function MessageImageItem({
  url,
  index,
  isSingle,
  messageId,
  onImagePress,
  onLongPress,
}: {
  url: string;
  index: number;
  isSingle: boolean;
  messageId: string;
  onImagePress?: (urls: string[], index: number) => void;
  onLongPress?: (target: View | null) => void;
}) {
  const itemRef = React.useRef<View>(null);
  const [aspectRatio, setAspectRatio] = React.useState<number | null>(null);

  const handleLoad = React.useCallback(() => {
    Image.getSize(
      url,
      (width, height) => {
        setAspectRatio(width / height);
      },
      () => {
        // fallback to 1:1 if size detection fails
        setAspectRatio(1);
      },
    );
  }, [url]);

  React.useEffect(() => {
    handleLoad();
  }, [handleLoad]);

  const containerStyle = isSingle
    ? styles.imageItemSingle
    : styles.imageItemMultiple;

  const imageStyle = React.useMemo(() => {
    if (!aspectRatio || !isSingle) {
      return isSingle ? styles.messageImageSingle : styles.messageImageMultiple;
    }
    // For single images, use aspect ratio with max constraints
    const maxWidth = 240;
    const maxHeight = 320;
    let displayWidth = maxWidth;
    let displayHeight = displayWidth / aspectRatio;

    if (displayHeight > maxHeight) {
      displayHeight = maxHeight;
      displayWidth = displayHeight * aspectRatio;
    }

    return {
      width: displayWidth,
      height: displayHeight,
      borderRadius: 12,
    };
  }, [aspectRatio, isSingle]);

  return (
    <Pressable
      ref={itemRef}
      key={`${messageId}-${url}-${index}`}
      onPress={() => onImagePress?.([url], 0)}
      onLongPress={
        onLongPress ? () => onLongPress(itemRef.current) : undefined
      }
      delayLongPress={350}
      style={containerStyle}
    >
      <AsyncImage
        source={{ uri: url }}
        style={imageStyle}
        showLoading={false}
      />
    </Pressable>
  );
}

function MessageBubble({
  message,
  isOwn,
  avatarUrl,
  theme,
  colors,
  isDark,
  animateEnter,
  onImagePress,
  onRecall,
}: {
  message: ChatMessage;
  isOwn: boolean;
  avatarUrl?: string;
  theme: ReturnType<typeof useTheme>["theme"];
  colors: ReturnType<typeof useTheme>["colors"];
  isDark: boolean;
  animateEnter?: boolean;
  onImagePress?: (urls: string[], index: number) => void;
  onRecall?: (messageId: string) => void;
}) {
  const { t } = useTranslation();
  const reduceMotion = useReducedMotion();
  const enter = useSharedValue(animateEnter ? 0 : 1);
  const enterOpacity = useSharedValue(animateEnter ? 0 : 1);

  // 新消息入场（尾角弹出）：只有本次新到的行会传 animateEnter，首屏 / 刷新 / 翻历史都不播
  useEffect(() => {
    if (!animateEnter) return;
    if (reduceMotion) {
      enter.value = 1;
      enterOpacity.value = withTiming(1, CHAT_ENTER.reducedOpacity);
      return;
    }
    enter.value = withSpring(1, CHAT_ENTER.spring);
    enterOpacity.value = withTiming(1, CHAT_ENTER.opacity);
  }, [animateEnter, reduceMotion, enter, enterOpacity]);

  const bubbleEnterStyle = useAnimatedStyle(() => {
    if (reduceMotion) return { opacity: enterOpacity.value };
    return {
      opacity: enterOpacity.value,
      transform: [
        {
          scale:
            CHAT_ENTER.scaleFrom +
            enter.value * (1 - CHAT_ENTER.scaleFrom),
        },
      ],
    };
  });

  const avatarEnterStyle = useAnimatedStyle(() => ({
    opacity: enterOpacity.value,
  }));

  const isRecalled = message.is_recalled;
  const payload = message.payload as PrivateMessagePayload | undefined;
  const imageUrls = resolveMessageImageUrls(payload);
  const rawContent = message.content ?? "";
  const isHtmlContent = looksLikeHtml(rawContent);
  const bubbleSegments = React.useMemo(
    () => (isHtmlContent ? parseBubbleHtml(rawContent) : []),
    [isHtmlContent, rawContent],
  );
  // Render the content row whenever there is anything to show.
  const hasContent = isHtmlContent
    ? bubbleSegments.length > 0
    : Boolean(rawContent.trim());

  const [menuVisible, setMenuVisible] = React.useState(false);
  const [menuAnchor, setMenuAnchor] = React.useState<FloatingMenuAnchor | null>(
    null,
  );
  const bubbleRef = React.useRef<View>(null);
  const canRecall = isOwn && !isRecalled && message.id != null;

  const copyableText = React.useMemo(
    () => messageToPlainText(rawContent),
    [rawContent],
  );

  const menuActions: FloatingMenuAction[] = React.useMemo(() => {
    const actions: FloatingMenuAction[] = [];
    if (copyableText) {
      actions.push({
        label: t("chat.copy"),
        onPress: () => {
          Clipboard.setString(copyableText);
        },
      });
    }
    if (canRecall) {
      actions.push({
        label: t("chat.recall"),
        destructive: true,
        onPress: () => {
          if (message.id != null) onRecall?.(message.id);
        },
      });
    }
    return actions;
  }, [canRecall, copyableText, message.id, onRecall, t]);

  const canShowMenu = menuActions.length > 0;
  // iOS 走系统 UIMenu（长按由 MenuView 的 UIContextMenuInteraction 接管）；
  // Android 的 MenuView 会拦截全部触摸（挡住列表滚动和图片点击），保留自绘 Material 弹层
  const usesNativeMenu = Platform.OS === "ios";

  const nativeMenuActions: MenuAction[] = React.useMemo(() => {
    const actions: MenuAction[] = [];
    if (copyableText) {
      actions.push({ id: "copy", title: t("chat.copy") });
    }
    if (canRecall) {
      actions.push({
        id: "recall",
        title: t("chat.recall"),
        attributes: { destructive: true },
      });
    }
    return actions;
  }, [canRecall, copyableText, t]);

  const handleNativeMenuAction = React.useCallback(
    ({ nativeEvent }: { nativeEvent: { event: string } }) => {
      if (nativeEvent.event === "copy") {
        if (copyableText) Clipboard.setString(copyableText);
        return;
      }
      if (nativeEvent.event === "recall" && message.id != null) {
        onRecall?.(message.id);
      }
    },
    [copyableText, message.id, onRecall],
  );

  // 用窗口坐标量气泡位置，浮层贴着它上沿，放不下就翻到下面
  const measureAndShowMenu = React.useCallback(
    (target: View | null) => {
      if (!canShowMenu || !target) return;
      target.measureInWindow((x, y, width, height) => {
        setMenuAnchor({ x, y, width, height });
        setMenuVisible(true);
      });
    },
    [canShowMenu],
  );

  // 纯表情消息有些平台不换行，气泡会被撑出列宽，所以单独判断出来兜一下
  // <Text>: RN treats inline <Image> as one long unbreakable run on some
  // platforms, pushing the bubble wider than the column max. Detect the
  // emoji-only case so we can render it in a flex-wrap row instead.
  const isEmojiOnly =
    isHtmlContent &&
    bubbleSegments.length > 0 &&
    bubbleSegments.every((seg) => seg.type === "emoji");

  if (isRecalled) {
    return (
      <View style={[styles.messageRow, styles.messageRowRecalled]}>
        <ThemedText size={12} color={theme.mutedForeground} variant="muted">
          {isOwn ? t("chat.recalledBySelf") : t("chat.recalledByOther")}
        </ThemedText>
      </View>
    );
  }

  const bubbleBackground = isOwn
    ? { backgroundColor: theme.primary }
    : { backgroundColor: theme.card };

  // 气泡朝向头像的那一角收成 4（自己右下 / 对方左下），形成「说话方向」的指向。
  const bubbleTail = isOwn ? styles.bubbleTailOwn : styles.bubbleTailOther;

  // 长按触发：iOS 由外层 MenuView（系统 UIMenu）接管，Android 才挂 JS 长按
  const handleLongPress = (target: View | null) => {
    if (usesNativeMenu) return;
    measureAndShowMenu(target);
  };

  const messageContent = (
    <>
      {imageUrls.length > 0 && (
        <View
          style={[
            styles.imageGrid,
            imageUrls.length === 1
              ? styles.imageGridSingle
              : styles.imageGridMultiple,
          ]}
        >
          {imageUrls.map((url, index) => (
            <MessageImageItem
              key={`${message.id}-${url}-${index}`}
              url={url}
              index={index}
              isSingle={imageUrls.length === 1}
              messageId={message.id!}
              onImagePress={onImagePress}
              onLongPress={
                canShowMenu ? (target) => handleLongPress(target) : undefined
              }
            />
          ))}
        </View>
      )}
      {hasContent && (
        <Pressable
          ref={bubbleRef}
          onLongPress={
            canShowMenu
              ? () => handleLongPress(bubbleRef.current)
              : undefined
          }
          delayLongPress={350}
          style={[styles.bubble, bubbleTail, bubbleBackground]}
        >
          {isEmojiOnly ? (
            <View style={styles.bubbleEmojiRow}>
              {bubbleSegments.map((seg, idx) =>
                seg.type === "emoji" ? (
                  <Image
                    key={`e-${idx}`}
                    source={{ uri: seg.src }}
                    style={styles.bubbleEmojiImage}
                    resizeMode="contain"
                  />
                ) : null,
              )}
            </View>
          ) : (
            <ThemedText
              size={15}
              lineHeight={22}
              variant={isOwn ? "onPrimary" : "default"}
              style={styles.bubbleText}
            >
              {isHtmlContent
                ? bubbleSegments.map((seg, idx) =>
                    seg.type === "text" ? (
                      <ThemedText
                        key={`t-${idx}`}
                        size={15}
                        lineHeight={22}
                        variant={isOwn ? "onPrimary" : "default"}
                      >
                        {seg.text}
                      </ThemedText>
                    ) : (
                      <Image
                        key={`e-${idx}`}
                        source={{ uri: seg.src }}
                        style={styles.bubbleEmojiImage}
                        resizeMode="contain"
                      />
                    ),
                  )
                : rawContent}
            </ThemedText>
          )}
        </Pressable>
      )}
    </>
  );

  return (
    <View
      style={[
        styles.messageRow,
        isOwn ? styles.messageRowOwn : styles.messageRowOther,
      ]}
    >
      {isOwn ? null : (
        <Animated.View
          style={[
            styles.avatarContainer,
            styles.avatarContainerLeft,
            avatarEnterStyle,
          ]}
        >
          <Avatar uri={avatarUrl} size={36} />
        </Animated.View>
      )}
      <Animated.View
        style={[
          styles.bubbleColumn,
          isOwn ? styles.bubbleColumnOwn : styles.bubbleColumnOther,
          isOwn ? styles.bubbleOriginOwn : styles.bubbleOriginOther,
          bubbleEnterStyle,
        ]}
      >
        {usesNativeMenu && canShowMenu ? (
          <MenuView
            actions={nativeMenuActions}
            onPressAction={handleNativeMenuAction}
            shouldOpenOnLongPress
            themeVariant={isDark ? "dark" : "light"}
            style={[
              styles.bubbleMenuHost,
              isOwn ? styles.bubbleColumnOwn : styles.bubbleColumnOther,
            ]}
          >
            {messageContent}
          </MenuView>
        ) : (
          messageContent
        )}
      </Animated.View>
      {canShowMenu && !usesNativeMenu && (
        <FloatingActionMenu
          visible={menuVisible}
          anchor={menuAnchor}
          actions={menuActions}
          onClose={() => setMenuVisible(false)}
        />
      )}
    </View>
  );
}

export default function ChatScreen() {
  const {
    id,
    nickname: nicknameParam,
    username: usernameParam,
    avatar: avatarParam,
  } = useLocalSearchParams<{
    id: string;
    nickname?: string;
    username?: string;
    avatar?: string;
  }>();
  const navigation = useNavigation();
  const { theme, colors, isDark } = useTheme();
  const user = useAuthStore((state) => state.profile ?? state.user);
  const { t } = useTranslation();

  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    const viewerId = useAuthStore.getState().user?.id ?? "";
    const counterpartId = id ?? "";
    if (!viewerId || !counterpartId) return [];
    return loadCachedMessagesSync(viewerId, counterpartId);
  });
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [richContent, setRichContent] = useState<RichTextContentItem[]>([]);
  const [plainContent, setPlainContent] = useState("");
  const [sending, setSending] = useState(false);
  const [showPanel, setShowPanel] = useState(false);
  /** 首次输入时空闲预载，直接点击面板时也可立即挂载。 */
  const [panelMounted, setPanelMounted] = useState(false);

  const [emojiGroups, setEmojiGroups] = useState<EmojiGroup[]>(
    () => getCachedEmojiPayload()?.groups ?? [],
  );
  const [selectedEmojiGroupIndex, setSelectedEmojiGroupIndex] = useState(0);
  const selectedEmojiItems = React.useMemo(() => {
    if (selectedEmojiGroupIndex === 0) {
      return emojiGroups.flatMap((group) => group.items);
    }
    return emojiGroups[selectedEmojiGroupIndex - 1]?.items ?? [];
  }, [emojiGroups, selectedEmojiGroupIndex]);

  const [counterpart, setCounterpart] = useState<{
    id: string;
    nickname: string;
    avatar: string;
  } | null>(() => {
    if (!id) return null;
    const displayName = nicknameParam || usernameParam || "";
    if (!displayName && !avatarParam) return null;
    return {
      id,
      nickname: displayName,
      avatar: avatarParam || "",
    };
  });

  // Image viewer state
  const [viewerImages, setViewerImages] = useState<ChatImageViewerItem[]>([]);

  const inputRef = useRef<RichTextInputRef>(null);
  const flatListRef = useRef<FlatList>(null);
  const mountedRef = useRef(true);

  // 本次「新到」的消息 id：只有这些行播入场动画（首屏缓存、刷新、翻历史都不播）
  const freshMessageIdsRef = useRef<Set<string>>(new Set());
  const markMessageFresh = useCallback((messageId?: string | null) => {
    if (!messageId) return;
    freshMessageIdsRef.current.add(messageId);
    // 动画播完就摘掉标记：列表回收重挂时不会再弹一次
    setTimeout(() => {
      freshMessageIdsRef.current.delete(messageId);
    }, CHAT_ENTER.freshWindowMs);
  }, []);

  const { bottom: safeBottom } = useSafeAreaInsets();

  const extraContentPadding = useSharedValue(0);

  const reportBottomBarHeight = useCallback(
    (height: number) => {
      extraContentPadding.value = withTiming(
        Math.max(height - BASE_BOTTOM_HEIGHT, 0),
        { duration: 200 },
      );
    },
    [extraContentPadding],
  );

  const onInputLayout = useCallback(
    (e: LayoutChangeEvent) => {
      reportBottomBarHeight(e.nativeEvent.layout.height);
    },
    [reportBottomBarHeight],
  );

  const isFetchingRef = useRef(false);
  const hasInitiallyLoadedRef = useRef(false);

  const userId = typeof id === "string" && id && id !== "undefined" ? id : "";

  useLayoutEffect(() => {
    navigation.setOptions({
      title: counterpart?.nickname || t("chat.title"),
    });
  }, [navigation, counterpart?.nickname, t]);

  const fetchMessages = useCallback(
    async (isRefresh = false, cursor?: string | null) => {
      if (!userId) return;
      if (isFetchingRef.current) return;
      const safeCursor =
        typeof cursor === "string" && cursor.trim() ? cursor : undefined;
      isFetchingRef.current = true;

      if (isRefresh) {
        setLoading(true);
      } else {
        setLoadingMore(true);
      }
      try {
        const res = await api.messageControllerGetPrivateConversation({
          userId: userId,
          cursor: safeCursor,
          limit: CHAT_PAGE_SIZE,
        });
        if (mountedRef.current) {
          // 后端过渡期同时给 data 与 list（同一份切片），新代码读 list
          const data = res.data?.data?.list ?? res.data?.data?.data ?? [];
          const meta = res.data?.data?.meta;
          const hasMoreData = meta?.has_more ?? false;
          const nextCursorData = meta?.next_cursor ?? null;

          if (isRefresh) {
            setMessages(data);
          } else {
            setMessages((prev) => [...prev, ...data]);
          }

          const viewerId = user?.id ?? "";
          const counterpartId = userId ?? "";
          if (viewerId && counterpartId && data.length > 0) {
            void upsertCachedMessages(viewerId, counterpartId, data);
          }

          setHasMore(hasMoreData);
          setNextCursor(nextCursorData);

          if (data.length > 0 && !counterpart) {
            const first = data[0];
            const isOwnMsg = first.sender_id === user?.id;
            const cp = isOwnMsg ? first.receiver : first.sender;
            if (cp) {
              setCounterpart({
                id: cp.id ?? "",
                nickname: cp.nickname || cp.username || t("chat.user"),
                avatar: cp.avatar || "",
              });
            }
          }

          if (isRefresh) {
            const unreadIds = data
              .filter(
                (item) =>
                  item.receiver_id != null &&
                  viewerId !== "" &&
                  String(item.receiver_id) === String(viewerId) &&
                  !item.is_read,
              )
              .map((item) => String(item.id));

            if (unreadIds.length > 0) {
              try {
                if (messageSocketClient.isConnected) {
                  await messageSocketClient.markPrivateMessagesRead(unreadIds);
                } else {
                  await api.messageControllerMarkPrivateConversationRead({
                    userId: userId,
                    dtoBatchMessageRequest: {
                      action: "read" as const,
                      message_ids: unreadIds,
                    },
                  });
                }
              } catch (markErr: any) {
                console.warn("markPrivateMessagesRead failed:", {
                  status: markErr?.response?.status,
                  body: markErr?.response?.data,
                  code: markErr?.code,
                });
              }
            }

            hasInitiallyLoadedRef.current = true;
          }
        }
      } catch (e: any) {
        const status = e?.response?.status;
        const body = e?.response?.data;
        console.error("Failed to fetch messages:", {
          status,
          body,
          userId,
          cursor: safeCursor,
        });
      } finally {
        isFetchingRef.current = false;
        if (mountedRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [userId, user?.id, counterpart],
  );

  // Fetch messages when conversation changes
  useEffect(() => {
    if (!userId) return;
    hasInitiallyLoadedRef.current = false;
    void fetchMessages(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  // Socket event listeners - only register once on mount
  useEffect(() => {
    mountedRef.current = true;

    // Handler for incoming private messages
    const handlePrivateMessage = (payload: {
      id?: string;
      sender_id?: string | null;
      receiver_id?: string | null;
      content?: string;
      message_kind?: string;
      payload?: Record<string, unknown> | null;
      created_at?: string;
      is_read?: boolean;
      is_recalled?: boolean;
      recalled_at?: string;
      recall_reason?: string;
      sender?: {
        id?: string;
        username?: string;
        nickname?: string;
        avatar?: string;
      };
      receiver?: {
        id?: string;
        username?: string;
        nickname?: string;
        avatar?: string;
      };
    }) => {
      if (!payload.id) return;

      const senderId = payload.sender_id ?? "";
      const receiverId = payload.receiver_id ?? "";
      const counterpartId = id ?? "";
      const viewerId = user?.id ?? "";

      // Only handle messages for this conversation
      const matched =
        (senderId === counterpartId && receiverId === viewerId) ||
        (senderId === viewerId && receiverId === counterpartId);

      if (!matched) return;

      const newMessage: ChatMessage = {
        id: payload.id,
        sender_id: payload.sender_id ?? "",
        receiver_id: payload.receiver_id ?? "",
        content: payload.content,
        message_kind: payload.message_kind as ChatMessage["message_kind"],
        payload: payload.payload as PrivateMessagePayload | undefined,
        created_at: payload.created_at,
        is_read: payload.is_read,
        is_recalled: payload.is_recalled,
        recalled_at: payload.recalled_at,
        recall_reason: payload.recall_reason,
        sender: payload.sender as ChatMessage["sender"],
        receiver: payload.receiver as ChatMessage["receiver"],
      };

      setMessages((prev) => {
        // Check if message already exists by ID
        const existsById = prev.some(
          (m) => m.id != null && m.id === newMessage.id,
        );
        if (existsById) {
          return prev.map((m) =>
            m.id != null && m.id === newMessage.id
              ? { ...m, ...newMessage }
              : m,
          );
        }

        // 找自己刚发的那条：内容 + 发送者 + 落库前的负数 id
        const pendingCandidates = prev
          .map((m, index) => ({ message: m, index }))
          .filter(
            ({ message }) =>
              message.id != null &&
              message.id.startsWith(LOCAL_ID_PREFIX) &&
              String(message.sender_id ?? "") === String(user?.id ?? "") &&
              matchesPendingMessage(message, newMessage),
          )
          .sort((a, b) => {
            const aTime = new Date(a.message.created_at ?? "").getTime();
            const bTime = new Date(b.message.created_at ?? "").getTime();
            return bTime - aTime;
          });
        const pendingIndex = pendingCandidates[0]?.index ?? -1;

        if (pendingIndex >= 0) {
          // Replace pending message with confirmed server message
          const updated = [...prev];
          updated[pendingIndex] = newMessage;
          return updated;
        }

        // Add new message（只有真新增的才播入场；换掉乐观气泡的 id 不算新增）
        markMessageFresh(newMessage.id);
        return [newMessage, ...prev];
      });

      if (viewerId && counterpartId) {
        void upsertCachedMessages(viewerId, counterpartId, [newMessage]);
      }
    };

    // Handler for message recall via websocket
    const handlePrivateMessageRecalled = (payload: {
      id?: string;
      recalled_at?: string;
      recall_reason?: string;
      is_recalled?: boolean;
    }) => {
      if (!payload.id) return;

      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === payload.id
            ? {
                ...msg,
                is_recalled: true,
                recalled_at: payload.recalled_at ?? msg.recalled_at,
                recall_reason: payload.recall_reason ?? msg.recall_reason,
              }
            : msg,
        ),
      );

      const viewerId = user?.id ?? "";
      if (viewerId && payload.id) {
        void markCachedMessageRecalled(
          viewerId,
          payload.id,
          payload.recalled_at,
          payload.recall_reason,
        );
      }
    };

    const handleConnected = () => {
      if (hasInitiallyLoadedRef.current && !isFetchingRef.current) {
        void fetchMessages(true);
      }
    };

    messageSocketClient.on("privateMessage", handlePrivateMessage);
    messageSocketClient.on(
      "privateMessageRecalled",
      handlePrivateMessageRecalled,
    );
    messageSocketClient.on("connected", handleConnected);

    return () => {
      mountedRef.current = false;
      messageSocketClient.off("privateMessage", handlePrivateMessage);
      messageSocketClient.off(
        "privateMessageRecalled",
        handlePrivateMessageRecalled,
      );
      messageSocketClient.off("connected", handleConnected);
    };
  }, [id, user?.id, fetchMessages, markMessageFresh]);

  // Load emoji groups (cached first, then refresh from API).
  useEffect(() => {
    let cancelled = false;
    void readEmojiCache().then((payload) => {
      if (cancelled || !payload) return;
      setEmojiGroups((current) =>
        current.length > 0 ? current : payload.groups,
      );
    });
    void primeEmojiCache().then(() => {
      if (cancelled) return;
      const refreshed = getCachedEmojiPayload();
      if (refreshed) setEmojiGroups(refreshed.groups);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleEmojiInsert = useCallback((emoji: EmojiItem) => {
    inputRef.current?.insertImage(createEmojiImageItem(emoji));
  }, []);

  const handleContentChange = useCallback((next: RichTextContentItem[]) => {
    setRichContent(next);
    setPlainContent(getRichPlainText(next));
  }, []);

  // 乐观气泡落库：WS 通了走 WS，没通退回 REST（后端两条链路都会把消息推给双方）
  const deliverMessage = useCallback(
    async (pendingId: string, html: string) => {
      try {
        let sent: ChatMessage | undefined;

        if (messageSocketClient.isConnected) {
          // ack 回的就是落库后的私信 DTO，字段与 REST 同构
          sent = (await messageSocketClient.sendPrivateMessage(
            userId,
            html,
          )) as ChatMessage;
        } else {
          const res = await api.messageControllerSendPrivateMessage({
            userId,
            dtoSendPrivateRequest: { content: html, message_kind: "text" },
          });
          sent = res.data?.data as ChatMessage | undefined;
        }

        if (!sent?.id) throw new Error("send private message failed");

        setMessages((prev) =>
          prev.map((msg) => (msg.id === pendingId ? sent! : msg)),
        );
      } catch {
        // 发不出去就撤掉假气泡，否则它会一直挂在列表里等一个永远不来的回包
        setMessages((prev) => prev.filter((msg) => msg.id !== pendingId));
        toast.show(t("chat.sendFailed"));
      }
    },
    [userId, t],
  );

  const handleSend = useCallback(() => {
    if (!userId || sending) return;

    const currentContent = inputRef.current?.getContent() ?? richContent;
    const plain = getRichPlainText(currentContent);
    if (!hasRichContent(currentContent, plain)) return;

    const html = serializeRichContentToHtml(currentContent, {
      emojiGroups,
    }).trim();
    if (!html) return;

    setSending(true);
    inputRef.current?.clearContent();
    setRichContent([]);
    setPlainContent("");
    setShowPanel(false);

    if (DISMISS_KEYBOARD_ON_SEND) {
      Keyboard.dismiss();
    }

    // Create optimistic message
    const nowIso = new Date().toISOString();
    const pendingId = `${LOCAL_ID_PREFIX}${Date.now()}`;
    const optimisticMsg: ChatMessage = {
      id: pendingId,
      sender_id: user?.id ?? "",
      receiver_id: userId ?? "",
      content: html,
      message_kind: "text",
      is_read: true,
      created_at: nowIso,
      sender: {
        id: user?.id ?? "",
        username: user?.username ?? "",
        nickname: user?.nickname ?? "",
        avatar: user?.avatar ?? "",
      } as ChatMessage["sender"],
      receiver: undefined as unknown as ChatMessage["receiver"],
    };

    // Add optimistic message immediately
    markMessageFresh(pendingId);
    setMessages((prev) => [optimisticMsg, ...prev]);

    // 乐观消息先上屏，落库结果回来再整条替换
    void deliverMessage(pendingId, html);

    setSending(false);
  }, [userId, sending, user, richContent, emojiGroups, deliverMessage, markMessageFresh]);

  const keyboardIsVisible = useKeyboardState((s) => s.isVisible);
  useEffect(() => {
    if (!keyboardIsVisible || panelMounted) return;
    const task = requestIdleCallback(() => setPanelMounted(true));
    return () => cancelIdleCallback(task);
  }, [keyboardIsVisible, panelMounted]);

  const { height: keyboardHeight, progress } = useReanimatedKeyboardAnimation();
  const panelHeight = EMOJI_PANEL_HEIGHT + (safeBottom || 12);
  // StickyView 已随键盘上移。只展开键盘腾出的空间，避免输入栏被抬高两次。
  const panelStyle = useAnimatedStyle(() => ({
    height: showPanel
      ? Math.max(0, panelHeight + keyboardHeight.value - safeBottom * progress.value)
      : 0,
  }));

  const focusRichInput = useCallback(() => {
    KeyboardController.preload();
    inputRef.current?.focus();
    requestAnimationFrame(() => {
      KeyboardController.setFocusTo("current");
    });
  }, []);

  // 仅在键盘重新弹起时关闭面板，收起途中点击表情不需要等待 didHide。
  useEffect(() => {
    const subscription = KeyboardEvents.addListener("keyboardWillShow", () => {
      setShowPanel(false);
    });
    return () => subscription.remove();
  }, []);

  const handleEmojiPress = useCallback(() => {
    if (showPanel) {
      setShowPanel(false);
      focusRichInput();
      return;
    }

    setPanelMounted(true);
    setShowPanel(true);
    if (keyboardIsVisible || KeyboardController.isVisible()) {
      void KeyboardController.dismiss({ keepFocus: true });
    }
  }, [showPanel, keyboardIsVisible, focusRichInput]);

  const handleListTouchStart = useCallback(() => {
    setShowPanel(false);
  }, []);

  const handleImagePress = useCallback((urls: string[], index: number) => {
    const items: ChatImageViewerItem[] = urls.map((url) => ({
      previewUrl: url,
      viewerUrl: url,
      originalUrl: url,
    }));
    setViewerImages(items);
    // Delay slightly to ensure ChatImageViewer re-renders with new images
    setTimeout(() => {
      imageViewerOpenRef.current?.(index);
    }, 0);
  }, []);

  const handleRecallMessage = useCallback(
    (messageId: string) => {
      // 等 ack 再改本地状态：撤回有 2 分钟时限，先改后失败会出现「看着撤了其实没撤」
      void messageSocketClient
        .recallPrivateMessage(messageId, t("chat.recallReason"))
        .then(() => {
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === messageId ? { ...msg, is_recalled: true } : msg,
            ),
          );

          const viewerId = user?.id ?? "";
          if (viewerId && !messageId.startsWith(LOCAL_ID_PREFIX)) {
            void markCachedMessageRecalled(viewerId, messageId);
          }
        })
        .catch(() => {
          toast.show(t("chat.recallFailed"));
        });
    },
    [t, user?.id],
  );

  const imageViewerOpenRef = useRef<(index?: number) => void | null>(null);

  // 把 FlatList 的滚动交给 KeyboardChatScrollView 驱动
  const renderScrollComponent = useCallback(
    (props: ScrollViewProps) => (
      <VirtualizedListScrollView
        {...props}
        inverted
        extraContentPadding={extraContentPadding}
      />
    ),
    [extraContentPadding],
  );

  // Grouped messages for display
  const groupedMessages = React.useMemo(
    () => groupMessagesByDay(messages, t),
    [messages, t],
  );

  const renderItem = useCallback(
    ({ item }: { item: GroupedMessageItem }) => {
      if (item.type === "divider") {
        return <DayDivider label={item.label} />;
      }
      const msg = item.data;
      const isOwn = msg.sender_id === user?.id;
      const avatarUrl = getImageUrl(
        isOwn ? user?.avatar : counterpart?.avatar,
        "large",
      );
      const animateEnter =
        msg.id != null && freshMessageIdsRef.current.has(String(msg.id));
      return (
        <MessageBubble
          message={msg}
          isOwn={isOwn}
          avatarUrl={avatarUrl}
          theme={theme}
          colors={colors}
          isDark={isDark}
          animateEnter={animateEnter}
          onImagePress={handleImagePress}
          onRecall={handleRecallMessage}
        />
      );
    },
    [user, counterpart, theme, colors, isDark, handleImagePress, handleRecallMessage],
  );

  // key 必须稳定：用 Math.random() 兜底会让 id 缺失的消息在每次渲染时重挂，而列表是倒序追加的，用下标兜底的稳定性远好于随机值。
  const keyExtractor = useCallback(
    (item: GroupedMessageItem, index: number) =>
      item.type === "divider"
        ? item.key
        : item.data.id != null
          ? String(item.data.id)
          : `local-${index}`,
    [],
  );

  const handleLoadMore = useCallback(() => {
    if (!hasInitiallyLoadedRef.current) return;
    if (isFetchingRef.current || !hasMore || !nextCursor) return;
    void fetchMessages(false, nextCursor);
  }, [hasMore, nextCursor, fetchMessages]);

  const handleEndReached = useCallback(() => {
    handleLoadMore();
  }, [handleLoadMore]);

  return (
    <>
      <ChatImageViewer images={viewerImages}>
        {({ open }) => {
          // Store open function in ref for external access
          imageViewerOpenRef.current = open;
          return (
            <SafeAreaView
              style={[styles.container, { backgroundColor: theme.background }]}
              edges={["left", "right", "bottom"]}
            >
              <KeyboardGestureArea
                interpolator="ios"
                style={styles.container}
                textInputNativeID="chat-input"
              >
                {/* Chat area */}
                <View style={styles.chatArea}>
                  <FlatList
                    ref={flatListRef}
                    data={groupedMessages}
                    keyExtractor={keyExtractor}
                    renderItem={renderItem}
                    renderScrollComponent={renderScrollComponent}
                    inverted={true}
                    contentContainerStyle={styles.listContent}
                    onEndReached={handleEndReached}
                    onEndReachedThreshold={0.3}
                    keyboardDismissMode="on-drag"
                    onScrollBeginDrag={handleListTouchStart}
                    ListFooterComponent={
                      loadingMore ? (
                        <View style={styles.loadMoreContainer}>
                          <ThemedText size={12} color={theme.mutedForeground}>
                            {t("chat.loading")}
                          </ThemedText>
                        </View>
                      ) : null
                    }
                    ListEmptyComponent={
                      loading ? (
                        <View style={styles.emptyContainer}>
                          <ThemedText size={14} color={theme.mutedForeground}>
                            {t("chat.loading")}
                          </ThemedText>
                        </View>
                      ) : (
                        <View style={styles.emptyContainer}>
                          <ThemedText size={14} color={theme.mutedForeground}>
                            {t("chat.empty")}
                          </ThemedText>
                        </View>
                      )
                    }
                  />
                </View>

                {/* 这个值必须和 KeyboardChatScrollView 的 offset 互为相反数。 */}
                <KeyboardStickyView
                  offset={{ opened: -safeBottom, closed: 0 }}
                >
                  <View
                    style={[
                      styles.inputBar,
                      {
                        backgroundColor: theme.card,
                        borderTopColor: theme.border,
                      },
                    ]}
                  >
                    <View style={styles.inputRow} onLayout={onInputLayout}>
                      <Pressable
                        onPress={handleEmojiPress}
                        hitSlop={8}
                        style={styles.inputIconBtn}
                      >
                        {showPanel ? (
                          <HugeIcon icon={KeyboardIcon} size={24} color={colors.primary} />
                        ) : (
                          <HugeIcon icon={SmileIcon} size={24} color={theme.secondary} />
                        )}
                      </Pressable>
                      <View
                        nativeID="chat-input"
                        style={[
                          styles.textInputWrapper,
                          { backgroundColor: theme.secondaryBackground },
                        ]}
                      >
                        <RichTextInput
                          ref={inputRef}
                          placeholder={t("chat.placeholder")}
                          placeholderTextColor={theme.mutedForeground}
                          placeholderStyle={{
                            fontSize: 15,
                            lineHeight: 22,
                            color: theme.mutedForeground,
                          }}
                          multiline
                          maxLength={2000}
                          inheritInsertedStyle={false}
                          cursorColor={colors.primary}
                          onContentChange={handleContentChange}
                          defaultTextStyle={{
                            fontSize: 15,
                            lineHeight: 22,
                            color: theme.text,
                          }}
                          defaultImageStyle={styles.richInputImage}
                          style={styles.textInput}
                        />
                      </View>
                      <Pressable
                        onPress={handleSend}
                        disabled={!plainContent.trim() || sending}
                        hitSlop={8}
                        style={[
                          styles.sendBtn,
                          plainContent.trim()
                            ? { backgroundColor: theme.primary }
                            : { backgroundColor: theme.muted },
                        ]}
                      >
                        <HugeIcon icon={SentIcon} size={20} color={ plainContent.trim() ? "#ffffff" : theme.mutedForeground } />
                      </Pressable>
                    </View>

                    {/* Feature panel — rendered inline below the input row(not absolutely positioned) */}
                    {panelMounted && (
                      <Animated.View
                        pointerEvents={showPanel ? "auto" : "none"}
                        accessibilityElementsHidden={!showPanel}
                        importantForAccessibility={showPanel ? "auto" : "no-hide-descendants"}
                        style={[styles.featurePanel, panelStyle]}
                      >
                        <View style={styles.emojiPanelHost}>
                          <EmojiPanel
                            groups={emojiGroups}
                            selectedGroupIndex={selectedEmojiGroupIndex}
                            selectedItems={selectedEmojiItems}
                            primaryColor={colors.primary}
                            secondaryColor={theme.secondary}
                            borderColor={theme.border}
                            cardColor={theme.card}
                            secondaryBackgroundColor={theme.secondaryBackground}
                            onSelectGroup={setSelectedEmojiGroupIndex}
                            onSelectEmoji={handleEmojiInsert}
                          />
                        </View>
                      </Animated.View>
                    )}
                  </View>
                </KeyboardStickyView>
              </KeyboardGestureArea>
            </SafeAreaView>
          );
        }}
      </ChatImageViewer>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  chatArea: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 12,
    paddingVertical: 12,
    paddingBottom: BASE_BOTTOM_HEIGHT + 12,
    flexGrow: 1,
  },
  loadMoreContainer: {
    paddingVertical: 16,
    alignItems: "center",
  },
  emptyContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 100,
  },
  // Day divider styles
  dayDividerContainer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 16,
    paddingHorizontal: 20,
  },
  dayDividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
  dayDividerBadge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    marginHorizontal: 12,
  },
  messageRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    marginVertical: 4,
  },
  messageRowOwn: {
    justifyContent: "flex-end",
  },
  messageRowOther: {
    justifyContent: "flex-start",
  },
  messageRowRecalled: {
    justifyContent: "center",
  },
  messageRowPressed: {
    opacity: 0.7,
  },
  avatarContainer: {
    flexShrink: 0,
  },
  avatarContainerLeft: {
    marginRight: 8,
  },
  avatarContainerRight: {
    marginLeft: 8,
  },
  bubbleContentWrapper: {
    alignItems: "flex-end",
  },
  bubbleColumn: {
    flexDirection: "column",
    maxWidth: "75%",
    gap: 4,
  },
  bubbleColumnOwn: {
    alignItems: "flex-end",
  },
  bubbleColumnOther: {
    alignItems: "flex-start",
  },
  /** 「尾角弹出」的缩放原点：贴头像那一侧的底角（同气泡尾巴） */
  bubbleOriginOwn: {
    transformOrigin: "100% 100%",
  },
  bubbleOriginOther: {
    transformOrigin: "0% 100%",
  },
  /** iOS 系统菜单宿主：保持气泡列原本的纵向排布，宽度不超过列宽 */
  bubbleMenuHost: {
    maxWidth: "100%",
    flexDirection: "column",
    gap: 4,
  },
  bubble: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    maxWidth: "100%",
  },
  /** 朝向头像的一角收成 4 —— 设计稿里气泡的「尾巴」，见 bubbleTail 注释 */
  bubbleTailOwn: {
    borderBottomRightRadius: 4,
  },
  bubbleTailOther: {
    borderBottomLeftRadius: 4,
  },
  bubbleText: {
    flexShrink: 1,
  },
  bubbleEmojiImage: {
    width: BUBBLE_EMOJI_SIZE,
    height: BUBBLE_EMOJI_SIZE,
  },
  bubbleEmojiRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    rowGap: 4,
    columnGap: 2,
  },
  richInputImage: {
    width: 32,
    height: 32,
  },
  timeContainer: {
    marginHorizontal: 6,
    marginBottom: 2,
  },
  inputBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  featurePanel: {
    overflow: "hidden",
  },
  emojiPanelHost: {
    height: EMOJI_PANEL_HEIGHT,
    flexShrink: 0,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingHorizontal: 8,
    paddingVertical: 8,
    gap: 6,
  },
  inputIconBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  textInputWrapper: {
    flex: 1,
    minHeight: INPUT_MIN_HEIGHT,
    maxHeight: 120,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    justifyContent: "center",
  },
  textInput: {
    width: "100%",
    minHeight: INPUT_MIN_HEIGHT - 16,
    maxHeight: 104,
  },
  sendBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  // Image grid styles
  imageGrid: {
    marginBottom: 4,
  },
  imageGridSingle: {},
  imageGridMultiple: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 4,
  },
  imageItem: {
    overflow: "hidden",
    borderRadius: 12,
  },
  imageItemSingle: {
    // container for single image - dimensions set dynamically via aspect ratio
  },
  imageItemMultiple: {
    width: 110,
    height: 110,
  },
  messageImageSingle: {
    width: 240,
    height: 320,
    borderRadius: 12,
  },
  messageImageMultiple: {
    width: 110,
    height: 110,
    borderRadius: 12,
  },
});
