import { useOpenDetail } from "@/hooks/useOpenDetail";
import { api } from "@/api";
import ImageCropperSheet, { type ImageCropperSheetRef } from "@/components/media/ImageCropperSheet";
import { uploadAvatarImage } from "@/lib/uploadImage";
import { KeyboardAwareScrollView, KeyboardController } from "react-native-keyboard-controller";
import type { DtoArticleDto, DtoCollectionDto, DtoPageMeta } from "@/api/generated";
import ArticleCard from "@/components/article/ArticleCard";
import ArticleCardSkeletonList from "@/components/article/ArticleCardSkeleton";
import AsyncImage from "@/components/ui/AsyncImage";
import CommentCardSkeletonList from "@/components/profile/CommentCardSkeleton";
import { ListFooterLoadingComponent } from "@/components/ui/Loading";
import Button from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import ThemedText from "@/components/ui/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { getApiErrorMessage } from "@/lib/apiMessage";
import { toast } from "@/hooks/useToast";
import { getImageUrl } from "@/lib/image";
import { formatDateYMD } from "@/lib/time";
import { useAuthStore } from "@/store/authStore";
import { toArticleCardData } from "@/types/article";
import { router, useFocusEffect, useNavigation, Stack } from "expo-router";
import { Image } from "expo-image";
import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, Pressable, RefreshControl, StyleSheet, TextInput, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const LIMIT = 20;
type Page<T> = { list: T[]; meta?: DtoPageMeta };

function usePages<T extends { id?: string }>(fetchPage: (page: number) => Promise<Page<T>>, refreshSignal: number) {
  const [items, setItems] = useState<T[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const state = useRef({ generation: 0, loading: false, page: 1, hasMore: true });
  const load = useCallback(async (reset = false, pull = false) => {
    const current = state.current;
    if (!reset && (current.loading || !current.hasMore)) return;
    if (reset) {
      current.generation += 1;
      current.page = 1;
      current.hasMore = true;
      setRefreshing(pull);
      if (!pull) {
        setInitialLoading(true);
        setItems([]);
      }
    }
    const generation = current.generation;
    const page = current.page;
    current.loading = true;
    setLoading(true);
    setFailed(false);
    try {
      const result = await fetchPage(page);
      if (generation !== current.generation) return;
      setItems((previous) => {
        const combined = reset ? result.list : [...previous, ...result.list];
        return [...new Map(combined.filter((item) => item.id).map((item) => [item.id, item])).values()];
      });
      current.page = page + 1;
      current.hasMore = result.meta?.total_pages != null
        ? page < result.meta.total_pages
        : result.list.length >= LIMIT;
      setHasMore(current.hasMore);
    } catch (error) {
      if (generation !== current.generation) return;
      console.error("CollectionsTab load:", error);
      setFailed(true);
    } finally {
      if (generation === current.generation) {
        current.loading = false;
        setLoading(false);
        setInitialLoading(false);
        setRefreshing(false);
      }
    }
  }, [fetchPage]);
  useEffect(() => {
    const current = state.current;
    const task = setTimeout(() => void load(true), 0);
    return () => {
      clearTimeout(task);
      current.generation += 1;
    };
  }, [load, refreshSignal]);
  return { items, initialLoading, refreshing, loading, failed, hasMore, load };
}

function ListMessage({ failed, retry }: { failed: boolean; retry: () => void }) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  return <View style={styles.message}>
    <ThemedText color={theme.secondary}>{t(failed ? "collectionPage.loadFailed" : "noContent")}</ThemedText>
    {failed && <Pressable onPress={retry} style={styles.retry}><ThemedText color={theme.primary}>{t("collectionPage.retry")}</ThemedText></Pressable>}
  </View>;
}

