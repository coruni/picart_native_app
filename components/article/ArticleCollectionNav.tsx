import type {
  DtoArticleCollectionDto,
  DtoCollectionNavItemDto,
} from "@/api/generated";
import CollectionArticlesSheet, {
  type CollectionArticlesSheetRef,
} from "@/components/collection/CollectionArticlesSheet";
import HugeIcon from "@/components/ui/HugeIcon";
import ThemedText from "@/components/ui/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import Layers01Icon from "@hugeicons/core-free-icons/Layers01Icon";
import { KeyboardController } from "react-native-keyboard-controller";
import { router } from "expo-router";
import { useRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

const SEGMENT_HEIGHT = 34;
const SEGMENT_RADIUS = 6;
const GAP = 8;

interface ArticleCollectionNavProps {
  collection?: DtoArticleCollectionDto;
  currentArticleId: string;
}

// 文章底部的合集导航：左「上一篇」、中「合集」、右「下一篇」，三段各自独立成块。
export default function ArticleCollectionNav({
  collection,
  currentArticleId,
}: ArticleCollectionNavProps) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const sheetRef = useRef<CollectionArticlesSheetRef>(null);

  // 没有合集就没有这块：是否渲染由父级判断，这里只做兜底
  if (!collection?.id) return null;

  const prev = collection.navigation?.prev;
  const next = collection.navigation?.next;

  const openArticle = (item?: DtoCollectionNavItemDto) => {
    if (!item?.article_id) return;
    if (String(item.article_id) === String(currentArticleId)) return;
    router.push(
      { pathname: "/article/[id]", params: { id: String(item.article_id) } },
      { dangerouslySingular: true },
    );
  };

  const openSheet = async () => {
    // 面板是 modal，输入法没收干净会把它顶到屏幕中间
    await KeyboardController.dismiss();
    sheetRef.current?.present(collection);
  };

  return (
    // 整个组件必须是一个节点：ScrollView 按 children 序号算吸顶索引，Fragment 会多算一层
    <View>
      <View style={styles.row}>
        <Pressable
          disabled={!prev}
          onPress={() => openArticle(prev)}
          accessibilityRole="button"
          accessibilityLabel={t("article.prevArticle")}
          style={({ pressed }) => [
            styles.segment,
            styles.sideSegment,
            { backgroundColor: theme.secondaryBackground },
            pressed && styles.pressed,
          ]}
        >
          <HugeIcon
            icon={ArrowLeft01Icon}
            size={14}
            color={prev ? theme.text : theme.iconMuted}
          />
          <ThemedText
            size={12}
            color={prev ? theme.text : theme.iconMuted}
            numberOfLines={1}
          >
            {t("article.prevArticle")}
          </ThemedText>
        </Pressable>

        <Pressable
          onPress={() => void openSheet()}
          accessibilityRole="button"
          accessibilityLabel={collection.name}
          style={({ pressed }) => [
            styles.segment,
            styles.centerSegment,
            { backgroundColor: theme.secondaryBackground },
            pressed && styles.pressed,
          ]}
        >
          <HugeIcon icon={Layers01Icon} size={18} color={theme.primary} />
          <ThemedText size={13} fontWeight={500} numberOfLines={1} style={styles.title}>
            {collection.name || ""}
          </ThemedText>
        </Pressable>

        <Pressable
          disabled={!next}
          onPress={() => openArticle(next)}
          accessibilityRole="button"
          accessibilityLabel={t("article.nextArticle")}
          style={({ pressed }) => [
            styles.segment,
            styles.sideSegment,
            { backgroundColor: theme.secondaryBackground },
            pressed && styles.pressed,
          ]}
        >
          <ThemedText
            size={12}
            color={next ? theme.text : theme.iconMuted}
            numberOfLines={1}
          >
            {t("article.nextArticle")}
          </ThemedText>
          <HugeIcon
            icon={ArrowRight01Icon}
            size={14}
            color={next ? theme.text : theme.iconMuted}
          />
        </Pressable>
      </View>

      <CollectionArticlesSheet ref={sheetRef} currentArticleId={currentArticleId} />
    </View>
  );
}

const styles = StyleSheet.create({
  // 细条导航：三段只按内容撑宽、整排居中，不铺满整宽，避免变成三个大按钮
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: GAP,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 4,
  },
  segment: {
    height: SEGMENT_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 1,
    borderRadius: SEGMENT_RADIUS,
    paddingHorizontal: 10,
  },
  sideSegment: { gap: 4 },
  centerSegment: { gap: 6, paddingHorizontal: 12, flexShrink: 2 },
  pressed: { opacity: 0.6 },
  title: { flexShrink: 1 },
});
