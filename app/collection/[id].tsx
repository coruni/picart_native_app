import { api } from "@/api";
import type { DtoCollectionDto } from "@/api/generated";
import { CollectionArticles } from "@/components/profile/CollectionsTab";
import Button from "@/components/ui/Button";
import ThemedText from "@/components/ui/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { useAuthStore } from "@/store/authStore";
import { Stack, router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function CollectionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { theme } = useTheme();
  const { t } = useTranslation();
  const viewerId = useAuthStore((s) => s.user?.id);
  const [collection, setCollection] = useState<DtoCollectionDto | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const requestKey = `${id}:${retry}`;
  useFocusEffect(useCallback(() => {
    let active = true;
    if (!requestKey) return;
    void api.collectionControllerFindOne({ id }).then(({ data }) => {
      if (!active) return;
      if (!data.data) { setFailed(true); return; }
      setCollection(data.data);
      setFailed(false);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [id, requestKey]));
  return <>
    <Stack.Screen options={{ headerShown: true, title: collection?.name || t("collectionPage.untitled"),
      headerRight: () => viewerId && collection?.user_id && String(viewerId) === String(collection.user_id)
        ? <Button variant="ghost" size="sm" label={t("collectionPage.edit")} onPress={() => router.push({ pathname: "/collection/edit", params: { id } })} /> : null,
    }} />
    {collection ? <CollectionArticles key={id} collection={collection} /> :
      <SafeAreaView edges={["bottom"]} style={{ flex: 1, backgroundColor: theme.card }}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 12 }}>
          {failed ? <><ThemedText color={theme.secondary}>{t("collectionPage.loadFailed")}</ThemedText><Button label={t("collectionPage.retry")} onPress={() => { setFailed(false); setRetry((v) => v + 1); }} /></> : <ActivityIndicator color={theme.primary} />}
        </View>
      </SafeAreaView>}
  </>;
}
