import { api } from "@/api";
import type {
  DtoUpdateNotificationRequest,
  DtoUserConfigDto,
} from "@/api/generated";
import {
  SettingsScreen,
  SettingsSection,
  SettingsRow,
} from "@/components/settings/SettingsPrimitives";
import {
  hasNextRow,
  SettingsSwitchRow,
} from "@/components/settings/SettingsRows";
import { usePushStatus } from "@/hooks/usePushNotifications";
import {
  refreshPushStatus,
  registerPushToken,
  requestPushPermission,
  type PushPermissionState,
} from "@/lib/push";
import { useAuthStore } from "@/store/authStore";
import Clipboard from "@react-native-clipboard/clipboard";
import { useNavigation } from "expo-router";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { AppState, Linking } from "react-native";

type NotificationKey =
  | "enableSystemNotification"
  | "enableCommentNotification"
  | "enableLikeNotification"
  | "enableFollowNotification"
  | "enableMessageNotification"
  | "enableOrderNotification"
  | "enablePaymentNotification"
  | "enableInviteNotification"
  | "enableEmailNotification"
  | "enableSmsNotification"
  | "enablePushNotification";

type NotificationConfigState = Record<NotificationKey, boolean>;

const NOTIFICATION_KEYS: NotificationKey[] = [
  "enableSystemNotification",
  "enableCommentNotification",
  "enableLikeNotification",
  "enableFollowNotification",
  "enableMessageNotification",
  "enableOrderNotification",
  "enablePaymentNotification",
  "enableInviteNotification",
  "enableEmailNotification",
  "enableSmsNotification",
  "enablePushNotification",
];

// 界面上沿用 camelCase 的 key（本地化文案按它索引），落到后端配置时换成蛇形
const API_KEY: Record<NotificationKey, keyof DtoUserConfigDto> = {
  enableSystemNotification: "enable_system_notification",
  enableCommentNotification: "enable_comment_notification",
  enableLikeNotification: "enable_like_notification",
  enableFollowNotification: "enable_follow_notification",
  enableMessageNotification: "enable_message_notification",
  enableOrderNotification: "enable_order_notification",
  enablePaymentNotification: "enable_payment_notification",
  enableInviteNotification: "enable_invite_notification",
  enableEmailNotification: "enable_email_notification",
  enableSmsNotification: "enable_sms_notification",
  enablePushNotification: "enable_push_notification",
};

/** 11 个开关一次性写回，后端按整份通知配置覆盖 */
function toApiPatch(state: NotificationConfigState): DtoUpdateNotificationRequest {
  return {
    enable_system_notification: state.enableSystemNotification,
    enable_comment_notification: state.enableCommentNotification,
    enable_like_notification: state.enableLikeNotification,
    enable_follow_notification: state.enableFollowNotification,
    enable_message_notification: state.enableMessageNotification,
    enable_order_notification: state.enableOrderNotification,
    enable_payment_notification: state.enablePaymentNotification,
    enable_invite_notification: state.enableInviteNotification,
    enable_email_notification: state.enableEmailNotification,
    enable_sms_notification: state.enableSmsNotification,
    enable_push_notification: state.enablePushNotification,
  };
}

function normalizeConfig(
  source?: DtoUserConfigDto | null,
): NotificationConfigState {
  return NOTIFICATION_KEYS.reduce((acc, key) => {
    acc[key] = Boolean(source?.[API_KEY[key]]);
    return acc;
  }, {} as NotificationConfigState);
}

function permissionKey(state: PushPermissionState) {
  switch (state) {
    case "granted":
      return "pushSettingPage.permissionGranted";
    case "denied":
      return "pushSettingPage.permissionDenied";
    default:
      return "pushSettingPage.permissionUndetermined";
  }
}

