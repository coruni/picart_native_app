import { initializeApiClient } from "@/api";
import { primeEmojiCache } from "@/components/comment/CommentComposerModal/emojiCache";
import PrivacyConsentGate from "@/components/legal/PrivacyConsentGate";
import ThemedIcon from "@/components/ui/ThemedIcon";
import { ConfirmProvider } from "@/hooks/useConfirm";
import { useMessageSocket } from "@/hooks/useMessageSocket";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { ReportProvider } from "@/hooks/useReport";
import { useTheme } from "@/hooks/useTheme";
import { readConsent, saveConsent, subscribeConsentCleared } from "@/lib/privacyConsent";
import { configurePushNotifications } from "@/lib/push";
import { setCurrentPathname } from "@/lib/routeState";
import { bindSessionSideEffects } from "@/lib/session";
import { ToastProvider } from "@/hooks/useToast";
import { prefetchCircleFeed, prefetchHomeFeed } from "@/store/articleStore";
import { useAuthStore } from "@/store/authStore";
import { getCachedCategories, prefetchCategories } from "@/store/categoryStore";
import { useConfigStore } from "@/store/configStore";
import { useSettingsStore } from "@/store/settingsStore";
import { BottomSheetModalProvider } from "@gorhom/bottom-sheet";
import { Stack, ThemeProvider, usePathname, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import { useEffect, useState } from "react";

import { Pressable, StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";
import "../locales/i18n";

void SplashScreen.preventAutoHideAsync();

/** 启动图等待首页 feed 的上限：超时先放行，让首页自己展示骨架屏 */
const SPLASH_WAIT_TIMEOUT_MS = 3000;

type ConsentState = "reading" | "pending" | "agreed";

export default function RootLayout() {
  const [consent, setConsent] = useState<ConsentState>("reading");

  // 同意与否要先读出来再决定挂什么，读之前不能初始化任何 SDK
  useEffect(() => {
    let alive = true;
    void readConsent().then((record) => {
      if (alive) setConsent(record ? "agreed" : "pending");
    });
    return () => {
      alive = false;
    };
  }, []);

  // 用户在设置里撤回同意后，立刻退回弹窗，不能继续用
  useEffect(() => subscribeConsentCleared(() => setConsent("pending")), []);

  const handleAgree = () => {
    setConsent("agreed");
    void saveConsent();
  };

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        {consent === "agreed" ? (
          <ConsentedApp />
        ) : consent === "pending" ? (
          <PrivacyConsentGate onAgree={handleAgree} />
        ) : null}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/** 同意之后才挂载：网络、推送、socket 全在这里面初始化 */
function ConsentedApp() {
  const { theme, isDark, DarkTheme, LightTheme } = useTheme();
  const navTheme = isDark ? DarkTheme : LightTheme;
  const router = useRouter();
  const pathname = usePathname();
  // 头图页在路由切换时就确定颜色，不等页面请求、取色或焦点 effect。
  const hasDarkHeader =
    pathname === "/profile" ||
    pathname === "/circle" ||
    pathname.startsWith("/circle/") ||
    pathname.startsWith("/user/") ||
    pathname.startsWith("/topic/");
  const statusBarStyle = hasDarkHeader || isDark ? "light" : "dark";
  const hydrate = useAuthStore((s) => s.hydrate);
  const hydrateSettings = useSettingsStore((s) => s.hydrate);
  const fetchConfig = useConfigStore((s) => s.fetchConfig);
  const [appReady, setAppReady] = useState(false);

  useMessageSocket();
  usePushNotifications(appReady);

  // 给请求拦截器留一份当前路由快照：401 时据此判断是否已经在登录页，避免重复 replace 把登录表单刷掉、或与首页来回跳。
  useEffect(() => {
    setCurrentPathname(pathname);
  }, [pathname]);

  // token 被清掉时（退出登录或 401 踢下线）统一清掉跟账号绑定的进程内缓存
  useEffect(() => bindSessionSideEffects(), []);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        // 前台展示策略要早于首条推送注册
        configurePushNotifications();
        // initializeApiClient 内部会 await ensureAuthHydrated()，复用的是同一个 hydrate Promise
        await Promise.all([hydrate(), hydrateSettings(), initializeApiClient()]);
      } finally {
        if (!cancelled) {
          setAppReady(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [hydrate, hydrateSettings]);

  useEffect(() => {
    if (!appReady) return;

    let cancelled = false;

    void (async () => {
      // 启动图只等首页：配置、分类、圈子 feed 都挪到隐藏启动图之后继续跑，并给首页 feed 加超时兜底，避免弱网下一直停在启动图上。
      await Promise.race([
        prefetchHomeFeed(),
        new Promise((resolve) => setTimeout(resolve, SPLASH_WAIT_TIMEOUT_MS)),
      ]);

      if (cancelled) return;
      await SplashScreen.hideAsync();

      // 首帧之后再占用 JS 线程与网络：表情缓存是一次文件读 + 一次请求，打开表情面板时也会自行预热，这里只是预热，可以晚一点。
      // InteractionManager 在 RN 0.85 已废弃，空闲调度换 requestIdleCallback（RN 全局注入，有原生实现）
      requestIdleCallback(() => {
        void primeEmojiCache().catch(() => undefined);
      });

      void fetchConfig();
      void prefetchCategories().then(() => {
        const cached = getCachedCategories();
        const firstChild = cached?.[0]?.children?.[0];
        if (firstChild?.id) void prefetchCircleFeed(firstChild.id);
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [appReady, fetchConfig]);

  if (!appReady) {
    return null;
  }

  return (
    <KeyboardProvider>
      <BottomSheetModalProvider>
        <ToastProvider>
          <ThemeProvider value={navTheme}>
            <ConfirmProvider>
              <ReportProvider>
                {/* 查看器卸载后需要恢复页面颜色，Android 也要保留声明式栈底。 */}
                <StatusBar style={statusBarStyle} animated={false} />
                <Stack
                  screenOptions={{
                    // Android 统一交给原生导航，避免与 JS 状态栏栈争抢颜色。
                    statusBarStyle: isDark ? "light" : "dark",
                    statusBarAnimation: "none",
                    contentStyle: { backgroundColor: theme.background },
                    headerTitleAlign: "center",
                    headerStyle: { backgroundColor: theme.card },
                    headerShadowVisible: false,
                    headerTintColor: theme.foreground,
                    headerTitleStyle: {
                      fontSize: 16,
                      fontWeight: "700",
                      color: theme.foreground,
                    },
                    headerLeft: () => (
                      <Pressable
                        hitSlop={10}
                        onPress={() => router.back()}
                        style={layoutStyles.headerBackButton}
                      >
                        <ThemedIcon
                          variant="default"
                          icon={ArrowLeft01Icon}
                          size={28}
                        />
                      </Pressable>
                    ),
                  }}
                >
                  <Stack.Screen
                    name="(tabs)"
                    options={{ headerShown: false, statusBarStyle }}
                    dangerouslySingular
                  />
                  <Stack.Screen
                    name="auth/index"
                    dangerouslySingular
                    options={{ headerShown: false }}
                  />
                  <Stack.Screen
                    name="user/[id]"
                    dangerouslySingular
                    options={{ headerShown: false, statusBarStyle: "light" }}
                  />
                  <Stack.Screen
                    name="collection/[id]"
                    dangerouslySingular
                    options={{ headerShown: false }}
                  />
                  <Stack.Screen
                    name="article/[id]"
                    dangerouslySingular
                    options={{ headerShown: false }}
                  />
                  {/* topic 目录自带 _layout.tsx，根 Stack 的直接子路由名是 "topic" 而不是 "topic/[id]" */}
                  <Stack.Screen
                    name="topic"
                    dangerouslySingular
                    options={{ headerShown: false, statusBarStyle: "light" }}
                  />
                  <Stack.Screen
                    name="search/index"
                    dangerouslySingular
                    options={{ headerShown: false }}
                  />
                  <Stack.Screen
                    name="publish/index"
                    dangerouslySingular
                    options={{ headerShown: false }}
                  />
                  <Stack.Screen name="chat/[id]" dangerouslySingular />
                  <Stack.Screen
                    name="settings"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="settings/system"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="settings/notification"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="settings/push"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="settings/privacy"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="settings/account"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="settings/account-email"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="settings/account-password"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="settings/account-verify"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="settings/profile"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="settings/blocked"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="settings/widget"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="settings/decoration"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="settings/feedback"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="settings/about"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="settings/account-deletion"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />

                  <Stack.Screen
                    name="agreement"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="edit-profile/index"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="comment/[id]"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="follows/[id]"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="recommended-users"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="topics"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="notification/index"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                  <Stack.Screen
                    name="system-message/index"
                    dangerouslySingular
                    options={{ headerShown: true }}
                  />
                </Stack>
              </ReportProvider>
            </ConfirmProvider>
          </ThemeProvider>
        </ToastProvider>
      </BottomSheetModalProvider>
    </KeyboardProvider>
  );
}

const layoutStyles = StyleSheet.create({
  headerBackButton: {
    marginLeft: -6,
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },
});
