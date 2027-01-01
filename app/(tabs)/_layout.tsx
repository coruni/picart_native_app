import { TabBarIcon } from "@/components/ui/TabBarIcon";
import { useAuth } from "@/hooks/useAuth";
import { useTheme } from "@/hooks/useTheme";
import { Tabs, useRouter, type Href } from "expo-router";
import { useTranslation } from "react-i18next";

export default function TabLayout() {
  const { theme, colors } = useTheme();
  const { isLoggedIn, hasHydrated } = useAuth();
  const router = useRouter();
  const { t } = useTranslation();

  return (
    <Tabs
      initialRouteName="index"
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: theme.card,
          borderTopColor: theme.border,
        },

        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: theme.mutedForeground,
        tabBarShowLabel: false,
        tabBarLabelPosition: "beside-icon",
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t("home"),
          tabBarButton: (props) => <TabBarIcon {...props} name="home" />,
        }}
      />
      <Tabs.Screen
        name="circle"
        options={{
          title: t("circle"),
          tabBarButton: (props) => <TabBarIcon {...props} name="circle" />,
        }}
      />
      <Tabs.Screen
        name="publish-tab"
        options={{
          title: t("publish.title"),
          tabBarButton: (props) => <TabBarIcon {...props} name="publish" />,
        }}
        listeners={{
          tabPress: (e) => {
            // 这个 tab 不切换页面，直接打开发布页
            e.preventDefault();
            if (hasHydrated && !isLoggedIn) {
              router.push("/auth");
              return;
            }
            router.push("/publish" as unknown as Href);
          },
        }}
      />
      <Tabs.Screen
        name="messages"
        options={{
          title: t("message"),
          tabBarButton: (props) => <TabBarIcon {...props} name="message" />,
        }}
      />

      <Tabs.Screen
        name="profile"
        options={{
          title: t("profile"),
          tabBarButton: (props) => <TabBarIcon {...props} name="profile" />,
        }}
        listeners={{
          tabPress: (e) => {
            if (hasHydrated && !isLoggedIn) {
              e.preventDefault();
              router.push("/auth");
            }
          },
        }}
      />
    </Tabs>
  );
}
