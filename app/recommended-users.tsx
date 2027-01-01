import { fetchRecommendedUsers, type RecommendedUser } from "@/api/recommendedUsers";
import Button from "@/components/ui/Button";
import ThemedText from "@/components/ui/ThemedText";
import UserSearchCard from "@/components/user/UserSearchCard";
import { useTheme } from "@/hooks/useTheme";
import { useToast } from "@/hooks/useToast";
import { useAuthStore } from "@/store/authStore";
import { Stack } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, FlatList, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export default function RecommendedUsersScreen() {
  const viewerId = useAuthStore((state) => state.user?.id);
  return <UserList key={viewerId} viewerId={viewerId} />;
}

function UserList({ viewerId }: { viewerId?: string }) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const { showToast } = useToast();
  const { bottom } = useSafeAreaInsets();
  const [users, setUsers] = useState<RecommendedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    fetchRecommendedUsers(viewerId, signal)
      .then((items) => {
        if (signal.aborted) return;
        setUsers(items);
        setFailed(false);
      })
      .catch(() => {
        if (signal.aborted) return;
        setFailed(true);
        if (refresh) showToast(t("topicsPage.loadFailed"));
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [viewerId, refresh, showToast, t]);

  function reload() {
    if (loading) return;
    setLoading(true);
    setRefresh((value) => value + 1);
  }

  return (
    <>
      <Stack.Screen options={{ title: t("recommendedUsers.title") }} />
      <FlatList
        style={{ backgroundColor: theme.card }}
        contentContainerStyle={{ paddingBottom: bottom + 16 }}
        data={users}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <UserSearchCard data={item} />}
        refreshing={loading && refresh > 0}
        onRefresh={reload}
        ListEmptyComponent={
          <View style={{ padding: 32, gap: 12, alignItems: "center" }}>
            {loading ? <ActivityIndicator color={theme.primary} /> : (
              <>
                <ThemedText color={theme.secondary}>
                  {failed ? t("topicsPage.loadFailed") : t("noContent")}
                </ThemedText>
                <Button size="sm" shape="pill" label={t("topicsPage.retry")} onPress={reload} />
              </>
            )}
          </View>
        }
      />
    </>
  );
}
