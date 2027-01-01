import { api } from "@/api";
import type { DtoCollectionDto } from "@/api/generated";
import ThemedText from "@/components/ui/ThemedText";
import { useSheetBackHandler } from "@/hooks/useSheetBackHandler";
import { useTheme } from "@/hooks/useTheme";
import { useToast } from "@/hooks/useToast";
import { getApiErrorMessage } from "@/lib/apiMessage";
import { getImageUrl } from "@/lib/image";
import { useAuthStore } from "@/store/authStore";
import {
  BottomSheetBackdrop,
  BottomSheetModal,
  BottomSheetScrollView,
  BottomSheetView,
} from "@gorhom/bottom-sheet";
import { Image } from "expo-image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";

export type CollectionActionMode = "add" | "remove";

type Props = {
  articleId?: string;
  mode: CollectionActionMode;
  visible?: boolean;
  onClose?: () => void;
  onDone?: () => void;
};

const HANDLE_HEIGHT = 28;
const SHEET_HEIGHT_RATIO = 0.55;

/** 加入 / 移出合集的选择面板：加入列出自己的全部合集，移出只列出已收录这篇的合集。 */
function CollectionActionSheet({ articleId, mode, visible = true, onClose, onDone }: Props) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const { showToast } = useToast();
  const viewerId = useAuthStore((s) => s.profile?.id ?? s.user?.id);
  const { height: windowHeight } = useWindowDimensions();
  // 面板高度写死：列表条数变化只让内容滚动，不把整个面板顶上顶下
  const sheetHeight = useMemo(
    () => Math.max(320, Math.round(windowHeight * SHEET_HEIGHT_RATIO)),
    [windowHeight],
  );
  const sheetContentHeight = Math.max(280, sheetHeight - HANDLE_HEIGHT);
  const snapPoints = useMemo(() => [sheetHeight], [sheetHeight]);
  const sheetRef = useRef<BottomSheetModal>(null);
  const sheetBack = useSheetBackHandler(sheetRef);
  const [collections, setCollections] = useState<DtoCollectionDto[]>([]);
  const [loading, setLoading] = useState(() => !!articleId);
  const [failed, setFailed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (visible) sheetRef.current?.present();
    else sheetRef.current?.dismiss();
  }, [visible]);

  useEffect(() => {
    let active = true;
    if (!articleId || !viewerId) return;
    void (async () => {
      try {
        const [{ data: owned }, { data: info }] = await Promise.all([
          api.collectionControllerFindAll({ userId: String(viewerId), page: 1, limit: 100 }),
          api.collectionControllerArticleCollectionInfo({ articleId }),
        ]);
        if (!active) return;
        const contained = new Set(
          (info.data?.collections ?? []).map((item) => String(item.id)),
        );
        const list = owned.data?.list ?? [];
        setCollections(
          list.filter((item) => {
            const inCollection = contained.has(String(item.id));
            return mode === "add" ? !inCollection : inCollection;
          }),
        );
      } catch {
        if (active) setFailed(true);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [articleId, mode, viewerId]);

  const handlePick = useCallback(async (collection: DtoCollectionDto) => {
    if (!articleId || !collection.id || busyId) return;
    setBusyId(collection.id);
    try {
      if (mode === "add") {
        await api.collectionControllerAddArticle({ id: collection.id, articleId });
      } else {
        await api.collectionControllerRemoveArticle({ id: collection.id, articleId });
      }
      // 成功后留在面板里，允许连续加入 / 移出多个合集
      const pickedId = String(collection.id);
      setCollections((prev) => prev.filter((item) => String(item.id) !== pickedId));
      onDone?.();
    } catch (error) {
      const message = getApiErrorMessage(
        error,
        t(mode === "add" ? "collectionPage.addArticleFailed" : "collectionPage.removeArticleFailed"),
      );
      if (message) showToast(message);
    } finally {
      setBusyId(null);
    }
  }, [articleId, busyId, mode, onDone, showToast, t]);

  const renderBackdrop = useCallback(
    (props: React.ComponentProps<typeof BottomSheetBackdrop>) => (
      <BottomSheetBackdrop {...props} appearsOnIndex={0} disappearsOnIndex={-1} opacity={0.5} pressBehavior="close" />
    ),
    [],
  );

  return (
    <BottomSheetModal
      ref={sheetRef}
      snapPoints={snapPoints}
      enableDynamicSizing={false}
      enablePanDownToClose
      onAnimate={sheetBack.onAnimate}
      backdropComponent={renderBackdrop}
      onDismiss={onClose}
      backgroundStyle={[styles.sheet, { backgroundColor: theme.card }]}
    >
      <BottomSheetView style={[styles.content, { height: sheetContentHeight }]}>
        <ThemedText size={15} fontWeight="600" style={styles.title}>
          {t(mode === "add" ? "collectionPage.addToCollection" : "collectionPage.removeFromCollection")}
        </ThemedText>
        <BottomSheetScrollView style={styles.list} contentContainerStyle={styles.listContent}>
          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator color={theme.primary} />
            </View>
          ) : failed ? (
            <View style={styles.center}>
              <ThemedText size={13} color={theme.secondary}>{t("collectionPage.loadFailed")}</ThemedText>
            </View>
          ) : collections.length === 0 ? (
            <View style={styles.center}>
              <ThemedText size={13} color={theme.secondary}>
                {t(mode === "add" ? "collectionPage.noAvailableCollection" : "collectionPage.noRelatedCollection")}
              </ThemedText>
            </View>
          ) : (
            collections.map((item) => {
              const avatar = getImageUrl(item.avatar, "large") || getImageUrl(item.cover, "small");
              return (
                <Pressable
                  key={String(item.id)}
                  disabled={!!busyId}
                  onPress={() => void handlePick(item)}
                  style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.secondaryBackground }]}
                >
                  {avatar ? (
                    <Image source={{ uri: avatar }} contentFit="cover" style={styles.avatar} />
                  ) : (
                    <View style={[styles.avatar, { backgroundColor: theme.muted }]} />
                  )}
                  <ThemedText size={14} numberOfLines={1}>{item.name || t("collectionPage.untitled")}</ThemedText>
                </Pressable>
              );
            })
          )}
        </BottomSheetScrollView>
      </BottomSheetView>
    </BottomSheetModal>
  );
}

export default CollectionActionSheet;

const styles = StyleSheet.create({
  sheet: { borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  content: { paddingHorizontal: 16 },
  title: { paddingVertical: 14, textAlign: "center" },
  list: { flex: 1, minHeight: 0 },
  listContent: { flexGrow: 1, paddingBottom: 12 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  avatar: { width: 40, height: 40, borderRadius: 8 },
});
