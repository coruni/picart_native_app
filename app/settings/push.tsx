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
  requestPushPermission,
  registerPushToken,
  type PushPermissionState,
} from "@/lib/push";
import { PushSettingKey, useSettingsStore } from "@/store/settingsStore";
import Clipboard from "@react-native-clipboard/clipboard";
import { useNavigation } from "expo-router";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { AppState, Linking } from "react-native";

const PUSH_KEYS: PushSettingKey[] = [
  "pushComment",
  "pushLike",
  "pushFollow",
  "pushRecommend",
  "pushFollowing",
];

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

export default function PushSettingsScreen() {
  const { t } = useTranslation();
  const navigation = useNavigation();

  const push = useSettingsStore((s) => s.push);
  const setPushSetting = useSettingsStore((s) => s.setPushSetting);

  const { permission, token, error, syncing } = usePushStatus();
  const requesting = useRef(false);
  const pendingSettings = useRef<{ key?: PushSettingKey } | null>(null);

  useLayoutEffect(() => {
    navigation.setOptions({ title: t("pushSettingPage.title") });
  }, [navigation, t]);

  useEffect(() => {
    void refreshPushStatus();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      const pending = pendingSettings.current;
      if (!pending && requesting.current) return;
      pendingSettings.current = null;
      void refreshPushStatus().then((next) => {
        if (!pending) return;
        if (next.permission === "granted" && pending.key) {
          setPushSetting(pending.key, true);
        }
        void registerPushToken();
      });
    });
    return () => subscription.remove();
  }, [setPushSetting]);

  const openSystemSettings = useCallback(async (key?: PushSettingKey) => {
    pendingSettings.current = { key };
    try {
      await Linking.openSettings();
    } catch {
      pendingSettings.current = null;
    }
  }, []);

  const enableNotifications = useCallback(async (key?: PushSettingKey) => {
    if (requesting.current) return;
    requesting.current = true;
    try {
      const result = await requestPushPermission();
      if (result === "blocked") {
        await openSystemSettings(key);
      } else if (result === "granted") {
        if (key) setPushSetting(key, true);
        void registerPushToken();
      }
    } finally {
      requesting.current = false;
    }
  }, [openSystemSettings, setPushSetting]);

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
          showBorder={hasNextRow(3, 0)}
          disabled={syncing}
          onPress={handlePermissionPress}
        />
        <SettingsRow
          label={t("pushSettingPage.tokenLabel")}
          value={token ? `${token.slice(0, 16)}…` : t("pushSettingPage.tokenEmpty")}
          showBorder={hasNextRow(3, 1)}
          disabled={!token}
          onPress={handleCopyToken}
        />
        <SettingsRow
          label={t("pushSettingPage.refreshToken")}
          value={syncing ? t("pushSettingPage.refreshing") : undefined}
          disabled={syncing}
          onPress={() => void enableNotifications()}
        />
      </SettingsSection>

      {error ? (
        <SettingsSection title={t("pushSettingPage.lastError")}>
          <SettingsRow label={error} />
        </SettingsSection>
      ) : null}

      <SettingsSection
        title={t("pushSettingPage.sectionTitle")}
        footer={t("pushSettingPage.hint")}
      >
        {PUSH_KEYS.map((key, index) => (
          <SettingsSwitchRow
            key={key}
            label={t(`pushSettingPage.${key}`)}
            checked={permission === "granted" && push[key]}
            disabled={syncing && permission !== "granted"}
            showBorder={hasNextRow(PUSH_KEYS.length, index)}
            onCheckedChange={(checked) => {
              if (checked && permission !== "granted") {
                void enableNotifications(key);
              } else {
                setPushSetting(key, checked);
              }
            }}
          />
        ))}
      </SettingsSection>
    </SettingsScreen>
  );
}
