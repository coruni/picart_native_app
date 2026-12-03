import { api } from "@/api";
import type { DtoCollectionDto } from "@/api/generated";
import { CollectionForm } from "@/components/profile/CollectionsTab";
import Button from "@/components/ui/Button";
import ThemedText from "@/components/ui/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { useAuthStore } from "@/store/authStore";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function EditCollectionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { theme } = useTheme();
  const { t } = useTranslation();
  const viewerId = useAuthStore((s) => s.user?.id);
  const savingRef = useRef(false);
  const [collection, setCollection] = useState<DtoCollectionDto | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    void api.collectionControllerFindOne({ id }).then(({ data }) => {
      if (!active) return;
      if (!data.data) { setFailed(true); return; }
      setCollection(data.data);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [id, retry]);
  const isOwner = !!viewerId && !!collection?.user_id && String(viewerId) === String(collection.user_id);
  return <>
    {!collection || !isOwner ? <Stack.Screen options={{ headerShown: true, title: t("collectionPage.edit"), gestureEnabled: false }} /> : null}
    {collection && isOwner ? <CollectionForm key={collection.id} collection={collection} savingRef={savingRef}
      onClose={() => { if (!savingRef.current) router.back(); }} onCreated={() => router.back()} /> :
      <SafeAreaView edges={["bottom"]} style={{ flex: 1, backgroundColor: theme.card }}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 12 }}>
          {collection && !isOwner ? <ThemedText color={theme.secondary}>{t("collectionPage.ownerOnly")}</ThemedText> : failed ?
            <><ThemedText color={theme.secondary}>{t("collectionPage.loadFailed")}</ThemedText><Button label={t("collectionPage.retry")} onPress={() => { setFailed(false); setRetry((v) => v + 1); }} /></> : <ActivityIndicator color={theme.primary} />}
        </View>
      </SafeAreaView>}
  </>;
}