export function CollectionArticleList({ collection, header, onScroll }: { collection: DtoCollectionDto; header?: ReactElement; onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void }) {
  const { theme } = useTheme();
  const fetchPage = useCallback(async (page: number) => {
    const { data: res } = await api.collectionControllerFindItems({ id: collection.id!, page, limit: LIMIT });
    return { list: (res.data?.list ?? []).flatMap((item) => item.article?.id ? [item.article] : []), meta: res.data?.meta };
  }, [collection.id]);
  const list = usePages<DtoArticleDto>(fetchPage, 0);
  const loadArticlePages = list.load;
  const reloadArticles = useCallback(() => { void loadArticlePages(true); }, [loadArticlePages]);
  return <FlatList
    style={styles.flex}
    data={list.initialLoading ? [] : list.items}
    keyExtractor={(item) => item.id!}
    ListHeaderComponent={header}
    onScroll={onScroll}
    scrollEventThrottle={16}
    renderItem={({ item, index }) => <ArticleCard data={toArticleCardData(item)} isLast={index === list.items.length - 1} collectionId={collection.id} onCollectionChanged={reloadArticles} />}
    refreshControl={<RefreshControl refreshing={list.refreshing} onRefresh={() => void list.load(true, true)} tintColor={theme.primary} colors={[theme.primary]} />}
    contentContainerStyle={{ flexGrow: 1 }}
    onEndReached={() => { if (!list.failed) void list.load(); }}
    onEndReachedThreshold={0.5}
    ListEmptyComponent={list.initialLoading ? <ArticleCardSkeletonList count={5} /> : <ListMessage failed={list.failed} retry={() => void list.load(true)} />}
    ListFooterComponent={!list.initialLoading && list.items.length > 0 ? list.failed ? <ListMessage failed retry={() => void list.load()} /> : <ListFooterLoadingComponent loading={list.loading} hasMore={list.hasMore} /> : null}
  />;
}

type Props = {
  userId?: string;
  refreshSignal?: number;
  onContentScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
};

