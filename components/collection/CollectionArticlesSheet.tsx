import { api } from "@/api";
import type { DtoArticleCollectionDto, DtoCollectionItemDto } from "@/api/generated";
import AsyncImage from "@/components/ui/AsyncImage";
import ThemedText from "@/components/ui/ThemedText";
import { useSheetBackHandler } from "@/hooks/useSheetBackHandler";
import { useTheme } from "@/hooks/useTheme";
import { getCoverUrl, getImageUrl } from "@/lib/image";
import { formatRelativeTime } from "@/lib/time";
import {
  BottomSheetBackdrop,
  BottomSheetFlatList,
  BottomSheetModal,
  BottomSheetView,
} from "@gorhom/bottom-sheet";
import { router } from "expo-router";
import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";

export interface CollectionArticlesSheetRef {
  present(collection: DtoArticleCollectionDto): void;
  dismiss(): void;
}

interface CollectionArticlesSheetProps {
  /** 从文章进入，列表里要把这篇标出来，点它不跳转 */
  currentArticleId?: string;
}

const LIMIT = 20;
const HANDLE_HEIGHT = 28;
const SHEET_HEIGHT_RATIO = 0.5;
const SHEET_RADIUS = 20;

function SheetHandle() {
  const { theme } = useTheme();
  return (
    <View
      style={[
        styles.handleContainer,
        { backgroundColor: theme.card, borderTopLeftRadius: SHEET_RADIUS, borderTopRightRadius: SHEET_RADIUS },
      ]}
    >
      <View style={[styles.sheetHandle, { backgroundColor: theme.border }]} />
    </View>
  );
}

const CollectionArticlesSheet = forwardRef<
  CollectionArticlesSheetRef,
  CollectionArticlesSheetProps
