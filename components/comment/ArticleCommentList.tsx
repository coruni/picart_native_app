import { api } from "@/api";
import type {
  CommentControllerFindAllSortByEnum,
  DtoCommentDto,
} from "@/api/generated";
import ThemedText from "@/components/ui/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import HugeIcon from "@/components/ui/HugeIcon";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Animated,
  Dimensions,
  Easing,
  FlatList,
  type GestureResponderEvent,
  LayoutChangeEvent,
  ListRenderItem,
  Modal,
  ScrollView,
  useWindowDimensions,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import CommentItem from "./CommentItem";
import {
  CommentListEmptyState,
  CommentListFooterState,
} from "./CommentListState";
import CommentListSkeleton from "./CommentSkeleton";

export type CommentSortKey = "all" | "hot" | "oldest" | "latest";

const SORT_OPTIONS: { key: CommentSortKey; labelKey: string }[] = [
  { key: "all", labelKey: "commentList.sortOptions.all" },
  { key: "hot", labelKey: "commentList.sortOptions.hot" },
  { key: "oldest", labelKey: "commentList.sortOptions.oldest" },
  { key: "latest", labelKey: "commentList.sortOptions.latest" },
];

function sortByParam(
  key: CommentSortKey,
): CommentControllerFindAllSortByEnum | undefined {
  return key === "all" ? undefined : key;
}

interface Props {
  articleId: string;
  articleAuthorId?: string;
  compact?: boolean;
  refreshSignal?: number;
  onReady?: () => void;
  hideHeader?: boolean;
  sortKey?: CommentSortKey;
  onSortKeyChange?: (key: CommentSortKey) => void;
  onCommentDeleted?: (id: string) => void;
}

type SortAnchor = {
  x: number;
  top: number;
  bottom: number;
  viewportTop: number;
  viewportBottom: number;
};

function sortMenuPosition(anchor: SortAnchor, menuHeight: number) {
  const below = Math.max(0, anchor.viewportBottom - anchor.bottom - 8);
  const above = Math.max(0, anchor.top - anchor.viewportTop - 8);
  const openUp = below < menuHeight && above > below;
  const maxHeight = openUp ? above : below;
  return {
    top: openUp ? anchor.top - 4 : anchor.bottom + 4,
    transform: openUp ? [{ translateY: "-100%" as const }] : undefined,
    maxHeight,
  };
}

type ArticleCommentListLabelProps = {
  viewportRef?: RefObject<ScrollView | null>;
  sortKey: CommentSortKey;
  onSortKeyChange: (key: CommentSortKey) => void;
  onLayout?: (event: LayoutChangeEvent) => void;
};

