import { api } from "@/api";
import DecorationCard, {
  type DecorationCardItem,
} from "@/components/decoration/DecorationCard";
import { DecorationDetailSheet } from "@/components/decoration/DecorationDetailSheet";
import DecorationPreview from "@/components/decoration/DecorationPreview";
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
  normalizeDecorationType,
  normalizeRarity,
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
import { ScrollView, StyleSheet, View } from "react-native";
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
      const response = await api.decorationControllerFindAll();
      const list: DecorationCardItem[] = (response.data?.data?.list ?? []).map(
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

  const equipped = useMemo(
    () => visibleItems.find((item) => item.isUsing) ?? null,
    [visibleItems],
  );

  // 头像框两列，评论气泡与成就徽章单列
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
        <VerticalTabs items={tabs} value={activeType} onChange={setActiveType} />

        <View style={styles.content}>
          {/* 当前装备条，与下方网格之间用 hairline 分隔 */}
          <View style={[styles.equipped, { borderBottomColor: theme.border }]}>
            {equipped ? (
              <>
                <DecorationPreview
                  type={activeType}
                  imageUrl={equipped.imageUrl}
                  bubbleColor={equipped.bubbleColor}
                  avatarUri={avatarUri}
                  size={44}
                />
                <View style={styles.equippedInfo}>
                  <ThemedText size={12} color={theme.mutedForeground}>
                    {t("decorationPage.equippedLabel")}
                  </ThemedText>
                  <ThemedText
                    size={15}
                    fontWeight="600"
                    color={theme.foreground}
                    numberOfLines={1}
                  >
                    {equipped.name}
                  </ThemedText>
                  <ThemedText size={12} color={theme.mutedForeground}>
                    {t(`decorationPage.rarity.${normalizeRarity(equipped.rarity)}`)}
                  </ThemedText>
                </View>
                <Button
                  size="sm"
                  variant="ghost"
                  label={t("decorationPage.unequip")}
                  disabled={busyId !== null}
                  onPress={() => {
                    void handleUnequip(equipped);
                  }}
                />
              </>
            ) : (
              <ThemedText size={14} color={theme.mutedForeground}>
                {t("decorationPage.noneEquipped")}
              </ThemedText>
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
          ) : visibleItems.length === 0 ? (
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
                {visibleItems.map((item, index) => (
                  <DecorationCard
                    key={item.id}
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
  },
  equipped: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  equippedInfo: {
    flex: 1,
    gap: 2,
  },
  gridContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    // 列间距 12，行间距 20
    columnGap: 12,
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