>(function CollectionArticlesSheet({ currentArticleId }, ref) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const { height: windowHeight } = useWindowDimensions();
  // 面板高度写死：文章条数变化只让列表自己滚，不把面板顶上顶下
  const sheetHeight = useMemo(
    () => Math.max(360, Math.round(windowHeight * SHEET_HEIGHT_RATIO)),
    [windowHeight],
  );
  const sheetContentHeight = Math.max(260, sheetHeight - HANDLE_HEIGHT);
  const snapPoints = useMemo(() => [sheetHeight], [sheetHeight]);
  const sheetRef = useRef<BottomSheetModal>(null);
  const sheetBack = useSheetBackHandler(sheetRef);

  const [collection, setCollection] = useState<DtoArticleCollectionDto | null>(null);
  const [items, setItems] = useState<DtoCollectionItemDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  // 翻页状态放 ref：onEndReached 会在同一帧里连着触发好几次，用 state 判会重复请求
  const paging = useRef({ generation: 0, page: 0, loading: false });

  const loadPage = useCallback(
    async (id: string, generation: number, page: number) => {
      const state = paging.current;
      if (state.loading) return;
      state.loading = true;
      setLoading(true);
      try {
        const { data: res } = await api.collectionControllerFindItems({
          id,
          page,
          limit: LIMIT,
        });
        if (state.generation !== generation) return;
        const rows = res.data?.list ?? [];
        setItems((prev) =>
          page === 1
            ? rows
            : [
                ...prev,
                ...rows.filter(
                  (row) => !prev.some((item) => String(item.id) === String(row.id)),
                ),
              ],
        );
        const totalPages = res.data?.meta?.total_pages;
        const nextHasMore =
          totalPages != null ? page < totalPages : rows.length >= LIMIT;
        state.page = page;
        setHasMore(nextHasMore);
        setFailed(false);
      } catch {
        if (state.generation === generation) setFailed(true);
      } finally {
        if (state.generation === generation) {
          state.loading = false;
          setLoading(false);
        }
      }
    },
    [],
  );

  const open = useCallback(
    (next: DtoArticleCollectionDto) => {
      setCollection(next);
      // 换合集要作废上一次的翻页结果，否则旧合集的数据会被追加进来
      paging.current = { generation: paging.current.generation + 1, page: 0, loading: false };
      setItems([]);
      setHasMore(true);
      setFailed(false);
      setLoading(true);
      sheetRef.current?.present();
      if (next.id) void loadPage(String(next.id), paging.current.generation, 1);
    },
    [loadPage],
  );

  useImperativeHandle(
    ref,
    () => ({
      present: (next) => open(next),
      dismiss: () => sheetRef.current?.dismiss(),
    }),
    [open],
  );

  const handleLoadMore = useCallback(() => {
    const state = paging.current;
    if (!collection?.id || state.loading || !hasMore || failed) return;
    void loadPage(String(collection.id), state.generation, state.page + 1);
  }, [collection, failed, hasMore, loadPage]);

  const handleRetry = useCallback(() => {
    if (!collection?.id) return;
    setLoading(true);
    void loadPage(String(collection.id), paging.current.generation, 1);
  }, [collection, loadPage]);

  const openArticle = useCallback(
    (item: DtoCollectionItemDto) => {
      const articleId = item.article?.id ?? item.article_id;
      if (!articleId) return;
      // 就是当前这篇：只关面板，别再压一层同样的页面
      if (String(articleId) === String(currentArticleId)) {
        sheetRef.current?.dismiss();
        return;
      }
      sheetRef.current?.dismiss();
      router.push(
        { pathname: "/article/[id]", params: { id: String(articleId) } },
        { dangerouslySingular: true },
      );
    },
    [currentArticleId],
  );

  const openDetail = useCallback(() => {
    if (!collection?.id) return;
    sheetRef.current?.dismiss();
    router.push({
      pathname: "/collection/[id]",
      params: {
        id: String(collection.id),
        data: JSON.stringify({
          id: collection.id,
          name: collection.name,
          description: collection.description,
          avatar: collection.avatar,
          cover: collection.cover,
          is_public: collection.is_public,
          item_count: collection.item_count,
          views: collection.views,
          updated_at: collection.updated_at,
        }),
      },
    });
  }, [collection]);

  const renderBackdrop = useCallback(
    (props: React.ComponentProps<typeof BottomSheetBackdrop>) => (
      <BottomSheetBackdrop
        {...props}
        appearsOnIndex={0}
        disappearsOnIndex={-1}
        opacity={0.5}
        pressBehavior="close"
      />
    ),
    [],
  );

  const avatar = getImageUrl(collection?.avatar, "large") ?? getImageUrl(collection?.cover, "small");

  return (
    <BottomSheetModal
      ref={sheetRef}
      snapPoints={snapPoints}
      enableDynamicSizing={false}
      enablePanDownToClose
      handleComponent={SheetHandle}
      onAnimate={sheetBack.onAnimate}
      backdropComponent={renderBackdrop}
      backgroundStyle={[styles.sheet, { backgroundColor: theme.card }]}
    >
      <BottomSheetView
        style={{
          height: sheetContentHeight,
          backgroundColor: theme.card,
          overflow: "hidden",
        }}
      >
        {/* 头部固定不滚：标题 / 统计放滚动区外，列表只负责滚自己 */}
        <View style={[styles.header, { borderBottomColor: theme.border }]}>
          <View style={[styles.avatar, { backgroundColor: theme.muted }]}>
            {!!avatar && (
              <AsyncImage
                source={{ uri: avatar }}
                style={styles.fullSize}
                contentFit="cover"
                transition={0}
                cachePolicy="memory-disk"
              />
            )}
          </View>
          <View style={styles.headerText}>
            <ThemedText size={14} fontWeight="600" numberOfLines={1}>
              {collection?.name || t("collectionPage.untitled")}
            </ThemedText>
            <ThemedText size={11} color={theme.secondary} numberOfLines={1}>
              {t("collectionPage.itemCount", { count: collection?.item_count ?? 0 })}
            </ThemedText>
          </View>
          <Pressable
            onPress={openDetail}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t("collectionPage.viewCollection")}
          >
            <ThemedText size={12} color={theme.primary}>
              {t("collectionPage.viewCollection")}
            </ThemedText>
          </Pressable>
        </View>

        <BottomSheetFlatList
          style={styles.list}
          data={items}
          keyExtractor={(item, index) => String(item.id ?? index)}
          contentContainerStyle={styles.listContent}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.4}
          renderItem={({ item, index }) => {
            const article = item.article;
            // 没封面时后端下发的是全空串的图片对象，解析不出地址就整个不铺图，只留底色
            const cover = getCoverUrl(article?.cover, article?.images, "small");
            const isCurrent =
              String(article?.id ?? item.article_id) === String(currentArticleId);
            // 序号按列表顺序数，和详情里 current.index 同一口径（1-based）
            const order = index + 1;
            return (
              <Pressable
                onPress={() => openArticle(item)}
                style={({ pressed }) => [
                  styles.row,
                  pressed && { backgroundColor: theme.secondaryBackground },
                ]}
              >
                <ThemedText
                  size={12}
                  color={isCurrent ? theme.primary : theme.secondary}
                  style={styles.order}
                >
                  {String(order).padStart(2, "0")}
                </ThemedText>
                <View style={[styles.cover, { backgroundColor: theme.muted }]}>
                  {!!cover && (
                    <AsyncImage
                      source={{ uri: cover }}
                      style={styles.fullSize}
                      contentFit="cover"
                      transition={0}
                      cachePolicy="memory-disk"
                    />
                  )}
                </View>
                <View style={styles.rowText}>
                  <ThemedText
                    size={13}
                    color={isCurrent ? theme.primary : undefined}
                    numberOfLines={2}
                  >
                    {article?.title || t("collectionPage.untitledArticle")}
                  </ThemedText>
                  <View style={styles.metaRow}>
                    {isCurrent ? (
                      <ThemedText size={11} color={theme.primary}>
                        {t("collectionPage.reading")}
                      </ThemedText>
                    ) : (
                      <ThemedText size={11} color={theme.secondary}>
                        {formatRelativeTime(article?.created_at, t)}
                      </ThemedText>
                    )}
                  </View>
                </View>
              </Pressable>
            );
          }}
          ListEmptyComponent={
            <View style={styles.center}>
              {loading ? (
                <ActivityIndicator color={theme.primary} />
              ) : (
                <>
                  <ThemedText size={13} color={theme.secondary}>
                    {failed ? t("collectionPage.loadFailed") : t("collectionPage.emptyItems")}
                  </ThemedText>
                  {failed && (
                    <Pressable onPress={handleRetry} hitSlop={8}>
                      <ThemedText size={13} color={theme.primary}>
                        {t("collectionPage.retry")}
                      </ThemedText>
                    </Pressable>
                  )}
                </>
              )}
            </View>
          }
          ListFooterComponent={
            items.length > 0 && loading ? (
              <ActivityIndicator color={theme.primary} style={styles.footer} />
            ) : null
          }
        />
      </BottomSheetView>
    </BottomSheetModal>
  );
});

export default CollectionArticlesSheet;

const styles = StyleSheet.create({
  // 和全站 BottomSheet 一致：顶部 20 圆角 + 上投影，缺了投影在暗色主题下会和背景糊在一起
  sheet: {
    borderTopLeftRadius: SHEET_RADIUS,
    borderTopRightRadius: SHEET_RADIUS,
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
    borderTopLeftRadius: SHEET_RADIUS,
    borderTopRightRadius: SHEET_RADIUS,
  },
  sheetHandle: { width: 36, height: 4, borderRadius: 2 },
  fullSize: { width: "100%", height: "100%" },

  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  avatar: { width: 32, height: 32, borderRadius: 6, overflow: "hidden" },
  headerText: { flex: 1, gap: 2 },

  list: { flex: 1, minHeight: 0 },
  listContent: { paddingHorizontal: 16, paddingVertical: 6, flexGrow: 1 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderRadius: 6,
  },
  order: { width: 20, textAlign: "center" },
  cover: { width: 52, height: 38, borderRadius: 6, overflow: "hidden" },
  rowText: { flex: 1, gap: 4 },
  metaRow: { flexDirection: "row", alignItems: "center" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 40 },
  footer: { paddingVertical: 16 },
});