export default function NotificationSettingsScreen() {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const user = useAuthStore((s) => s.user);

  const [config, setConfig] = useState<NotificationConfigState>(() =>
    normalizeConfig(user?.config),
  );
  const [savingKey, setSavingKey] = useState<NotificationKey | null>(null);

  const { permission, token, error, syncing } = usePushStatus();
  const requesting = useRef(false);
  // 从系统设置页返回后要重新读权限并补拉 token
  const pendingSystemSettings = useRef(false);

  useLayoutEffect(() => {
    navigation.setOptions({ title: t("notificationSettingPage.title") });
  }, [navigation, t]);

  useEffect(() => {
    let active = true;
    const storeConfig = normalizeConfig(useAuthStore.getState().user?.config);

    void (async () => {
      try {
        const response = await api.userControllerGetUserConfig();
        if (!active) return;
        const remote = normalizeConfig(response.data?.data);
        setConfig(remote);
      } catch {
        if (!active) return;
        setConfig(storeConfig);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    void refreshPushStatus();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      const pending = pendingSystemSettings.current;
      if (!pending && requesting.current) return;
      pendingSystemSettings.current = false;
      void refreshPushStatus().then((next) => {
        if (!pending) return;
        if (next.permission === "granted") {
          void registerPushToken();
        }
      });
    });
    return () => subscription.remove();
  }, []);

  const openSystemSettings = useCallback(async () => {
    pendingSystemSettings.current = true;
    try {
      await Linking.openSettings();
    } catch {
      pendingSystemSettings.current = false;
    }
  }, []);

  const enableNotifications = useCallback(async () => {
    if (requesting.current) return;
    requesting.current = true;
    try {
      const result = await requestPushPermission();
      if (result === "blocked") {
        await openSystemSettings();
      } else if (result === "granted") {
        void registerPushToken();
      }
    } finally {
      requesting.current = false;
    }
  }, [openSystemSettings]);

  const handlePermissionPress = () => {
    if (permission === "granted") {
      void openSystemSettings();
    } else {
      void enableNotifications();
    }
  };

  const handleCopyToken = useCallback(() => {
    if (!token) return;
    Clipboard.setString(token);
  }, [token]);

  const persistToStore = useCallback((next: NotificationConfigState) => {
    const s = useAuthStore.getState();
    if (s.token && s.refreshToken && s.user) {
      s.setAuth(s.token, s.refreshToken, {
        ...s.user,
        config: { ...s.user.config, ...toApiPatch(next) },
      });
    }
  }, []);

  const handleToggle = useCallback(
    async (key: NotificationKey, nextValue: boolean) => {
      const previousValue = config[key];
      const next = { ...config, [key]: nextValue };
      setConfig(next);
      setSavingKey(key);

      try {
        await api.userControllerUpdateNotificationSettings({
          dtoUpdateNotificationRequest: toApiPatch(next),
        });
        persistToStore(next);
      } catch {
        setConfig((prev) => ({ ...prev, [key]: previousValue }));
      } finally {
        setSavingKey(null);
      }
    },
    [config, persistToStore],
  );

  return (
    <SettingsScreen contentStyle={{ paddingTop: 16 }}>
      <SettingsSection
        title={t("pushSettingPage.systemSectionTitle")}
        footer={t("pushSettingPage.systemFooter")}
      >
        <SettingsRow
          label={t("pushSettingPage.permissionLabel")}
          value={t(permissionKey(permission))}
          chevron
          showBorder={hasNextRow(2, 0)}
          disabled={syncing}
          onPress={handlePermissionPress}
        />
        <SettingsRow
          label={t("pushSettingPage.tokenLabel")}
          value={token ? `${token.slice(0, 16)}…` : t("pushSettingPage.tokenEmpty")}
          disabled={!token}
          onPress={handleCopyToken}
        />
      </SettingsSection>

      {error ? (
        <SettingsSection title={t("pushSettingPage.lastError")}>
          <SettingsRow label={error} />
        </SettingsSection>
      ) : null}

      <SettingsSection
        title={t("notificationSettingPage.sectionTitle")}
        footer={t("notificationSettingPage.footer")}
      >
        {NOTIFICATION_KEYS.map((key, index) => (
          <SettingsSwitchRow
            key={key}
            label={t(`notificationSettingPage.${key}`)}
            checked={config[key]}
            loading={savingKey === key}
            showBorder={hasNextRow(NOTIFICATION_KEYS.length, index)}
            onCheckedChange={(checked) => {
              void handleToggle(key, checked);
            }}
          />
        ))}
      </SettingsSection>
    </SettingsScreen>
  );
}
