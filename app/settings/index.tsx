import {
  SettingsScreen,
  SettingsSection,
  SettingsRow,
} from "@/components/settings/SettingsPrimitives";
import {
  hasNextRow,
  SettingsLogoutButton,
} from "@/components/settings/SettingsRows";
import { useConfirm } from "@/hooks/useConfirm";
import { toast } from "@/hooks/useToast";
import { clearAppCache, measureCache } from "@/lib/cache";
import { signOut } from "@/lib/session";
import { isVersionNewer } from "@/lib/version";
import { useConfigStore } from "@/store/configStore";
import Constants from "expo-constants";
import { router, useNavigation } from "expo-router";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";

type RowKey =
  | "account"
  | "profile"
  | "blocked"
  | "notification"
  | "push"
  | "privacy"
  | "system"
  | "widget"
  | "cache"
  | "update"
  | "feedback"
  | "community"
  | "privacyPolicy"
  | "about";

type RowHandlers = Record<RowKey, () => void>;

const CURRENT_VERSION = Constants.expoConfig?.version ?? "1.0.0";

export default function SettingsScreenPage() {
  const { t } = useTranslation();
  const { confirm } = useConfirm();
  const navigation = useNavigation();
  const fetchConfig = useConfigStore((state) => state.fetchConfig);
  const appName = t("settingsPage.appFallbackName");
  const [cacheSize, setCacheSize] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  useLayoutEffect(() => {
    navigation.setOptions({ title: t("settingsPage.title") });
  }, [navigation, t]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const snapshot = await measureCache();
        if (active) setCacheSize(snapshot.display);
      } catch {
        if (active) setCacheSize(t("settingsPage.cacheSizeEmpty"));
      }
    })();
    return () => {
      active = false;
    };
  }, [t]);

  const handleClearCache = useCallback(() => {
    if (clearing) return;
    confirm({
      title: t("settingsPage.clearCacheTitle"),
      message: t("settingsPage.clearCacheMessage"),
      confirmText: t("settingsPage.clearCacheConfirm"),
      onConfirm: async () => {
        setClearing(true);
        try {
          const snapshot = await clearAppCache();
          setCacheSize(snapshot.display);
        } catch {
          toast.show(t("settingsPage.clearCacheFailed"));
        } finally {
          setClearing(false);
        }
      },
    });
  }, [clearing, confirm, t]);

  const handleCheckUpdate = useCallback(async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    try {
      await fetchConfig();
      const latest = useConfigStore.getState().config;
      const latestVersion = latest?.app_android_version || latest?.app_version;

      if (isVersionNewer(latestVersion, CURRENT_VERSION)) {
        confirm({
          title: t("settingsPage.updateAvailableTitle", { version: latestVersion }),
          message: latest?.app_update_message || t("settingsPage.updateAvailableMessage"),
          confirmText: t("settingsPage.updateConfirm"),
          onConfirm: () => {
            router.push("/settings/about");
          },
        });
      }
      // 已是最新不再弹提示：行内「检查中…」消失就代表查完了
    } finally {
      setCheckingUpdate(false);
    }
  }, [checkingUpdate, confirm, fetchConfig, t]);

  const handleLogout = useCallback(() => {
    if (loggingOut) return;
    confirm({
      title: t("settingsPage.logoutTitle"),
      message: t("settingsPage.logoutMessage"),
      confirmText: t("settingsPage.logout"),
      onConfirm: async () => {
        // 确认框一按就关，退出要清本地存储 + 通知服务端，中间有几帧白屏的空窗，按钮上挂个转圈说明在做事
        setLoggingOut(true);
        try {
          await signOut();

          // 退出后回首页，而不是留在「我的」：我的页会继续拉个人信息，没有 token 就是 401，又被送回登录页，在「我的 → 登录 → 我的」之间来回弹。
          if (router.canDismiss()) {
            router.dismissAll();
          }
          router.replace("/");
        } finally {
          setLoggingOut(false);
        }
      },
    });
  }, [confirm, loggingOut, t]);

  const handlers: RowHandlers = {
    account: () => router.push("/settings/account"),
    profile: () => router.push("/settings/profile"),
    blocked: () => router.push("/settings/blocked"),
    notification: () => router.push("/settings/notification"),
    push: () => router.push("/settings/push"),
    privacy: () => router.push("/settings/privacy"),
    system: () => router.push("/settings/system"),
    widget: () => router.push("/settings/widget"),
    cache: handleClearCache,
    update: () => {
      void handleCheckUpdate();
    },
    feedback: () => router.push("/settings/feedback"),
    community: () => router.push("/agreement?type=terms"),
    privacyPolicy: () => router.push("/agreement?type=privacy"),
    about: () => router.push("/settings/about"),
  };

  const groups: { key: string; title: string; rows: RowKey[] }[] = [
    {
      key: "account",
      title: t("settingsPage.groupAccount"),
      rows: ["account", "profile", "privacy", "blocked"],
    },
    {
      key: "notification",
      title: t("settingsPage.groupNotification"),
      rows: ["notification", "push"],
    },
    {
      key: "general",
      title: t("settingsPage.groupGeneral"),
      rows: ["system", "widget", "cache", "update"],
    },
    {
      key: "about",
      title: t("settingsPage.groupAbout"),
      rows: ["feedback", "community", "privacyPolicy", "about"],
    },
  ];

  const rowMeta: Record<RowKey, { label: string; value?: string }> = {
    account: { label: t("settingsPage.accountManagement") },
    profile: { label: t("settingsPage.shippingAddress") },
    blocked: { label: t("settingsPage.blockedUsers") },
    notification: { label: t("settingsPage.inAppNotification") },
    push: { label: t("settingsPage.pushSettings") },
    privacy: { label: t("settingsPage.privacySettings") },
    system: { label: t("settingsPage.systemSettings") },
    widget: { label: t("settingsPage.widgets") },
    cache: {
      label: t("settingsPage.clearCache"),
      value:
        cacheSize === null ? t("settingsPage.cacheSizeUnknown") : cacheSize,
    },
    update: {
      label: t("settingsPage.checkUpdate"),
      value: checkingUpdate ? t("settingsPage.checkingUpdate") : undefined,
    },
    feedback: { label: t("settingsPage.feedback") },
    community: { label: t("settingsPage.communityGuidelines") },
    privacyPolicy: { label: t("settingsPage.privacyPolicy") },
    about: {
      label: t("settingsPage.about", { name: appName }),
      value: `v${CURRENT_VERSION}`,
    },
  };

  return (
    <SettingsScreen>
      {groups.map((group) => (
        <SettingsSection key={group.key} title={group.title}>
          {group.rows.map((rowKey, index) => (
            <SettingsRow
              key={rowKey}
              label={rowMeta[rowKey].label}
              value={rowMeta[rowKey].value}
              chevron={rowKey !== "cache" && rowKey !== "update"}
              showBorder={hasNextRow(group.rows.length, index)}
              disabled={
                (rowKey === "cache" && clearing) ||
                (rowKey === "update" && checkingUpdate)
              }
              onPress={handlers[rowKey]}
            />
          ))}
        </SettingsSection>
      ))}

      <SettingsLogoutButton
        label={t("settingsPage.logout")}
        loading={loggingOut}
        onPress={handleLogout}
      />
    </SettingsScreen>
  );
}