export function ArticleCommentListLabel({
  sortKey,
  onSortKeyChange,
  onLayout,
  viewportRef,
}: ArticleCommentListLabelProps) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const buttonHeight = useRef(0);
  const [anchor, setAnchor] = useState<SortAnchor | null>(null);
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const rowHeight = Math.max(38, Math.ceil(18 * fontScale) + 20);
  const menuHeight = rowHeight * SORT_OPTIONS.length + 9;
  const showSortPicker = anchor !== null;
  const closePicker = () => setAnchor(null);

  useEffect(() => {
    if (!showSortPicker) return;
    const subscription = Dimensions.addEventListener("change", () => setAnchor(null));
    return () => subscription.remove();
  }, [showSortPicker]);

  const openPicker = ({ nativeEvent }: GestureResponderEvent) => {
    // 用同一次触摸的页面坐标和按钮内坐标定位，避开窗口偏移和吸顶变换。
    const { pageX, pageY, locationX, locationY } = nativeEvent;
    const top = pageY - locationY;
    const show = (viewportTop: number, viewportBottom: number) => {
      setAnchor({
        x: pageX - locationX,
        top,
        bottom: top + buttonHeight.current,
        viewportTop,
        viewportBottom,
      });
    };
    const viewport = viewportRef?.current?.getNativeScrollRef();
    if (viewport) {
      viewport.measure((_, __, _width, h, _pageX, y) => {
        show(Math.max(insets.top, y), Math.min(height - insets.bottom, y + h));
      });
    } else {
      show(insets.top, height - insets.bottom);
    }
  };

  const [sortIndicatorAnim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.timing(sortIndicatorAnim, {
      toValue: showSortPicker ? 1 : 0,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [showSortPicker, sortIndicatorAnim]);

  const handleSortSelect = (key: CommentSortKey) => {
    closePicker();
    if (key === sortKey) return;
    onSortKeyChange(key);
  };

  const currentSortLabel = t(
    sortKey === "all"
      ? "commentList.sortOptions.all"
      : `commentList.sortOptions.${sortKey}`,
  );

  const sortIndicatorStyle = {
    transform: [
      {
        rotate: sortIndicatorAnim.interpolate({
          inputRange: [0, 1],
          outputRange: ["0deg", "180deg"],
        }),
      },
    ],
  };

  return (
    <View
      onLayout={onLayout}
      style={[
        styles.sortBar,
        {
          backgroundColor: theme.card,
          borderBottomColor: theme.border,
        },
      ]}
    >
      <Pressable
        style={styles.sortBtn}
        onLayout={(event) => { buttonHeight.current = event.nativeEvent.layout.height; }}
        accessibilityRole="button"
        accessibilityState={{ expanded: showSortPicker }}
        onPress={openPicker}
      >
        <ThemedText pointerEvents="none" size={14} fontWeight={500} color={theme.foreground}>
          {currentSortLabel}
        </ThemedText>
        <Animated.View pointerEvents="none" style={sortIndicatorStyle}>
          <HugeIcon icon={ArrowDown01Icon} size={16} color={theme.secondary} />
        </Animated.View>
      </Pressable>

      {showSortPicker && (
        <Modal
          transparent
          statusBarTranslucent
          navigationBarTranslucent
          onRequestClose={closePicker}
        >
          <Pressable style={StyleSheet.absoluteFill} onPress={closePicker} />
          <View
            style={[
              styles.sortPicker,
              sortMenuPosition(anchor, menuHeight),
              {
                left: Math.max(insets.left + 4, anchor.x - 4),
                maxWidth: width - anchor.x - insets.right - 8,
                backgroundColor: theme.card,
                borderColor: theme.border,
              },
            ]}
          >
            <ScrollView bounces={false}>
              {SORT_OPTIONS.map((opt) => (
                <Pressable
                  key={opt.key}
                  style={[
                    styles.sortOption,
                    { height: rowHeight },
                    sortKey === opt.key && {
                      backgroundColor: theme.primary + "15",
                    },
                  ]}
                  onPress={() => handleSortSelect(opt.key)}
                >
                  <ThemedText
                    numberOfLines={1}
                    size={12}
                    color={sortKey === opt.key ? theme.primary : theme.text}
                    fontWeight={sortKey === opt.key ? "600" : "400"}
                  >
                    {t(opt.labelKey)}
                  </ThemedText>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </Modal>
      )}
    </View>
  );
}

export default function ArticleCommentList({
  articleId,
  articleAuthorId,
  refreshSignal = 0,
  onReady,
  hideHeader = false,
  sortKey: controlledSortKey,
  onSortKeyChange,
  onCommentDeleted,
}: Props) {
  const { t } = useTranslation();

  const [comments, setComments] = useState<
    DtoCommentDto[]
  >([]);
  const [currentPage, setCurrentPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [internalSortKey, setInternalSortKey] = useState<CommentSortKey>("all");
  const sortKey = controlledSortKey ?? internalSortKey;

  const loadingRef = useRef(false);
  const hasNotifiedReady = useRef(false);
  const hasInitializedRef = useRef(false);
  const hasHandledRefreshSignalRef = useRef(false);
  const pageSize = 10;

  const fetchComments = useCallback(
    async (
      pageToLoad: number,
      isRefresh: boolean,
      currentSort: CommentSortKey,
      options?: {
        showLoadingState?: boolean;
      },
    ) => {
      if (loadingRef.current && !isRefresh) return;
      loadingRef.current = true;
      const showLoadingState = options?.showLoadingState ?? true;

      if (showLoadingState) {
        setLoading(true);
      }
      setError(null);

      try {
        const { data: res } = await api.commentControllerFindAll({
          id: articleId,
          page: pageToLoad,
          limit: pageSize,
          sortBy: sortByParam(currentSort),
        });
        const newData = res.data?.list || [];
        const total = res.data?.meta?.total || 0;
        let nextCount = newData.length;

        if (isRefresh) {
          setComments(newData);
          setCurrentPage(pageToLoad);
        } else {
          setComments((prev) => {
            const existingIds = new Set(prev.map((c) => c.id));
            const unique = newData.filter(
              (item: DtoCommentDto) =>
                !existingIds.has(item.id),
            );
            nextCount = prev.length + unique.length;
            return [...prev, ...unique];
          });
          setCurrentPage(pageToLoad);
        }
        setHasMore(nextCount < total);
      } catch (e) {
        console.error("Failed to fetch comments:", e);
        setError(t("commentList.loadFailed"));
      } finally {
        loadingRef.current = false;
        if (showLoadingState) {
          setLoading(false);
        }
        hasInitializedRef.current = true;
        if (!hasNotifiedReady.current) {
          hasNotifiedReady.current = true;
          onReady?.();
        }
      }
    },
    [articleId, pageSize, t, onReady],
  );

  useEffect(() => {
    const task = setTimeout(() => {
      hasNotifiedReady.current = false;
      setComments([]);
      setCurrentPage(0);
      setHasMore(true);
      setLoading(true);
      fetchComments(1, true, sortKey, { showLoadingState: true });
    }, 0);
    return () => clearTimeout(task);
  }, [articleId, fetchComments, sortKey]);

  useEffect(() => {
    if (!hasHandledRefreshSignalRef.current) {
      hasHandledRefreshSignalRef.current = true;
      return;
    }

    fetchComments(1, true, sortKey, { showLoadingState: false });
  }, [fetchComments, refreshSignal, sortKey]);

  const handleLoadMore = () => {
    if (!loading && hasMore && !loadingRef.current) {
      fetchComments(currentPage + 1, false, sortKey);
    }
  };

  const handleSortKeyChange = (key: CommentSortKey) => {
    if (onSortKeyChange) {
      onSortKeyChange(key);
      return;
    }
    setInternalSortKey(key);
  };

  const handleCommentDeleted = useCallback(
    (id: string) => {
      setComments((prev) =>
        prev.filter((comment) => String(comment.id) !== String(id)),
      );
      onCommentDeleted?.(id);
    },
    [onCommentDeleted],
  );

  const renderItem: ListRenderItem<
    DtoCommentDto
  > = ({ item }) => (
    <CommentItem
      data={item}
      articleId={articleId}
      articleAuthorId={articleAuthorId}
      onDeleted={handleCommentDeleted}
    />
  );

  const renderEmpty = useCallback(
    () => (
      <CommentListEmptyState
        loading={loading}
        initialized={hasInitializedRef.current}
        error={error}
        onRetry={() => fetchComments(1, true, sortKey)}
        skeleton={<CommentListSkeleton />}
      />
    ),
    [error, fetchComments, loading, sortKey],
  );

  const renderFooter = useCallback(
    () => (
      <CommentListFooterState
        hasItems={comments.length > 0}
        loading={loading}
        hasMore={hasMore}
      />
    ),
    [comments.length, hasMore, loading],
  );

  return (
    <View style={styles.wrapper}>
      {!hideHeader && (
        <ArticleCommentListLabel
          sortKey={sortKey}
          onSortKeyChange={handleSortKeyChange}
        />
      )}
      <FlatList
        data={comments}
        renderItem={renderItem}
        keyExtractor={(item) => String(item.id)}
        ListEmptyComponent={renderEmpty}
        ListFooterComponent={renderFooter}
        onEndReached={handleLoadMore}
        onEndReachedThreshold={1}
        scrollEnabled={false}
        nestedScrollEnabled
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginTop: 10,
    overflow: "visible",
  },
  sortBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,

    position: "relative",
    zIndex: 10,
  },
  sortBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 6,
  },
  sortPicker: {
    position: "absolute",
    minWidth: 112,
    borderRadius: 12,
    borderWidth: 0.5,
    paddingHorizontal: 4,
    paddingVertical: 4,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 16,
    elevation: 16,
    zIndex: 9999,
  },
  sortOption: {
    paddingHorizontal: 16,
    justifyContent: "center",
    borderRadius: 8,
  },
  emptyContainer: {
    paddingVertical: 40,
    alignItems: "center",
    gap: 12,
  },
});
