import { api } from "@/api";
import type { DtoTagDto } from "@/api/generated";
import Button from "@/components/ui/Button";
import HugeIcon, { TOPIC_STROKE_WIDTH } from "@/components/ui/HugeIcon";
import ThemedText from "@/components/ui/ThemedText";
import { useSheetBackHandler } from "@/hooks/useSheetBackHandler";
import { useTheme } from "@/hooks/useTheme";
import {
  BottomSheetBackdrop,
  BottomSheetModal,
  BottomSheetTextInput,
  BottomSheetView,
} from "@gorhom/bottom-sheet";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import HashtagIcon from "@hugeicons/core-free-icons/HashtagIcon";
import PlusSignIcon from "@hugeicons/core-free-icons/PlusSignIcon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** 手动输入的话题还没有 id，后端靠 tag_names 现建 */
export type PublishTopic = DtoTagDto;

// 有 id 就比 id，没有就比名字
export function isSameTopic(a: PublishTopic, b: PublishTopic) {
  if (a.id && b.id) return a.id === b.id;
  return (a.name ?? "").toLowerCase() === (b.name ?? "").toLowerCase();
}

export function getTopicKey(topic: PublishTopic) {
  return topic.id ?? topic.name ?? "";
}

export interface TopicPickerSheetRef {
  present(): void;
  dismiss(): void;
}

interface TopicPickerSheetProps {
  selectedTopics: PublishTopic[];
  onConfirm: (topics: PublishTopic[]) => void;
}

const SEARCH_DEBOUNCE_MS = 300;
const PAGE_SIZE = 50;
/** 和创建标签接口的 maxLength 对齐 */
const MAX_TOPIC_NAME_LENGTH = 50;
const HANDLE_HEIGHT = 28;
/** 留出键盘的高度：键盘弹出时面板是贴着键盘上沿的，太高会顶出屏幕 */
const SHEET_HEIGHT_RATIO = 0.55;

function SheetHandle() {
  const { theme } = useTheme();
  return (
    <View style={[styles.handleContainer, { backgroundColor: theme.card }]}>
      <View style={[styles.sheetHandle, { backgroundColor: theme.border }]} />
    </View>
  );
}

const TopicPickerSheet = forwardRef<
  TopicPickerSheetRef,
  TopicPickerSheetProps
