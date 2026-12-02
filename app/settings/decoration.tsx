import { api, type DtoDecorationDto } from "@/api";
import DecorationCard, {
  type DecorationCardItem,
} from "@/components/decoration/DecorationCard";
import { DecorationDetailSheet } from "@/components/decoration/DecorationDetailSheet";
import VerticalTabs, {
  type VerticalTabItem,
} from "@/components/decoration/VerticalTabs";
import Button from "@/components/ui/Button";
import Loading from "@/components/ui/Loading";
import ThemedText from "@/components/ui/ThemedText";
import { toast } from "@/hooks/useToast";
import { useTheme } from "@/hooks/useTheme";
import { getImageUrl } from "@/lib/image";
import {
  DECORATION_COLUMNS,
  DECORATION_TYPES,
  DECORATION_TYPE_IMAGES,
  DECORATION_TYPE_BANNERS,
  normalizeDecorationType,
  type DecorationType,
} from "@/lib/decoration";
import { useAuthStore } from "@/store/authStore";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import { useFocusEffect, useNavigation } from "expo-router";
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Image } from "expo-image";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type LoadState = "loading" | "ready" | "error";

// 装扮页：左侧竖向分类栏 + 右侧网格。
export default function DecorationSettingsScreen() {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const user = useAuthStore((s) => s.user);

  const [state, setState] = useState<LoadState>("loading");
  const [items, setItems] = useState<DecorationCardItem[]>([]);
  const [activeType, setActiveType] = useState<DecorationType>("AVATAR_FRAME");
  const [showAll, setShowAll] = useState(false);
  const [selected, setSelected] = useState<DecorationCardItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const sheetRef = useRef<BottomSheetModal>(null);
  const avatarUri = getImageUrl(user?.avatar, "large");

  const tabs = useMemo<VerticalTabItem<DecorationType>[]>(
    () =>
      DECORATION_TYPES.map((type) => ({
        key: type,
        label: t(`decorationPage.tabs.${type}`),
        iconImage: DECORATION_TYPE_IMAGES[type].icon,
        iconActiveImage: DECORATION_TYPE_IMAGES[type].iconActive,
      })),
    [t],
  );

  useLayoutEffect(() => {
    navigation.setOptions({ title: t("decorationPage.title") });
  }, [navigation, t]);

  const load = useCallback(async () => {
    try {
      const decorations: DtoDecorationDto[] = [];
      const seenIds = new Set<string>();
      let page = 1;
      while (true) {
        const response = await api.decorationControllerFindAll({ page, limit: 100 });
        const batch = response.data?.data?.list ?? [];
        const unique = batch.filter((item) => {
          if (!item.id || seenIds.has(item.id)) return false;
          seenIds.add(item.id);
          return true;
        });
        decorations.push(...unique);
        const total = response.data?.data?.meta?.total;
        if (!unique.length || (total != null
          ? decorations.length >= total
          : batch.length < 100)) break;
        page += 1;
      }
      const list: DecorationCardItem[] = decorations.map(
        (dto) => ({
          id: String(dto.id ?? ""),
          name: dto.name ?? "",
          type: dto.type ?? "",
          imageUrl: getImageUrl(dto.image_url, "large"),
          bubbleColor: dto.bubble_color,
          rarity: dto.rarity,
          obtainMethod: dto.obtain_method,
          sort: dto.sort,
          // is_owned 是 *bool：nil 表示本次响应没带登录语境（整条不传），false 才是明确未拥有
          isOwned: dto.is_owned,
          isUsing: dto.is_using,
          // 活动来源的装饰才有门槛，非活动来源后端不传
          requiredLikes: dto.required_likes,
          requiredComments: dto.required_comments,
        }),
      );
      // 后端 sort 已定义展示顺序；同序时让「装备中」排最前
      const next = [...list].sort((a, b) => {
        const bySort = (a.sort ?? 0) - (b.sort ?? 0);
        if (bySort !== 0) return bySort;
        return Number(b.isUsing ?? false) - Number(a.isUsing ?? false);
      });
      setItems(next);
      setState("ready");
    } catch {
      setState("error");
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const visibleItems = useMemo(
    () => items.filter((item) => normalizeDecorationType(item.type) === activeType),
    [items, activeType],
  );

  const displayedItems = useMemo(
    () => showAll ? visibleItems : visibleItems.filter((item) => item.isOwned || item.isUsing),
    [showAll, visibleItems],
  );

  // 头像框和徽章两列，评论气泡单列
  const columns = DECORATION_COLUMNS[activeType];

  /** 装备 / 卸下成功后只改本地状态，不重新拉整表 */
  const patch = useCallback((type: DecorationType, decorationId: string | null) => {
    setItems((prev) =>
      prev.map((item) => {
        if (normalizeDecorationType(item.type) !== type) return item;
        if (decorationId === null) {
          return item.isUsing ? { ...item, isUsing: false } : item;
        }
        return { ...item, isUsing: item.id === decorationId };
      }),
    );
    setSelected((prev) =>
      prev && normalizeDecorationType(prev.type) === type
        ? { ...prev, isUsing: decorationId === prev.id }
        : prev,
    );
  }, []);

  const handleEquip = useCallback(
    async (item: DecorationCardItem) => {
      const type = normalizeDecorationType(item.type);
      if (!type || busyId !== null) return;
      setBusyId(item.id);
      try {
        await api.decorationControllerUseDecoration({ decorationId: String(item.id) });
        patch(type, item.id);
      } catch {
        toast.show(t("decorationPage.equipFailed"));
      } finally {
        setBusyId(null);
      }
    },
    [busyId, patch, t],
  );

  const handleUnequip = useCallback(
    async (item: DecorationCardItem) => {
      const type = normalizeDecorationType(item.type);
      if (!type || busyId !== null) return;
      setBusyId(item.id);
      try {
        await api.decorationControllerUnuseDecoration({ decorationId: String(item.id) });
        patch(type, null);
      } catch {
        toast.show(t("decorationPage.unequipFailed"));
      } finally {
        setBusyId(null);
      }
    },
    [busyId, patch, t],
  );

  const handleCardPress = useCallback((item: DecorationCardItem) => {
    setSelected(item);
    sheetRef.current?.present();
  }, []);

  return (
    <View style={[styles.screen, { backgroundColor: theme.card }]}>
      <View style={styles.body}>
        <VerticalTabs items={tabs} value={activeType} onChange={(type) => {
          setActiveType(type);
          setShowAll(false);
        }} />

        <View style={styles.content}>
          <Pressable
            onPress={() => setShowAll(true)}
            accessibilityRole="button"
            accessibilityLabel={t("decorationPage.viewAll")}
            style={styles.banner}
          >
            <Image
              source={DECORATION_TYPE_BANNERS[activeType]}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              transition={0}
            />
          </Pressable>
          <View style={styles.listHeading}>
            <ThemedText size={14} fontWeight="600" color={theme.foreground}>
              {t(showAll ? "decorationPage.allDecorations" : "decorationPage.ownedDecorations")}
            </ThemedText>
            {showAll && (
              <Pressable onPress={() => setShowAll(false)} hitSlop={8}>
                <ThemedText size={12} color={theme.primary}>
                  {t("decorationPage.ownedDecorations")}
                </ThemedText>
              </Pressable>
            )}
          </View>
          {state === "loading" ? (
            <Loading loading />
          ) : state === "error" ? (
            <View style={styles.stateBox}>
              <ThemedText size={14} color={theme.mutedForeground}>
                {t("decorationPage.loadFailed")}
              </ThemedText>
              <Button
                size="md"
                variant="ghost"
                label={t("decorationPage.retry")}
                onPress={() => {
                  setState("loading");
                  void load();
                }}
              />
            </View>
          ) : displayedItems.length === 0 ? (
            <View style={styles.stateBox}>
              <ThemedText size={14} color={theme.mutedForeground}>
                {t("decorationPage.empty")}
              </ThemedText>
            </View>
          ) : (
            <ScrollView
              contentContainerStyle={[
                styles.gridContent,
                { paddingBottom: Math.max(insets.bottom, 20) + 16 },
              ]}
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.grid}>
                {displayedItems.map((item, index) => (
                  <View
                    key={item.id}
                    style={{ width: columns === 2 ? "50%" : "100%", paddingHorizontal: 6 }}
                  >
                  <DecorationCard
                    item={item}
                    avatarUri={avatarUri}
                    busy={busyId === item.id}
                    columns={columns}
                    showRowSeparator={index >= columns}
                    showColumnSeparator={
                      columns > 1 && index % columns === columns - 1
                    }
                    onPress={handleCardPress}
                  />
                  </View>
                ))}
              </View>

              <ThemedText
                size={12}
                color={theme.mutedForeground}
                lineHeight={18}
                style={styles.footer}
              >
                {t("decorationPage.footer")}
              </ThemedText>
            </ScrollView>
          )}
        </View>
      </View>

      <DecorationDetailSheet
        ref={sheetRef}
        item={selected}
        avatarUri={avatarUri}
        busy={busyId !== null}
        onEquip={(item) => {
          void handleEquip(item);
        }}
        onUnequip={(item) => {
          void handleUnequip(item);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  body: {
    flex: 1,
    flexDirection: "row",
  },
  content: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
  },
  banner: {
    marginHorizontal: 12,
    marginTop: 12,
    height: 56,
    alignSelf: "stretch",
    overflow: "hidden",
    borderRadius: 8,
  },
  listHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  gridContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginHorizontal: -6,
    rowGap: 20,
  },
  stateBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    paddingHorizontal: 16,
  },
  footer: {
    marginTop: 24,
  },
});