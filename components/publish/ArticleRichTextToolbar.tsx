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
import HugeIcon, { type HugeIconData } from "@/components/ui/HugeIcon";
import ThemedText from "@/components/ui/ThemedText";
import {
  BODY_EMOJI_SIZE,
  EDITOR_BASE_FONT_SIZE,
  EDITOR_FONT_SIZES,
  EDITOR_HIGHLIGHT_COLORS,
  EDITOR_TEXT_COLORS,
  stepFontSize,
} from "@/constants/editorTextStyles";
import { useTheme } from "@/hooks/useTheme";
import { toast } from "@/hooks/useToast";
import { isHandledApiError } from "@/lib/apiMessage";
import {
  ARTICLE_IMAGE_EDGE_GAP,
  getEditorContentWidth,
  isImageAloneInParagraph,
} from "@/lib/editorHtml";
import { decodeCardUri, inlineArticleUri, INLINE_ARTICLE_HEIGHT, type InlineArticleMeta } from "@/lib/inlineArticle";
import { getCoverUrl, getImageUrl } from "@/lib/image";
import { prepareContentImage, uploadSingleImage } from "@/lib/uploadImage";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ChevronDownIcon from "@hugeicons/core-free-icons/ChevronDownIcon";
import CodeIcon from "@hugeicons/core-free-icons/CodeIcon";
import File02Icon from "@hugeicons/core-free-icons/File02Icon";
import SeparatorHorizontalIcon from "@hugeicons/core-free-icons/SeparatorHorizontalIcon";
import HighlighterIcon from "@hugeicons/core-free-icons/HighlighterIcon";
import ImageAdd01Icon from "@hugeicons/core-free-icons/ImageAdd01Icon";
import KeyboardIcon from "@hugeicons/core-free-icons/KeyboardIcon";
import ListChecksIcon from "@hugeicons/core-free-icons/ListChecksIcon";
import LeftToRightListBulletIcon from "@hugeicons/core-free-icons/LeftToRightListBulletIcon";
import LeftToRightListNumberIcon from "@hugeicons/core-free-icons/LeftToRightListNumberIcon";
import Link01Icon from "@hugeicons/core-free-icons/Link01Icon";
import PlusSignIcon from "@hugeicons/core-free-icons/PlusSignIcon";
import QuoteDownIcon from "@hugeicons/core-free-icons/QuoteDownIcon";
import Redo02Icon from "@hugeicons/core-free-icons/Redo02Icon";
import RemoveFormattingIcon from "@hugeicons/core-free-icons/RemoveFormattingIcon";
import SmileIcon from "@hugeicons/core-free-icons/SmileIcon";
import TextAlignCenterIcon from "@hugeicons/core-free-icons/TextAlignCenterIcon";
import TextAlignLeftIcon from "@hugeicons/core-free-icons/TextAlignLeftIcon";
import TextAlignRightIcon from "@hugeicons/core-free-icons/TextAlignRightIcon";
import TextBoldIcon from "@hugeicons/core-free-icons/TextBoldIcon";
import TextItalicIcon from "@hugeicons/core-free-icons/TextItalicIcon";
import TextStrikethroughIcon from "@hugeicons/core-free-icons/TextStrikethroughIcon";
import TextUnderlineIcon from "@hugeicons/core-free-icons/TextUnderlineIcon";
import Undo02Icon from "@hugeicons/core-free-icons/Undo02Icon";
import Video01Icon from "@hugeicons/core-free-icons/Video01Icon";
import * as ImagePicker from "expo-image-picker";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  BackHandler,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type TextStyle,
} from "react-native";
import {
  KeyboardController,
  useKeyboardState,
} from "react-native-keyboard-controller";
import type {
  EnrichedTextInputInstance,
  OnChangeStateEvent,
  OnLinkDetected,
} from "react-native-enriched-html";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Line } from "react-native-svg";

import InputSheet, { type InputSheetRef } from "./InputSheet";
import InlinePostSheet, { type InlinePost, type InlinePostSheetRef } from "./InlinePostSheet";
import type { RichTextSelection } from "./useArticleRichText";

/** default：第一层工具栏；format：点「Aa」后展开的第二层格式栏 */
type ToolbarMode = "default" | "format";
type HeadingLevel = 1 | 2 | 3 | 4;
type PanelKey =
  | "more"
  | "align"
  | "list"
  | "color"
  | "highlight"
  | "size";

interface ArticleRichTextToolbarProps {
  editorRef: RefObject<EnrichedTextInputInstance | null>;
  selectionRef: RefObject<RichTextSelection>;
  activeState: OnChangeStateEvent | null;
  /** 光标当前所在的链接，用来精确摘链 */
  activeLink: OnLinkDetected | null;
  activeCard: (OnLinkDetected & { anchorX?: number; anchorY?: number }) | null;
  onDismissCard: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** 工具栏命令只改 HTML 不改纯文本，需要主动通知撤销栈记录一次 */
  onContentChanged?: () => void;
  /** 正文内嵌图片上传中，发布按钮需要一起置灰 */
  onUploadingChange?: (uploading: boolean) => void;
  // 这些面板需要先收起键盘，父级要据此保持工具栏挂载，否则面板会随键盘一起被卸载。
  onOverlayChange?: (open: boolean) => void;
  // 内联帖子选择器确认后，把帖子元数据写进这个 map（key = 帖子 id）。
  inlinePostsRef?: RefObject<Record<string, InlineArticleMeta>>;
}

/** 表情按正文字号的 1.25 倍插入，和阅读端同一个来源 */
const EMOJI_INSERT_SIZE = BODY_EMOJI_SIZE;
/** 键盘高度低于该值视为「没弹出」 */
const MIN_KEYBOARD_HEIGHT = 180;

/** 原生编辑器没有 <hr>，分割线用一段横线字符表示 */
const DIVIDER_TEXT = "──────────────";
/** 分割线借链接插入时的临时地址；提交前由 toArticleHtml 兜底剥掉 */
const DIVIDER_LINK = "#";

/** 只提供 h1–h4：移动端字号阶梯够用，h5/h6 与正文差不开 */
const HEADING_OPTIONS: HeadingLevel[] = [1, 2, 3, 4];

/** 按级别调用对应的 toggle 命令（编辑器 API 没有带参数的版本） */
function toggleHeadingLevel(
  editor: EnrichedTextInputInstance,
  level: HeadingLevel,
) {
  if (level === 1) editor.toggleH1();
  else if (level === 2) editor.toggleH2();
  else if (level === 3) editor.toggleH3();
  else editor.toggleH4();
}