>(function TopicPickerSheet({ selectedTopics, onConfirm }, ref) {
  const { theme, colors } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  // 面板高度写死：搜索结果多一条少一条都不改尺寸，否则每敲一个字面板就上下弹一下
  const sheetHeight = useMemo(
    () => Math.max(360, Math.round(windowHeight * SHEET_HEIGHT_RATIO)),
    [windowHeight],
  );
  const sheetContentHeight = Math.max(280, sheetHeight - HANDLE_HEIGHT);
  const snapPoints = useMemo(() => [sheetHeight], [sheetHeight]);
  const sheetRef = useRef<BottomSheetModal>(null);
  const listRef = useRef<ScrollView>(null);
  const sheetBack = useSheetBackHandler(sheetRef);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PublishTopic[]>([]);
  const [loading, setLoading] = useState(true);
  const [draftTopics, setDraftTopics] = useState<PublishTopic[]>([]);

  useImperativeHandle(
    ref,
    () => ({
      present: () => {
        setDraftTopics(selectedTopics);
        setQuery("");
        sheetRef.current?.present();
      },
      dismiss: () => sheetRef.current?.dismiss(),
    }),
    [selectedTopics],
  );

  useEffect(() => {
    let cancelled = false;

    const timer = setTimeout(
      () => {
        setLoading(true);
        api
          .searchControllerSearchTags({
            keyword: query.trim(),
            page: 1,
            limit: PAGE_SIZE,
          })
          .then((res) => {
            if (cancelled) return;
            setResults(res.data?.data?.list ?? []);
            // 新结果比旧的短时，留在原偏移会被强行拉回底部，看着像列表自己跳
            listRef.current?.scrollTo({ y: 0, animated: false });
          })
          .catch(() => {
            if (!cancelled) setResults([]);
          })
          .finally(() => {
            if (!cancelled) setLoading(false);
          });
      },
      query.trim() ? SEARCH_DEBOUNCE_MS : 0,
    );

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const renderBackdrop = useCallback(
    (props: React.ComponentProps<typeof BottomSheetBackdrop>) => (
      <BottomSheetBackdrop
        {...props}
        appearsOnIndex={0}
        disappearsOnIndex={-1}
        opacity={0.4}
        pressBehavior="close"
      />
    ),
    [],
  );

  // 用 ItemSeparator 代替每行的 borderBottom：最后一行不会多出一条悬空的分隔线
  const renderSeparator = useCallback(
    () => (
      <View style={[styles.separator, { backgroundColor: theme.border }]} />
    ),
    [theme.border],
  );

  const toggleTopic = useCallback((topic: PublishTopic) => {
    setDraftTopics((prev) =>
      prev.some((item) => isSameTopic(item, topic))
        ? prev.filter((item) => !isSameTopic(item, topic))
        : [...prev, topic],
    );
  }, []);

  // 手动输入的名字先留在草稿里，发布时交给后端按 tag_names 自动建标签
  const addTypedTopic = useCallback((name: string) => {
    const value = name.trim();
    if (!value) return;
    setDraftTopics((prev) =>
      prev.some(
        (item) => (item.name ?? "").toLowerCase() === value.toLowerCase(),
      )
        ? prev
        : [...prev, { name: value }],
    );
    setQuery("");
  }, []);

  const trimmedQuery = query.trim();
  const exactMatch = results.find(
    (item) => (item.name ?? "").toLowerCase() === trimmedQuery.toLowerCase(),
  );
  // 既不在搜索结果里、也没被选过，才给「创建」入口
  const canCreate =
    trimmedQuery.length > 0 &&
    !exactMatch &&
    !draftTopics.some(
      (item) => (item.name ?? "").toLowerCase() === trimmedQuery.toLowerCase(),
    );

  const handleSubmitEditing = useCallback(() => {
    if (!trimmedQuery) return;
    if (!exactMatch) {
      addTypedTopic(trimmedQuery);
      return;
    }
    // 回车等价于点第一行精确匹配
    if (!draftTopics.some((item) => isSameTopic(item, exactMatch))) {
      toggleTopic(exactMatch);
    }
  }, [addTypedTopic, draftTopics, exactMatch, toggleTopic, trimmedQuery]);

  const handleConfirm = useCallback(() => {
    onConfirm(draftTopics);
    sheetRef.current?.dismiss();
  }, [draftTopics, onConfirm]);

  const handleRemove = useCallback((topic: PublishTopic) => {
    setDraftTopics((prev) => prev.filter((item) => !isSameTopic(item, topic)));
  }, []);

  const listHeader = (
    <View style={styles.headerWrap}>
      <View style={styles.titleRow}>
        <ThemedText fontWeight="600" size={16}>
          {t("publish.topicSheetTitle")}
        </ThemedText>
        <Pressable
          hitSlop={10}
          onPress={() => sheetRef.current?.dismiss()}
          style={styles.closeButton}
        >
          <HugeIcon icon={Cancel01Icon} size={18} color={theme.mutedForeground} />
        </Pressable>
      </View>

      <View style={[styles.searchBox, { backgroundColor: theme.muted }]}>
        <HugeIcon
          icon={Search01Icon}
          size={16}
          color={theme.mutedForeground}
        />
        <BottomSheetTextInput
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={handleSubmitEditing}
          placeholder={t("publish.topicSearchPlaceholder")}
          placeholderTextColor={theme.mutedForeground}
          style={[styles.searchInput, { color: theme.foreground }]}
          returnKeyType="search"
          maxLength={MAX_TOPIC_NAME_LENGTH}
          cursorColor={colors.primary}
          selectionColor={colors.primary}
        />
      </View>

      {draftTopics.length > 0 && (
        <View style={styles.selectedRow}>
          {draftTopics.map((topic) => (
            <Pressable
              key={getTopicKey(topic)}
              onPress={() => handleRemove(topic)}
              style={[
                styles.selectedChip,
                { backgroundColor: theme.primary + "1A" },
              ]}
            >
              <ThemedText
                size={12}
                color={theme.primary}
                numberOfLines={1}
                style={styles.selectedChipText}
              >
                #{topic.name}
              </ThemedText>
              <HugeIcon icon={Cancel01Icon} size={12} color={theme.primary} />
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );

  const listFooter = (
    <View
      style={[
        styles.footer,
        {
          borderTopColor: theme.border,
          backgroundColor: theme.card,
          paddingBottom: insets.bottom + 10,
        },
      ]}
    >
      <Button fullWidth label={t("publish.done")} onPress={handleConfirm} />
    </View>
  );

  return (
    <BottomSheetModal
      ref={sheetRef}
      onAnimate={sheetBack.onAnimate}
      snapPoints={snapPoints}
      enableDynamicSizing={false}
      // 抬起时最多顶到状态栏下面，不把手把和标题切掉
      topInset={insets.top}
      // 键盘跟着面板一起上移；收起时必须 restore，默认 none 会让面板停在半空
      keyboardBehavior="interactive"
      keyboardBlurBehavior="restore"
      android_keyboardInputMode="adjustResize"
      // 列表自己滚动，纵向手势不交给面板
      enableContentPanningGesture={false}
      enablePanDownToClose
      handleComponent={SheetHandle}
      backdropComponent={renderBackdrop}
      backgroundStyle={[styles.sheetBg, { backgroundColor: theme.card }]}
    >
      <BottomSheetView
        style={[
          styles.content,
          { height: sheetContentHeight, backgroundColor: theme.card },
        ]}
      >
        {listHeader}

        <View style={styles.body}>
          <ScrollView
            ref={listRef}
            style={styles.list}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.listContent}
          >
            {canCreate ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => addTypedTopic(trimmedQuery)}
                style={styles.row}
              >
                <View
                  style={[styles.topicIcon, { backgroundColor: theme.muted }]}
                >
                  <HugeIcon
                    icon={PlusSignIcon}
                    size={16}
                    color={colors.primary}
                  />
                </View>
                <View style={styles.rowBody}>
                  <ThemedText
                    size={15}
                    color={theme.primary}
                    fontWeight="600"
                    numberOfLines={1}
                  >
                    #{trimmedQuery}
                  </ThemedText>
                  <ThemedText size={12} color={theme.secondary}>
                    {t("publish.topicCreate")}
                  </ThemedText>
                </View>
              </Pressable>
            ) : null}

            {canCreate && results.length > 0 ? renderSeparator() : null}

            {results.map((item, index) => {
              const active = draftTopics.some((topic) =>
                isSameTopic(topic, item),
              );

              return (
                <View key={getTopicKey(item)}>
                  {index > 0 ? renderSeparator() : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => toggleTopic(item)}
                    style={styles.row}
                  >
                    <View
                      style={[
                        styles.topicIcon,
                        { backgroundColor: theme.muted },
                      ]}
                    >
                      <HugeIcon
                        icon={HashtagIcon}
                        size={16}
                        color={theme.primary}
                        strokeWidth={TOPIC_STROKE_WIDTH}
                      />
                    </View>
                    <View style={styles.rowBody}>
                      <ThemedText
                        size={15}
                        color={active ? theme.primary : theme.foreground}
                        fontWeight={active ? "600" : "400"}
                        numberOfLines={1}
                      >
                        {item.name}
                      </ThemedText>
                      <ThemedText size={12} color={theme.secondary}>
                        {t("publish.topicArticleCount", {
                          count: item.article_count ?? 0,
                        })}
                      </ThemedText>
                    </View>
                    <View
                      style={[
                        styles.check,
                        active
                          ? { backgroundColor: theme.primary }
                          : { borderColor: theme.border, borderWidth: 1 },
                      ]}
                    >
                      {active ? (
                        <HugeIcon icon={Tick02Icon} size={14} color="#ffffff" />
                      ) : null}
                    </View>
                  </Pressable>
                </View>
              );
            })}

            {results.length === 0 && (loading || !trimmedQuery) ? (
              <View style={styles.stateWrap}>
                {loading ? (
                  <ActivityIndicator color={colors.primary} />
                ) : (
                  <ThemedText size={13} color={theme.secondary}>
                    {t("publish.topicEmptyHint")}
                  </ThemedText>
                )}
              </View>
            ) : null}
          </ScrollView>
        </View>

        {listFooter}
      </BottomSheetView>
    </BottomSheetModal>
  );
});

export default TopicPickerSheet;

const styles = StyleSheet.create({
  sheetBg: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 16,
  },
  handleContainer: {
    height: HANDLE_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
  },
  content: {
    flexGrow: 0,
    flexShrink: 0,
    overflow: "hidden",
  },
  headerWrap: {
    flexShrink: 0,
    paddingHorizontal: 16,
  },
  body: {
    flex: 1,
    flexShrink: 1,
    minHeight: 0,
  },
  list: {
    flex: 1,
    minHeight: 0,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
  },
  closeButton: {
    position: "absolute",
    right: 0,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 40,
    borderRadius: 12,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 0,
    fontSize: 14,
  },
  selectedRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingBottom: 10,
  },
  selectedChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: "100%",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  selectedChipText: {
    flexShrink: 1,
  },
  listContent: {
    paddingHorizontal: 16,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
  },
  topicIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  rowBody: {
    flex: 1,
    gap: 4,
  },
  check: {
    width: 22,
    height: 22,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  stateWrap: {
    paddingVertical: 36,
    alignItems: "center",
  },
  footer: {
    paddingTop: 10,
    paddingHorizontal: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