export function CollectionForm({ onClose, onCreated, savingRef, collection }: { onClose: () => void; onCreated: () => void; savingRef: { current: boolean }; collection?: DtoCollectionDto }) {
  const { theme, colors } = useTheme();
  const { t } = useTranslation();
  const [name, setName] = useState(collection?.name ?? "");
  const [description, setDescription] = useState(collection?.description ?? "");
  const [nameFocused, setNameFocused] = useState(false);
  const [descriptionFocused, setDescriptionFocused] = useState(false);
  const [isPublic, setIsPublic] = useState(collection?.is_public ?? true);
  const [saving, setSaving] = useState(false);
  const navigation = useNavigation();
  useEffect(() => navigation.addListener("beforeRemove", (event) => {
    if (savingRef.current) event.preventDefault();
  }), [navigation, savingRef]);
  const [avatar, setAvatar] = useState(getImageUrl(collection?.avatar, "large") ?? "");
  const [cover, setCover] = useState(getImageUrl(collection?.cover, "large") ?? "");
  const uploadedImages = useRef(new Map<string, string>());
  const avatarCropperRef = useRef<ImageCropperSheetRef>(null);
  const coverCropperRef = useRef<ImageCropperSheetRef>(null);
  const openCropper = async (kind: "avatar" | "cover") => {
    if (savingRef.current) return;
    await KeyboardController.dismiss();
    if (savingRef.current) return;
    (kind === "avatar" ? avatarCropperRef : coverCropperRef).current?.present();
  };
  const uploadImage = async (uri: string) => {
    if (!uri) return undefined;
    if (/^https?:\/\//i.test(uri)) return undefined;
    const cached = uploadedImages.current.get(uri);
    if (cached) return cached;
    const url = await uploadAvatarImage(uri);
    uploadedImages.current.set(uri, url);
    return url;
  };
  const submit = async () => {
    if (savingRef.current) return;
    if (!name.trim()) {
      toast.show(t("collectionPage.nameRequired"));
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const avatarUrl = await uploadImage(avatar);
      const coverUrl = await uploadImage(cover);
      const body = {
        name: name.trim(), description: description.trim(), is_public: isPublic,
        avatar: avatarUrl, cover: coverUrl,
      };
      if (collection?.id) {
        await api.collectionControllerUpdate({ id: collection.id, dtoUpdateCollectionRequest: body });
      } else {
        await api.collectionControllerCreate({ dtoCreateCollectionRequest: body });
      }
      savingRef.current = false;
      onCreated();
    } catch (error) {
      const message = getApiErrorMessage(error, t(collection ? "collectionPage.saveFailed" : "collectionPage.createFailed"));
      if (message) toast.show(message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  return <SafeAreaView edges={["bottom"]} style={[styles.flex, { backgroundColor: theme.card }]}>
    <Stack.Screen options={{
      headerShown: true,
      title: t(collection ? "collectionPage.edit" : "collectionPage.add"),
      headerRight: () => <Button variant="ghost" size="sm" loading={saving} disabled={saving || !name.trim()} onPress={() => void submit()} label={t(collection ? "collectionPage.save" : "collectionPage.create")} />,
    }} />
    <View style={styles.flex}>
      <KeyboardAwareScrollView style={styles.flex} contentContainerStyle={styles.form} bottomOffset={120} keyboardShouldPersistTaps="handled">
        <View>
          <ThemedText size={13} color={theme.secondary} style={styles.fieldLabel}>{t("collectionPage.avatar")}</ThemedText>
          <Pressable disabled={saving} onPress={() => void openCropper("avatar")} accessibilityRole="button" accessibilityLabel={t("collectionPage.avatar")}
            style={[styles.avatarPicker, { backgroundColor: theme.muted, borderColor: theme.border }]}>
            {avatar ? <Image source={{ uri: avatar }} style={styles.mediaImage} contentFit="cover" /> : <ThemedText size={13} color={theme.secondary}>{t("collectionPage.selectImage")}</ThemedText>}
          </Pressable>
        </View>
        <View>
          <ThemedText size={13} color={theme.secondary} style={styles.fieldLabel}>{t("collectionPage.cover")}</ThemedText>
          <Pressable disabled={saving} onPress={() => void openCropper("cover")} accessibilityRole="button" accessibilityLabel={t("collectionPage.cover")}
            style={[styles.coverPicker, { backgroundColor: theme.muted, borderColor: theme.border }]}>
            {cover ? <Image source={{ uri: cover }} style={styles.mediaImage} contentFit="cover" /> : <ThemedText size={13} color={theme.secondary}>{t("collectionPage.selectImage")}</ThemedText>}
          </Pressable>
        </View>
        <View>
          <ThemedText size={13} color={theme.secondary} style={styles.fieldLabel}>{t("collectionPage.name")}</ThemedText>
          <TextInput autoFocus editable={!saving} value={name} onChangeText={setName}
            onFocus={() => setNameFocused(true)} onBlur={() => setNameFocused(false)}
            placeholder={t("collectionPage.namePlaceholder")} placeholderTextColor={theme.secondary}
            cursorColor={colors.primary} selectionColor={colors.primary}
            style={[styles.nameInput, { color: theme.foreground, borderColor: nameFocused ? colors.primary : theme.border }]} />
        </View>
        <View>
          <ThemedText size={13} color={theme.secondary} style={styles.fieldLabel}>{t("collectionPage.description")}</ThemedText>
          <TextInput editable={!saving} value={description} onChangeText={setDescription} multiline textAlignVertical="top"
            onFocus={() => setDescriptionFocused(true)} onBlur={() => setDescriptionFocused(false)}
            placeholder={t("collectionPage.descriptionPlaceholder")} placeholderTextColor={theme.secondary}
            cursorColor={colors.primary} selectionColor={colors.primary}
            style={[styles.descriptionInput, { color: theme.foreground, borderColor: descriptionFocused ? colors.primary : theme.border }]} />
        </View>
        <View style={styles.publicRow}>
          <ThemedText>{t("collectionPage.public")}</ThemedText>
          <Switch disabled={saving} checked={isPublic} onCheckedChange={setIsPublic} />
        </View>
      </KeyboardAwareScrollView>
    </View>
    <ImageCropperSheet ref={avatarCropperRef} mode="avatar" shape="rect" onCrop={setAvatar} />
    <ImageCropperSheet ref={coverCropperRef} mode="banner" bannerSize={{ width: 1600, height: 900 }} shape="rect" onCrop={setCover} />
  </SafeAreaView>;
}

function CollectionsList({ userId, refreshSignal = 0, onContentScroll }: Props & { userId: string }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const viewerId = useAuthStore((s) => s.profile?.id ?? s.user?.id);
  const wasAway = useRef(false);
  const fetchPage = useCallback(async (page: number) => {
    const { data: res } = await api.collectionControllerFindAll({ userId, page, limit: LIMIT });
    return { list: res.data?.list ?? [], meta: res.data?.meta };
  }, [userId]);
  const list = usePages<DtoCollectionDto>(fetchPage, refreshSignal);
  const openDetail = useOpenDetail();
  const reloadCollections = list.load;
  useFocusEffect(useCallback(() => {
    if (wasAway.current) void reloadCollections(true);
    return () => { wasAway.current = true; };
  }, [reloadCollections]));
  const visibleItems = list.items.filter((item) => String(viewerId) === String(userId) || item.is_public === true);
  return <View style={[styles.flex, { backgroundColor: theme.card }]}>
    {viewerId && String(viewerId) === String(userId) && <View style={styles.addBar}>
      <Button variant="secondary" size="sm" onPress={() => router.push("/collection/create")} style={[styles.addButton, { backgroundColor: theme.secondaryBackground }]} labelStyle={{ color: theme.secondary, fontWeight: "400" }} label={t("collectionPage.add")} />
    </View>}
    <FlatList
      data={list.initialLoading ? [] : visibleItems}
      keyExtractor={(item) => item.id!}
      renderItem={({ item }) => {
        const avatar = getImageUrl(item.avatar, "large") || getImageUrl(item.cover, "small");
        return <Pressable onPress={() => openDetail("/collection/[id]", item.id!, { data: JSON.stringify(item) })} style={[styles.row, { borderBottomColor: theme.border }]}>
          <View style={styles.avatarStack}>
            <View style={[styles.stackLayer, styles.stackFar, { backgroundColor: theme.border }]} />
            <View style={[styles.stackLayer, styles.stackNear, { backgroundColor: theme.muted, borderColor: theme.card }]} />
            <View style={[styles.stackFront, { backgroundColor: theme.secondaryBackground }]}>
              {/* 列表每帧都在重跑 renderItem（带 onScroll），用 AsyncImage 才能复用同一个 source 引用、不重复解码 */}
              {avatar && <AsyncImage source={{ uri: avatar }} contentFit="cover" style={styles.stackImage} />}
            </View>
          </View>
          <View style={[styles.flex, styles.rowInfo]}>
            <ThemedText numberOfLines={1} style={styles.name}>{item.name || t("collectionPage.untitled")}</ThemedText>
            <ThemedText numberOfLines={1} size={12} color={theme.secondary}>{t("collectionPage.stats", { views: item.views ?? 0, count: item.item_count ?? 0, date: formatDateYMD(item.updated_at).slice(5) || "--" })}</ThemedText>
          </View>
        </Pressable>;
      }}
      onScroll={onContentScroll}
      scrollEventThrottle={16}
      scrollEnabled={list.initialLoading || visibleItems.length > 0}
      nestedScrollEnabled={list.initialLoading || visibleItems.length > 0}
      bounces={false}
      overScrollMode="never"
      showsVerticalScrollIndicator={false}
      onEndReached={() => { if (!list.failed) void list.load(); }}
      onEndReachedThreshold={0.5}
      ListEmptyComponent={list.initialLoading ? <CommentCardSkeletonList count={5} /> : <ListMessage failed={list.failed} retry={() => void list.load(true)} />}
      ListFooterComponent={!list.initialLoading && list.items.length > 0 ? list.failed ? <ListMessage failed retry={() => void list.load()} /> : <ListFooterLoadingComponent loading={list.loading} hasMore={list.hasMore} /> : null}
    />
  </View>;
}

export default function CollectionsTab(props: Props) {
  const viewerId = useAuthStore((s) => s.profile?.id ?? s.user?.id);
  const ownerId = props.userId ?? viewerId;
  if (!ownerId) return null;
  return <CollectionsList key={`${ownerId}:${viewerId ?? "guest"}`} {...props} userId={String(ownerId)} />;
}

const styles = StyleSheet.create({
  avatarPicker: { width: 88, height: 88, borderRadius: 12, borderWidth: 1, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  coverPicker: { width: "100%", aspectRatio: 16 / 9, borderRadius: 12, borderWidth: 1, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  mediaImage: { width: "100%", height: "100%" },
  form: { padding: 16, gap: 20 },
  fieldLabel: { marginBottom: 8 },
  nameInput: { height: 54, borderRadius: 12, borderWidth: 1.5, paddingHorizontal: 14, fontSize: 15 },
  descriptionInput: { height: 120, borderRadius: 12, borderWidth: 1.5, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  publicRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  addBar: { height: 32, paddingHorizontal: 16, alignItems: "flex-end", justifyContent: "center" },
  addButton: { height: "auto", paddingVertical: 4, paddingHorizontal: 12, borderRadius: 6 },
  flex: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  rowInfo: { gap: 4 },
  // 底板逐层收窄并居中，只在上方露出一点边缘，宽度一样就成了两条平行横线
  avatarStack: { width: 56, height: 66 },
  stackLayer: { position: "absolute", borderRadius: 6 },
  stackFar: { left: 8, top: 0, width: 40, height: 40, opacity: 0.45 },
  stackNear: { left: 4, top: 4, width: 48, height: 48, borderWidth: 2 },
  stackFront: { position: "absolute", top: 10, left: 0, width: 56, height: 56, borderRadius: 6, overflow: "hidden" },
  stackImage: { width: "100%", height: "100%" },
  name: { fontSize: 16, fontWeight: "600" },
  message: { padding: 32, alignItems: "center" },
  retry: { padding: 12 },
});