function ToolbarIconButton({
  icon,
  label,
  active,
  disabled,
  onPress,
  badge,
}: {
  icon: HugeIconData;
  label: string;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
  /** 右下角小箭头：提示点击后还有子菜单 */
  badge?: boolean;
}) {
  const { theme, colors } = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active, disabled: !!disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      style={[
        styles.iconButton,
        active && { backgroundColor: colors.primary + "1A" },
        disabled && styles.disabled,
      ]}
    >
      <HugeIcon
        icon={icon}
        size={22}
        color={active ? colors.primary : theme.secondary}
      />
      {badge ? (
        <View style={styles.iconBadge} pointerEvents="none">
          <HugeIcon
            icon={ChevronDownIcon}
            size={10}
            color={theme.mutedForeground}
          />
        </View>
      ) : null}
    </Pressable>
  );
}

function ToolbarTextButton({
  label,
  accessibilityLabel,
  active,
  onPress,
  textStyle,
  badge,
}: {
  label: string;
  accessibilityLabel: string;
  active?: boolean;
  onPress: () => void;
  textStyle?: TextStyle;
  badge?: boolean;
}) {
  const { theme, colors } = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: !!active }}
      hitSlop={4}
      onPress={onPress}
      style={[
        styles.iconButton,
        active && { backgroundColor: colors.primary + "1A" },
      ]}
    >
      <ThemedText
        size={16}
        fontWeight="700"
        color={active ? colors.primary : theme.secondary}
        style={textStyle}
      >
        {label}
      </ThemedText>
      {badge ? (
        <View style={styles.iconBadge} pointerEvents="none">
          <HugeIcon
            icon={ChevronDownIcon}
            size={10}
            color={theme.mutedForeground}
          />
        </View>
      ) : null}
    </Pressable>
  );
}

function PanelChip({
  label,
  icon,
  active,
  disabled,
  onPress,
}: {
  label: string;
  icon?: HugeIconData;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { theme, colors } = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active, disabled: !!disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      style={[
        styles.panelChip,
        // 面板统一用卡片底色，胶囊改回浅灰才分得出来
        { backgroundColor: theme.muted },
        active && { backgroundColor: colors.primary + "1A" },
        disabled && styles.disabled,
      ]}
    >
      {icon ? (
        <HugeIcon
          icon={icon}
          size={16}
          color={active ? colors.primary : theme.secondary}
        />
      ) : null}
      <ThemedText
        size={13}
        fontWeight={active ? "600" : "400"}
        color={active ? colors.primary : theme.secondary}
      >
        {label}
      </ThemedText>
    </Pressable>
  );
}

function RowSeparator() {
  const { theme } = useTheme();
  return (
    <View style={[styles.rowSeparator, { backgroundColor: theme.border }]} />
  );
}

/** 对角线画在 26×26 的坐标系里，方框实际边长由行宽均分决定（viewBox 会等比缩放） */
const SWATCH_SIZE = 26;

// 文字色用它表示「回到默认色」，背景色用它表示「不要底色」，和色板里任何真实颜色都不会混淆，也就不需要「默认」这类文字按钮了。
function ClearSwatchButton({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  const { theme } = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[
        styles.swatch,
        { backgroundColor: theme.card, borderColor: theme.border },
      ]}
    >
      {/* 绝对定位铺满内框，线因此正好落在两个内角上 */}
      <Svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${SWATCH_SIZE} ${SWATCH_SIZE}`}
        style={StyleSheet.absoluteFill}
      >
        <Line
          x1={0}
          y1={0}
          x2={SWATCH_SIZE}
          y2={SWATCH_SIZE}
          stroke={theme.danger}
          strokeWidth={1.25}
        />
      </Svg>
    </Pressable>
  );
}

/** 色板里的一格：选中时描主色边，方便看出当前用的是哪个色 */
function SwatchButton({
  color,
  label,
  active,
  onPress,
}: {
  color: string;
  label: string;
  active?: boolean;
  onPress: () => void;
}) {
  const { theme, colors } = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active }}
      onPress={onPress}
      style={[
        styles.swatch,
        {
          backgroundColor: color,
          borderColor: active ? colors.primary : theme.border,
          borderWidth: active ? 2 : 1,
        },
      ]}
    />
  );
}

/** 一行 10 格，比 web 端色板更密，手机上少滚一两屏 */
const SWATCHES_PER_ROW = 10;

/** 「清除」格在色板里的占位值，不会和任何颜色值冲突 */
const CLEAR_SWATCH = "clear";

// 读屏不能念 `rgb(230, 230, 230)`，用「色系 + 第几档」描述
const SWATCH_HUE_KEYS = [
  "gray",
  "green",
  "cyan",
  "blue",
  "purple",
  "pink",
  "red",
  "orange",
  "yellow",
] as const;

// 行数必须是整 10，否则最后一行的格子会被 flex 拉得比别的行宽，所以不足 10 个的位置留空占位（当前 71 色 + 1 清除 = 72，末行补 8 个占位）。
function buildSwatchRows(swatches: string[]) {
  const cells = [CLEAR_SWATCH, ...swatches];
  const rows: string[][] = [];
  for (let i = 0; i < cells.length; i += SWATCHES_PER_ROW) {
    const row = cells.slice(i, i + SWATCHES_PER_ROW);
    while (row.length < SWATCHES_PER_ROW) row.push("");
    rows.push(row);
  }
  return rows;
}

const TEXT_COLOR_ROWS = buildSwatchRows(EDITOR_TEXT_COLORS);
const HIGHLIGHT_COLOR_ROWS = buildSwatchRows(EDITOR_HIGHLIGHT_COLORS);

function SwatchGrid({
  rows,
  clearLabel,
  onSelect,
}: {
  rows: string[][];
  clearLabel: string;
  onSelect: (color: string) => void;
}) {
  const { t } = useTranslation();

  return (
    <View style={styles.swatchGrid}>
      {rows.map((row, rowIndex) => (
        <View key={rowIndex} style={styles.swatchRow}>
          {row.map((cell, colIndex) => {
            if (cell === CLEAR_SWATCH) {
              return (
                <ClearSwatchButton
                  key={CLEAR_SWATCH}
                  label={clearLabel}
                  onPress={() => onSelect("")}
                />
              );
            }
            // 末行可能补了空占位，占一位但不画东西，保证每行格子等宽
            if (!cell) {
              return (
                <View key={`filler-${colIndex}`} style={styles.swatchFiller} />
              );
            }

            // 首格是「清除」，所以颜色在扁平列表里的位置要减 1
            const colorIndex =
              rowIndex * SWATCHES_PER_ROW + colIndex - 1;
            const hue = SWATCH_HUE_KEYS[
              Math.floor(colorIndex / SWATCHES_PER_ROW)
            ];
            const hueName = hue
              ? t(`publish.editor.colorHues.${hue}`)
              : t("publish.editor.textColor");

            return (
              <SwatchButton
                key={cell}
                color={cell}
                label={`${hueName} ${(colorIndex % SWATCHES_PER_ROW) + 1}`}
                onPress={() => onSelect(cell)}
              />
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** 色板有 9 行，限高后滚动，避免面板把正文挤没 */
function SwatchPanel({
  rows,
  clearLabel,
  onSelect,
}: {
  rows: string[][];
  clearLabel: string;
  onSelect: (color: string) => void;
}) {
  return (
    <ScrollView
      style={styles.swatchScroller}
      contentContainerStyle={styles.swatchScrollerContent}
      showsVerticalScrollIndicator={false}
      // 默认值 never 会让第一次点击只用来收键盘、色块收不到 onPress，面板还会因为键盘收起而连带消失
      keyboardShouldPersistTaps="handled"
      nestedScrollEnabled
    >
      <SwatchGrid rows={rows} clearLabel={clearLabel} onSelect={onSelect} />
    </ScrollView>
  );
}

/** 悬浮在工具栏上方的撤销 / 重做胶囊 */
function HistoryPill({
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  labelUndo,
  labelRedo,
}: {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  labelUndo: string;
  labelRedo: string;
}) {
  const { theme } = useTheme();

  return (
    <View style={styles.historyWrap} pointerEvents="box-none">
      <View style={[styles.historyPill, { backgroundColor: theme.foreground }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={labelUndo}
          accessibilityState={{ disabled: !canUndo }}
          disabled={!canUndo}
          hitSlop={6}
          onPress={onUndo}
          style={styles.historyButton}
        >
          <HugeIcon
            icon={Undo02Icon}
            size={17}
            color={canUndo ? theme.background : theme.background + "66"}
          />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={labelRedo}
          accessibilityState={{ disabled: !canRedo }}
          disabled={!canRedo}
          hitSlop={6}
          onPress={onRedo}
          style={styles.historyButton}
        >
          <HugeIcon
            icon={Redo02Icon}
            size={17}
            color={canRedo ? theme.background : theme.background + "66"}
          />
        </Pressable>
      </View>
    </View>
  );
}

export default function ArticleRichTextToolbar({
  editorRef,
  selectionRef,
  activeState,
  activeLink,
  activeCard,
  onDismissCard,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onContentChanged,
  onUploadingChange,
  onOverlayChange,
  inlinePostsRef,
}: ArticleRichTextToolbarProps) {
  const { theme, colors, isDark } = useTheme();
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const [mode, setMode] = useState<ToolbarMode>("default");
  const [panel, setPanel] = useState<PanelKey | null>(null);
  /** T 被选中后，第二行的 A⁺ / A⁻ 让位给 H1–H4 */
  const [headingMode, setHeadingMode] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const editingCardRef = useRef<OnLinkDetected | null>(null);
  const tappedCard = activeCard;
  const [emojiGroups, setEmojiGroups] = useState<EmojiGroup[]>(
    () => getCachedEmojiPayload()?.groups ?? [],
  );
  const [emojiGroupIndex, setEmojiGroupIndex] = useState(0);
  const [uploadingImage, setUploadingImage] = useState(false);
  const linkSheetRef = useRef<InputSheetRef>(null);
  const videoSheetRef = useRef<InputSheetRef>(null);
  const inlinePostSheetRef = useRef<InlinePostSheetRef>(null);
  // 弹窗会抢走输入焦点，打开前先把选区存下来
  const savedSelectionRef = useRef<RichTextSelection>({
    start: 0,
    end: 0,
    text: "",
  });

  // 键盘高度：展开表情 / 面板时用它撑开占位，和评论输入框「面板顶替键盘」一致
  const keyboardState = useKeyboardState((state) => ({
    height: state.height,
    isVisible: state.isVisible,
  }));
  const rawKeyboardHeight =
    keyboardState.height > 0
      ? Math.max(0, keyboardState.height - insets.bottom)
      : 0;
  const keyboardVisible =
    keyboardState.isVisible && rawKeyboardHeight >= MIN_KEYBOARD_HEIGHT;
  const [panelReserve, setPanelReserve] = useState(0);
  // 工具栏自身占的高度，面板要减掉它，两者加起来才正好顶替键盘
  const [rowsHeight, setRowsHeight] = useState(0);

  // 记住最近一次实测的键盘高度，面板高度与它对齐，切换时不跳动
  if (keyboardVisible && Math.abs(keyboardState.height - panelReserve) >= 1) {
    setPanelReserve(keyboardState.height);
  }

  const panelBase =
    panelReserve > 0 ? panelReserve : Math.round(height * 0.38);
  const panelHeight = Math.max(
    0,
    Math.min(panelBase, Math.round(height * 0.5)) - rowsHeight,
  );
  // 色板按键盘高度铺开，但至少留出 4 行的位置，别因为键盘高度算小了直接缩没
  const paletteHeight = Math.max(panelHeight, 180);

  const handleRowsLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const next = event.nativeEvent.layout.height;
      setRowsHeight((prev) => (Math.abs(prev - next) >= 1 ? next : prev));
    },
    [],
  );

  // 只要工具栏上有浮层（表情 / sheet / 任意功能面板），就告诉父级「别卸载我」。
  useEffect(() => {
    onOverlayChange?.(emojiOpen || sheetOpen || panel !== null || tappedCard !== null);
  }, [emojiOpen, onOverlayChange, panel, sheetOpen, tappedCard]);

  // 表情面板或工具栏子面板（色板/更多等）展开且未打开底部 sheet 时，接管 Android 返回键：先收起面板，避免直接退出发布页丢失草稿。
  useEffect(() => {
    if (sheetOpen || (!emojiOpen && panel === null)) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (emojiOpen) {
        setEmojiOpen(false);
      } else if (panel !== null) {
        setPanel(null);
      }
      return true;
    });
    return () => sub.remove();
  }, [emojiOpen, panel, sheetOpen]);

  // 色板和键盘互斥：面板开着时用户点回正文，键盘会重新弹出，这时把色板让出来，否则面板和键盘叠在一起、正文被挤成一条缝。
  const paletteOpen = panel === "color" || panel === "highlight";
  const keyboardWasVisibleRef = useRef(keyboardVisible);
  useEffect(() => {
    const wasVisible = keyboardWasVisibleRef.current;
    keyboardWasVisibleRef.current = keyboardVisible;
    if (wasVisible || !keyboardVisible || !paletteOpen) return;
    setPanel(null);
  }, [keyboardVisible, paletteOpen]);

  useEffect(() => {
    if (!emojiOpen) return;

    let active = true;
    void readEmojiCache().then((payload) => {
      if (active && payload) setEmojiGroups(payload.groups);
    });
    void primeEmojiCache().then(() => {
      if (!active) return;
      const payload = getCachedEmojiPayload();
      if (payload) setEmojiGroups(payload.groups);
    });

    return () => {
      active = false;
    };
  }, [emojiOpen]);

  const emojiItems = useMemo(
    () =>
      emojiGroupIndex === 0
        ? emojiGroups.flatMap((group) => group.items)
        : (emojiGroups[emojiGroupIndex - 1]?.items ?? []),
    [emojiGroupIndex, emojiGroups],
  );

  const closePanels = useCallback(() => {
    setPanel(null);
    setEmojiOpen(false);
  }, []);

  const handleDismissKeyboard = useCallback(() => {
    closePanels();
    editorRef.current?.blur();
    Keyboard.dismiss();
  }, [closePanels, editorRef]);

  // 所有格式命令统一走这里：执行命令后通知撤销栈记录一次。
  const runCommand = useCallback(
    (command: (editor: EnrichedTextInputInstance) => void) => {
      const editor = editorRef.current;
      if (!editor) return;
      command(editor);
      onContentChanged?.();
    },
    [editorRef, onContentChanged],
  );

  // 表情面板 / 选图 / sheet 会短暂抢走焦点，插入前把光标还原到原位置
  const focusWithSelection = useCallback(
    (editor: EnrichedTextInputInstance, selection: RichTextSelection) => {
      const start = Math.max(0, selection.start);
      const end = Math.max(start, selection.end);
      editor.focus();
      editor.setSelection(start, end);
    },
    [],
  );

  const rememberSelection = useCallback(() => {
    savedSelectionRef.current = selectionRef.current;
  }, [selectionRef]);

  // 收起键盘后光 focus() 唤不回来，要走 setFocusTo(current) 再 focus
  const resumeKeyboard = useCallback(() => {
    KeyboardController.setFocusTo("current");
    const editor = editorRef.current;
    if (!editor) return;
    const caret = Math.max(0, selectionRef.current.end);
    editor.focus();
    editor.setSelection(caret, caret);
  }, [editorRef, selectionRef]);

  const handleSelectEmoji = useCallback(
    (emoji: EmojiItem) => {
      const editor = editorRef.current;
      if (!editor) return;

      focusWithSelection(editor, selectionRef.current);
      editor.setImage(emoji.url, EMOJI_INSERT_SIZE, EMOJI_INSERT_SIZE);
      onContentChanged?.();
    },
    [editorRef, focusWithSelection, onContentChanged, selectionRef],
  );

  // 打开表情面板：和评论输入框一样「面板顶替键盘」。
  const openEmojiPanel = useCallback(() => {
    rememberSelection();
    setPanel(null);
    setEmojiOpen(true);
    void KeyboardController.dismiss({ keepFocus: true });
  }, [rememberSelection]);

  /** 关闭面板：把焦点交还正文，键盘随之弹回 */
  const closeEmojiPanel = useCallback(() => {
    setEmojiOpen(false);
    resumeKeyboard();
  }, [resumeKeyboard]);

  const handleToggleEmoji = useCallback(() => {
    if (emojiOpen) closeEmojiPanel();
    else openEmojiPanel();
  }, [closeEmojiPanel, emojiOpen, openEmojiPanel]);

  const handlePickImage = useCallback(async () => {
    closePanels();
    // 打开系统相册后原生编辑器会失焦，先记下当前光标/选区
    const selection = selectionRef.current;
    try {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        toast.show(t("publish.editor.photoPermission"));
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: false,
        // quality 必须给 1：Android 原生解析器在 quality < 1 时会把图解码成位图重压，GIF 只取首帧、动画直接丢
        quality: 1,
      });
      if (result.canceled || !result.assets[0]) return;

      const asset = result.assets[0];
      setUploadingImage(true);
      onUploadingChange?.(true);
      // 相机原图动辄几 MB，先按长边 1600 压一道再传
      const preparedUri = await prepareContentImage(
        asset.uri,
        asset.width,
        asset.height,
        asset.mimeType,
      );
      const url = await uploadSingleImage(preparedUri);

      // 编辑区宽度要再减去右边一截空白：图片铺满整行后这一行点不到，光标进不去就插不了字、改不了行
      const maxWidth = Math.max(
        getEditorContentWidth(width) - ARTICLE_IMAGE_EDGE_GAP,
        120,
      );
      const ratio = asset.width > 0 ? asset.height / asset.width : 0.72;
      const editor = editorRef.current;
      if (editor) {
        focusWithSelection(editor, selection);
        editor.setImage(
          url,
          Math.round(maxWidth),
          Math.round(maxWidth * ratio),
        );
        // 只调整独立插图所在段，避免后续输入继承居中；不改编辑器默认对齐。
        const inserted = await editor.getHTML().catch(() => "");
        if (isImageAloneInParagraph(inserted, url)) {
          editor.setTextAlignment("left");
        }
        onContentChanged?.();
        setTimeout(() => editorRef.current?.focus(), 120);
      }
    } catch (error) {
      console.error("Failed to insert article image:", error);
      if (!isHandledApiError(error)) toast.show(t("publish.editor.imageUploadFailed"));
    } finally {
      setUploadingImage(false);
      onUploadingChange?.(false);
    }
  }, [
    closePanels,
    editorRef,
    focusWithSelection,
    onContentChanged,
    onUploadingChange,
    selectionRef,
    t,
    width,
  ]);

  const activeHeading = useMemo<HeadingLevel | null>(() => {
    if (activeState?.h1.isActive) return 1;
    if (activeState?.h2.isActive) return 2;
    if (activeState?.h3.isActive) return 3;
    if (activeState?.h4.isActive) return 4;
    return null;
  }, [activeState]);

  const applyHeading = useCallback(
    (level: HeadingLevel | null) => {
      setPanel(null);
      runCommand((editor) => {
        const current = activeHeading;
        // 点击当前级别 → 退回正文
        if (current === level) {
          if (current !== null) toggleHeadingLevel(editor, current);
          return;
        }
        // 先退掉已有标题，再套目标级别（target 为 null 即只退不退进）
        if (current !== null) toggleHeadingLevel(editor, current);
        if (level !== null) toggleHeadingLevel(editor, level);
      });
    },
    [activeHeading, runCommand],
  );

  const alignment = activeState?.alignment ?? "left";

  const applyAlignment = useCallback(
    (next: "left" | "center" | "right") => {
      setPanel(null);
      runCommand((editor) => editor.setTextAlignment(next));
    },
    [runCommand],
  );

  // 颜色 / 背景 / 字号都作用在当前选区上，命令由原生编辑器落到 span 上。
  const applyTextColor = useCallback(
    (color: string) => {
      runCommand((editor) => editor.setTextColor(color));
    },
    [runCommand],
  );

  const applyHighlight = useCallback(
    (color: string) => {
      runCommand((editor) => editor.setTextBackgroundColor(color));
    },
    [runCommand],
  );

  // 原生不会回传当前字号，只能记住最近一次设置的值给 A⁺ / A⁻ 当起点
  const [fontSize, setFontSize] = useState<number>(EDITOR_BASE_FONT_SIZE);
  const applyFontSize = useCallback(
    (size: number) => {
      setFontSize(size > 0 ? size : EDITOR_BASE_FONT_SIZE);
      runCommand((editor) => editor.setTextFontSize(String(size)));
    },
    [runCommand],
  );

  const stepFontSizeBy = useCallback(
    (step: 1 | -1) => {
      applyFontSize(stepFontSize(fontSize, step));
    },
    [applyFontSize, fontSize],
  );

  const handleLinkPress = useCallback(() => {
    rememberSelection();
    setPanel(null);
    setEmojiOpen(false);
    setSheetOpen(true);
    linkSheetRef.current?.present();
  }, [rememberSelection]);

  const handleVideoPress = useCallback(() => {
    rememberSelection();
    setPanel(null);
    setEmojiOpen(false);
    setSheetOpen(true);
    videoSheetRef.current?.present();
  }, [rememberSelection]);

  const handleArticlePress = useCallback(() => {
    rememberSelection();
    setPanel(null);
    setEmojiOpen(false);
    setSheetOpen(true);
    void KeyboardController.dismiss();
    inlinePostSheetRef.current?.present();
  }, [rememberSelection]);

  // 分割线：原生编辑器没有 <hr>，借 setLink 在光标处落一段横线文本，再立刻把链接样式摘掉。
  const insertDivider = useCallback(() => {
    // 面板不会抢焦点，这里必须读实时选区。
    const { start } = selectionRef.current;
    const pos = Math.max(0, start);
    setPanel(null);
    runCommand((editor) => {
      focusWithSelection(editor, { start: pos, end: pos, text: "" });
      editor.setLink(pos, pos, DIVIDER_TEXT, DIVIDER_LINK);
    });
    setTimeout(() => {
      const editor = editorRef.current;
      if (!editor) return;
      editor.removeLink(pos, pos + DIVIDER_TEXT.length);
      editor.focus();
      editor.setSelection(pos + DIVIDER_TEXT.length, pos + DIVIDER_TEXT.length);
      // 摘链是第二次修改，撤销栈要再记一次，否则只能撤回到「带链接」的中间态
      onContentChanged?.();
    }, 200);
  }, [
    editorRef,
    focusWithSelection,
    onContentChanged,
    runCommand,
    selectionRef,
  ]);

  // 帖子用原子附件保留元数据，手填外链仍保留为链接。
  const handleArticleConfirm = useCallback(
    ({ posts, link }: { posts: InlinePost[]; link: string }) => {
      const editing = editingCardRef.current;
      let cursor = Math.max(0, editing?.start ?? savedSelectionRef.current.start);
      editingCardRef.current = null;
      if (editing && posts.length === 0) {
        runCommand((editor) => editor.setLink(editing.start, editing.end, "", "#"));
      }

      const append = (label: string, url: string) => {
        const at = cursor;
        const text = `${label}\n`;
        runCommand((editor) => {
          editor.setLink(at, at, text, url);
          editor.removeLink(at + label.length, at + text.length);
        });
        cursor += text.length;
      };

      const cardPosts = posts.map((post) => {
        const author = post.author;
        const meta: InlineArticleMeta = {
          id: String(post.id),
          title: post.title ?? "",
          authorName: author?.nickname || author?.username || "",
          authorAvatar: getImageUrl(author?.avatar, "large") || "",
          // 没封面时后端下发的是全空串的图片对象，卡片元数据只存地址，解析不出就留空走占位图标
          cover: getCoverUrl(post.cover, post.images, "small") || "",
          views: post.views || 0,
        };
        if (inlinePostsRef) inlinePostsRef.current[meta.id] = meta;
        return meta;
      });
      if (cardPosts.length) {
        if (!editing) append("", "#");
        const at = cursor;
        runCommand((editor) => {
          editor.setSelection(at, editing?.end ?? at);
          editor.setImage(
            inlineArticleUri(cardPosts, isDark),
            Math.max(120, getEditorContentWidth(width) - ARTICLE_IMAGE_EDGE_GAP),
            INLINE_ARTICLE_HEIGHT * cardPosts.length,
          );
        });
        cursor += 1;
        if (!editing) append("", "#");
        runCommand((editor) => {
          editor.setSelection(at, at);
          editor.setTextAlignment("center");
          editor.setSelection(cursor, cursor);
        });
      }

      const value = link.trim();
      if (value) {
        const normalized = /^(https?:\/\/|mailto:|tel:)/i.test(value)
          ? value
          : `https://${value}`;
        append(`📄 ${normalized}`, normalized);
      }

      const end = cursor;
      setTimeout(() => {
        const editor = editorRef.current;
        if (!editor) return;
        editor.focus();
        editor.setSelection(end, end);
      }, 200);
    },
    // inlinePostsRef 是 ref，不需要作为依赖；它的 current 在插入时写入
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editorRef, runCommand, isDark, width],
  );

  /** sheet 关闭后把焦点交还正文，键盘和工具栏一起回来 */
  const handleSheetDismiss = useCallback(() => {
    editingCardRef.current = null;
    setSheetOpen(false);
    editorRef.current?.focus();
  }, [editorRef]);

  // 视频仍以链接插入，阅读端负责跳转。
  const insertAsLink = useCallback(
    (raw: string, prefix = "", customLabel = "") => {
      const value = raw.trim();
      if (!value) return;
      const normalized = /^(https?:\/\/|mailto:|tel:)/i.test(value)
        ? value
        : `https://${value}`;
      const { start, end, text } = savedSelectionRef.current;
      const safeStart = Math.max(0, start);
      const safeEnd = Math.max(safeStart, end);
      const selected = safeStart !== safeEnd ? text : "";
      // 用户填了显示文本就用它，否则用选中的文字，再否则用地址本身
      const typed = customLabel.trim();
      const label =
        typed || (selected ? `${prefix}${selected}` : `${prefix}${normalized}`);

      runCommand((editor) =>
        editor.setLink(safeStart, safeEnd, label, normalized),
      );
      setTimeout(() => {
        const editor = editorRef.current;
        if (!editor) return;
        editor.focus();
        if (selected) editor.setSelection(safeEnd, safeEnd);
      }, 160);
    },
    [editorRef, runCommand],
  );

  const handleLinkSubmit = useCallback(
    (value: string, text: string) => insertAsLink(value, "", text),
    [insertAsLink],
  );

  const handleVideoSubmit = useCallback(
    (value: string) => insertAsLink(value, "▶ "),
    [insertAsLink],
  );

  const togglePanel = useCallback(
    (next: PanelKey) => {
      setEmojiOpen(false);
      // 从色板切到别的面板：色板是收着键盘的，这里要把键盘还回去，否则切到「更多 / 字号」之后键盘一直起不来，得再点一下正文。
      if (panel === "color" || panel === "highlight") {
        resumeKeyboard();
      }
      setPanel((prev) => (prev === next ? null : next));
    },
    [panel, resumeKeyboard],
  );

  // 色板和键盘互斥（打开时已经收了键盘），所以选完颜色不能只是把面板关掉：焦点还在原生编辑器上、键盘却是收起的，用户会以为「键盘唤不起来了」，必须再点一下正文。
  const closePanelAndRefocus = useCallback(() => {
    setPanel(null);
    resumeKeyboard();
  }, [resumeKeyboard]);

  /** 色板 / 高亮面板：打开时收键盘让位，关掉时把键盘还回来 */
  const togglePalettePanel = useCallback(
    (next: "color" | "highlight") => {
      setEmojiOpen(false);
      if (panel === next) {
        closePanelAndRefocus();
        return;
      }
      setPanel(next);
      // keepFocus：只收键盘不清焦点，原生那头的选区还在，选色才落在正确的位置上
      void KeyboardController.dismiss({ keepFocus: true });
    },
    [closePanelAndRefocus, panel],
  );

  const activeListType = activeState?.orderedList.isActive
    ? "ordered"
    : activeState?.unorderedList.isActive
      ? "unordered"
      : activeState?.checkboxList.isActive
        ? "checkbox"
        : null;

  const toggleList = useCallback(
    (kind: "ordered" | "unordered" | "checkbox") => {
      setPanel(null);
      runCommand((editor) => {
        if (kind === "ordered") editor.toggleOrderedList();
        else if (kind === "unordered") editor.toggleUnorderedList();
        else editor.toggleCheckboxList(false);
      });
    },
    [runCommand],
  );

  const panelBg = {
    backgroundColor: theme.card,
    borderTopColor: theme.border,
  };

  return (
    <View
      style={[
        styles.root,
        // 打开 sheet 时工具栏整体收起，只留下挂载着的 sheet，输入期间不占用屏幕、也不和键盘抢位置
        sheetOpen && styles.rootCollapsed,
        { backgroundColor: theme.card, borderTopColor: theme.border },
      ]}
    >
      {sheetOpen ? null : (
        <>
        <HistoryPill
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={onUndo}
          onRedo={onRedo}
          labelUndo={t("publish.editor.undo")}
          labelRedo={t("publish.editor.redo")}
        />

        <View style={styles.rowsWrap} onLayout={handleRowsLayout}>
      {mode === "default" ? (
          <View style={styles.row}>
            <ToolbarIconButton
              icon={emojiOpen ? KeyboardIcon : SmileIcon}
              label={
                emojiOpen
                  ? t("publish.editor.dismissKeyboard")
                  : t("publish.editor.emoji")
              }
              active={emojiOpen}
              onPress={handleToggleEmoji}
            />
            <ToolbarIconButton
              icon={ImageAdd01Icon}
              label={t("publish.editor.image")}
              disabled={uploadingImage}
              onPress={() => {
                void handlePickImage();
              }}
            />
            <ToolbarIconButton
              icon={Video01Icon}
              label={t("publish.editor.video")}
              onPress={handleVideoPress}
            />
            <ToolbarIconButton
              icon={Link01Icon}
              label={t("publish.editor.link")}
              onPress={handleLinkPress}
            />
            <ToolbarTextButton
              label="Aa"
              accessibilityLabel={t("publish.editor.formatting")}
              onPress={() => {
                closePanels();
                setMode("format");
              }}
            />
            <ToolbarIconButton
              icon={PlusSignIcon}
              label={t("publish.editor.more")}
              active={panel === "more"}
              onPress={() => togglePanel("more")}
            />
            <View style={styles.rowSpacer} />
            <RowSeparator />
            <ToolbarIconButton
              icon={KeyboardIcon}
              label={t("publish.editor.dismissKeyboard")}
              onPress={handleDismissKeyboard}
            />
            {uploadingImage ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : null}
          </View>
        ) : (
          <>
            <View style={styles.row}>
              <ToolbarTextButton
                label="Aa"
                accessibilityLabel={t("publish.editor.fontSize")}
                active={panel === "size"}
                onPress={() => togglePanel("size")}
              />
              <ToolbarTextButton
                label="T"
                accessibilityLabel={t("publish.editor.heading")}
                active={headingMode}
                onPress={() => {
                  setPanel(null);
                  setHeadingMode((prev) => !prev);
                }}
              />
              <ToolbarTextButton
                label="A"
                accessibilityLabel={t("publish.editor.textColor")}
                textStyle={styles.underlinedLabel}
                active={panel === "color"}
                onPress={() => togglePalettePanel("color")}
              />
              <ToolbarIconButton
                icon={HighlighterIcon}
                label={t("publish.editor.background")}
                active={panel === "highlight"}
                onPress={() => togglePalettePanel("highlight")}
              />
              <ToolbarIconButton
                icon={LeftToRightListBulletIcon}
                label={t("publish.editor.list")}
                active={panel === "list" || !!activeListType}
                badge
                onPress={() => togglePanel("list")}
              />
              <ToolbarIconButton
                icon={TextAlignLeftIcon}
                label={t("publish.editor.alignment")}
                active={panel === "align"}
                badge
                onPress={() => togglePanel("align")}
              />
              <View style={styles.rowSpacer} />
              <RowSeparator />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("publish.editor.hideFormatting")}
                hitSlop={6}
                onPress={() => {
                  closePanels();
                  setMode("default");
                }}
                style={[styles.collapseButton, { backgroundColor: colors.primary }]}
              >
                <HugeIcon icon={ArrowDown01Icon} size={16} color="#ffffff" />
              </Pressable>
            </View>

            {/* 第二行是可横向滚动的格式条：字号 / 标题 / 对齐 / 列表 / B I S U 都在里面，行内代码 <> 固定在条尾，不参与滚动。 */}
            <View style={styles.row}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                style={styles.rowScroll}
                contentContainerStyle={styles.rowScrollContent}
              >
                {/* T 选中后 A⁺ / A⁻ 换成 H1–H4，同一行直接选标题级别 */}
                {headingMode ? (
                  <>
                    {HEADING_OPTIONS.map((level) => (
                      <ToolbarTextButton
                        key={level}
                        label={`H${level}`}
                        accessibilityLabel={`${t("publish.editor.heading")} ${level}`}
                        active={activeHeading === level}
                        onPress={() => applyHeading(level)}
                      />
                    ))}
                    <ToolbarTextButton
                      label="P"
                      accessibilityLabel={t("publish.editor.paragraph")}
                      active={activeHeading === null}
                      onPress={() => applyHeading(null)}
                    />
                  </>
                ) : (
                  <>
                    <ToolbarTextButton
                      label="A⁺"
                      accessibilityLabel={t("publish.editor.fontSizeUp")}
                      onPress={() => stepFontSizeBy(1)}
                    />
                    <ToolbarTextButton
                      label="A⁻"
                      accessibilityLabel={t("publish.editor.fontSizeDown")}
                      onPress={() => stepFontSizeBy(-1)}
                    />
                  </>
                )}

                {/* 点对齐后，三个对齐方式直接出现在这条里 */}
                {panel === "align" ? (
                  <>
                    <RowSeparator />
                    <ToolbarIconButton
                      icon={TextAlignLeftIcon}
                      label={t("publish.editor.alignLeft")}
                      // 库默认返回 "auto"，同样按左对齐高亮
                      active={alignment === "left" || alignment === "auto"}
                      onPress={() => applyAlignment("left")}
                    />
                    <ToolbarIconButton
                      icon={TextAlignCenterIcon}
                      label={t("publish.editor.alignCenter")}
                      active={alignment === "center"}
                      onPress={() => applyAlignment("center")}
                    />
                    <ToolbarIconButton
                      icon={TextAlignRightIcon}
                      label={t("publish.editor.alignRight")}
                      active={alignment === "right"}
                      onPress={() => applyAlignment("right")}
                    />
                  </>
                ) : null}

                {/* 点列表后，有序 / 无序 / 待办直接出现在这条里 */}
                {panel === "list" ? (
                  <>
                    <RowSeparator />
                    <ToolbarIconButton
                      icon={LeftToRightListNumberIcon}
                      label={t("publish.editor.orderedList")}
                      active={activeListType === "ordered"}
                      onPress={() => toggleList("ordered")}
                    />
                    <ToolbarIconButton
                      icon={LeftToRightListBulletIcon}
                      label={t("publish.editor.unorderedList")}
                      active={activeListType === "unordered"}
                      onPress={() => toggleList("unordered")}
                    />
                    <ToolbarIconButton
                      icon={ListChecksIcon}
                      label={t("publish.editor.checkboxList")}
                      active={activeListType === "checkbox"}
                      onPress={() => toggleList("checkbox")}
                    />
                  </>
                ) : null}

                <RowSeparator />
                <ToolbarIconButton
                  icon={TextBoldIcon}
                  label={t("publish.editor.bold")}
                  active={activeState?.bold.isActive}
                  onPress={() => runCommand((editor) => editor.toggleBold())}
                />
                <ToolbarIconButton
                  icon={TextItalicIcon}
                  label={t("publish.editor.italic")}
                  active={activeState?.italic.isActive}
                  onPress={() => runCommand((editor) => editor.toggleItalic())}
                />
                <ToolbarIconButton
                  icon={TextStrikethroughIcon}
                  label={t("publish.editor.strike")}
                  active={activeState?.strikeThrough.isActive}
                  onPress={() => runCommand((editor) => editor.toggleStrikeThrough())}
                />
                <ToolbarIconButton
                  icon={TextUnderlineIcon}
                  label={t("publish.editor.underline")}
                  active={activeState?.underline.isActive}
                  onPress={() => runCommand((editor) => editor.toggleUnderline())}
                />
              </ScrollView>
              <RowSeparator />
              <ToolbarIconButton
                icon={CodeIcon}
                label={t("publish.editor.inlineCode")}
                active={activeState?.inlineCode.isActive}
                onPress={() => runCommand((editor) => editor.toggleInlineCode())}
              />
            </View>
          </>
        )}

        </View>

        {/* 面板一律挂在工具栏下方，不遮住正文上方的工具按钮 */}
        {panel === "more" ? (
          <View style={[styles.panel, panelBg]}>
            <PanelChip
              icon={QuoteDownIcon}
              label={t("publish.editor.quote")}
              active={activeState?.blockQuote.isActive}
              onPress={() => {
                setPanel(null);
                runCommand((editor) => editor.toggleBlockQuote());
              }}
            />
            <PanelChip
              icon={CodeIcon}
              label={t("publish.editor.codeBlock")}
              active={activeState?.codeBlock.isActive}
              onPress={() => {
                setPanel(null);
                runCommand((editor) => editor.toggleCodeBlock());
              }}
            />
            <PanelChip
              icon={RemoveFormattingIcon}
              label={t("publish.editor.clean")}
              onPress={() => {
                setPanel(null);
                setFontSize(EDITOR_BASE_FONT_SIZE);
                runCommand((editor) => {
                  if (activeState?.bold.isActive) editor.toggleBold();
                  if (activeState?.italic.isActive) editor.toggleItalic();
                  if (activeState?.underline.isActive) editor.toggleUnderline();
                  if (activeState?.strikeThrough.isActive)
                    editor.toggleStrikeThrough();
                  if (activeState?.inlineCode.isActive)
                    editor.toggleInlineCode();
                  // 颜色 / 背景 / 字号不在 activeState 里，直接清一遍
                  editor.setTextColor("");
                  editor.setTextBackgroundColor("");
                  editor.setTextFontSize("0");
                  editor.setTextAlignment("left");
                });
              }}
            />
            <PanelChip
              icon={SeparatorHorizontalIcon}
              label={t("publish.editor.divider")}
              onPress={insertDivider}
            />
            <PanelChip
              icon={File02Icon}
              label={t("publish.editor.inlineArticle")}
              onPress={handleArticlePress}
            />
            <PanelChip
              icon={Link01Icon}
              label={t("publish.editor.removeLink")}
              // 光标不在链接里就没什么可摘的
              disabled={!activeLink}
              onPress={() => {
                if (!activeLink) return;
                setPanel(null);
                runCommand((editor) =>
                  editor.removeLink(activeLink.start, activeLink.end),
                );
              }}
            />
          </View>
        ) : null}

        {/* 文字颜色 / 背景色：色板跟键盘互斥，打开时顶掉键盘、关掉时把键盘还回来，所以容器高度直接取键盘那块地方，工具栏不会因为键盘收放而上下跳。 */}
        {paletteOpen ? (
          <View
            style={[
              styles.palettePanel,
              panelBg,
              { height: paletteHeight, paddingBottom: insets.bottom },
            ]}
          >
            <SwatchPanel
              rows={
                panel === "highlight" ? HIGHLIGHT_COLOR_ROWS : TEXT_COLOR_ROWS
              }
              clearLabel={
                panel === "highlight"
                  ? t("publish.editor.backgroundNone")
                  : t("publish.editor.colorDefault")
              }
              onSelect={(color) => {
                if (panel === "highlight") applyHighlight(color);
                else applyTextColor(color);
                closePanelAndRefocus();
              }}
            />
          </View>
        ) : null}

        {panel === "size" ? (
          <View style={[styles.panel, panelBg]}>
            <PanelChip
              label={t("publish.editor.fontSizeDefault")}
              active={fontSize === EDITOR_BASE_FONT_SIZE}
              onPress={() => applyFontSize(0)}
            />
            {EDITOR_FONT_SIZES.map((size) => (
              <PanelChip
                key={size}
                label={String(size)}
                active={fontSize === size}
                onPress={() => applyFontSize(size)}
              />
            ))}
          </View>
        ) : null}

        {/* 表情面板顶替键盘，固定在工具栏最下方 */}
        {emojiOpen ? (
          <View
            style={[
              styles.emojiPanel,
              {
                height: panelHeight,
                backgroundColor: theme.card,
                borderTopColor: theme.border,
                paddingBottom: insets.bottom,
              },
            ]}
          >
            <EmojiPanel
              groups={emojiGroups}
              selectedGroupIndex={emojiGroupIndex}
              selectedItems={emojiItems}
              primaryColor={colors.primary}
              secondaryColor={theme.secondary}
              borderColor={theme.border}
              cardColor={theme.card}
              secondaryBackgroundColor={theme.muted}
              onSelectGroup={setEmojiGroupIndex}
              onSelectEmoji={handleSelectEmoji}
            />
          </View>
        ) : null}
        </>
      )}

      <InputSheet
        ref={linkSheetRef}
        title={t("publish.editor.addLink")}
        placeholder={t("publish.editor.linkPlaceholder")}
        textPlaceholder={t("publish.editor.linkTextPlaceholder")}
        onSubmit={handleLinkSubmit}
        onDismiss={handleSheetDismiss}
      />

      <InputSheet
        ref={videoSheetRef}
        title={t("publish.editor.insertVideo")}
        placeholder={t("publish.editor.videoPlaceholder")}
        onSubmit={handleVideoSubmit}
        onDismiss={handleSheetDismiss}
      />

      <Modal transparent statusBarTranslucent visible={tappedCard !== null} animationType="none" onRequestClose={onDismissCard}>
        <Pressable style={{ flex: 1 }} onPress={onDismissCard}>
          <View style={{ position: "absolute", left: Math.max(12, Math.min(width - 180, (tappedCard?.anchorX ?? width / 2) - 84)), top: Math.max(48, Math.min(height - 110, (tappedCard?.anchorY ?? height / 2) - 60)), flexDirection: "row", backgroundColor: theme.card, borderColor: theme.border, borderWidth: 1, borderRadius: 8, elevation: 8 }}>
            <Pressable accessibilityRole="button" style={{ paddingHorizontal: 20, paddingVertical: 12 }} onPress={() => {
              if (!tappedCard) return;
              const posts = decodeCardUri(tappedCard.url);
              if (!posts) return;
              editingCardRef.current = tappedCard;
              onDismissCard();
              setSheetOpen(true);
              void KeyboardController.dismiss();
              inlinePostSheetRef.current?.present(posts.map((post) => ({
                id: post.id, title: post.title, cover: { small: post.cover }, views: post.views,
                author: { nickname: post.authorName, avatar: { large: post.authorAvatar } },
              })));
            }}>
              <ThemedText>{t("publish.editor.editCard")}</ThemedText>
            </Pressable>
            <Pressable accessibilityRole="button" style={{ paddingHorizontal: 20, paddingVertical: 12 }} onPress={() => {
              if (!tappedCard) return;
              runCommand((editor) => {
                editor.setLink(tappedCard.start, tappedCard.end, "", "#");
                editor.setSelection(tappedCard.start, tappedCard.start);
              });
              onDismissCard();
            }}>
              <ThemedText>{t("publish.editor.deleteCard")}</ThemedText>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
      <InlinePostSheet
        ref={inlinePostSheetRef}
        onConfirm={handleArticleConfirm}
        onDismiss={handleSheetDismiss}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    width: "100%",
    alignSelf: "stretch",
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    paddingTop: 4,
    paddingBottom: 4,
    // 撤销/重做胶囊悬在顶部，不允许被裁剪
    overflow: "visible",
  },
  row: {
    width: "100%",
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  /** 把右侧的收起按钮和键盘按钮推到行尾，工具栏才会铺满整行 */
  rowSpacer: {
    flex: 1,
    minWidth: 8,
  },
  /** 包住工具栏各行的容器：只为量高度，不影响布局 */
  rowsWrap: {
    width: "100%",
  },
  /** sheet 打开时把工具栏收成零高，只保留挂载状态让 sheet 不被卸载 */
  rootCollapsed: {
    height: 0,
    paddingTop: 0,
    paddingBottom: 0,
    paddingHorizontal: 0,
    borderTopWidth: 0,
    overflow: "hidden",
  },
  /** 第二行横向滚动：占满剩余宽度，内容超宽时左右滑 */
  rowScroll: {
    flex: 1,
  },
  rowScrollContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingRight: 4,
  },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  iconBadge: {
    position: "absolute",
    right: 1,
    bottom: 1,
  },
  disabled: {
    opacity: 0.35,
  },
  underlinedLabel: {
    textDecorationLine: "underline",
  },
  rowSeparator: {
    width: StyleSheet.hairlineWidth,
    height: 22,
    marginHorizontal: 2,
  },
  collapseButton: {
    width: 28,
    height: 28,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  historyWrap: {
    position: "absolute",
    top: -44,
    right: 12,
    // 胶囊整个悬在工具栏上方，必须保证不会被父级裁剪
    zIndex: 10,
    elevation: 10,
  },
  historyPill: {
    flexDirection: "row",
    alignItems: "center",
    height: 34,
    borderRadius: 999,
    paddingHorizontal: 4,
    gap: 2,
  },
  historyButton: {
    width: 34,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  panel: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    marginHorizontal: -8,
    marginTop: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    // 面板挂在工具栏下方，分隔线画在上边
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  panelChip: {
    // 32 → 36：配上 hitSlop 4 正好 44 的点击高度
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  // 色板面板：和键盘互斥，高度由键盘那块地方决定（见 paletteHeight），所以上下不留内边距，色板直接贴着上边框、铺到安全区上沿。
  palettePanel: {
    marginHorizontal: -8,
    marginTop: 4,
    paddingHorizontal: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  /** 色板一行 8 格均分整行宽度，格子用 flex + aspectRatio 自己撑成正方形 */
  swatchScroller: {
    width: "100%",
    flex: 1,
  },
  swatchScrollerContent: {
    gap: 6,
  },
  swatchGrid: {
    width: "100%",
    gap: 6,
  },
  swatchRow: {
    width: "100%",
    flexDirection: "row",
    // 交给 aspectRatio 定高度，别让 stretch 把格子拉成扁矩形
    alignItems: "flex-start",
    gap: 6,
  },
  swatch: {
    flex: 1,
    aspectRatio: 1,
    borderRadius: 6,
    borderWidth: 1,
    // 对角线的两端正好落在圆角上，不裁掉会从圆角外面露出一点线头
    overflow: "hidden",
  },
  /** 末行补齐用的空位：只占宽度，不画边框 */
  swatchFiller: {
    flex: 1,
    aspectRatio: 1,
  },
  emojiPanel: {
    marginHorizontal: -8,
    marginTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
