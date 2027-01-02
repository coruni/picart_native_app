import {
  SettingsRow,
  SettingsScreen,
  SettingsSection,
} from "@/components/settings/SettingsPrimitives";
import { SettingsSwitchRow } from "@/components/settings/SettingsRows";
import { Stack } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

// 小组件设置：本地偏好，暂未接入原生 Widget Extension。
export default function WidgetSettingsScreen() {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useState(true);
  const [showBrowsingHistory, setShowBrowsingHistory] = useState(true);

  return (
    <SettingsScreen contentStyle={{ paddingTop: 20 }}>
      <Stack.Screen options={{ title: t("widgetSettingPage.title") }} />
      <SettingsSection>
        <SettingsSwitchRow
          label={t("widgetSettingPage.enable")}
          checked={enabled}
          showBorder
          onCheckedChange={setEnabled}
        />
        <SettingsSwitchRow
          label={t("widgetSettingPage.showHistory")}
          checked={showBrowsingHistory}
          disabled={!enabled}
          onCheckedChange={setShowBrowsingHistory}
        />
      </SettingsSection>

      <SettingsSection title={t("widgetSettingPage.statusSection")}>
        <SettingsRow label={t("widgetSettingPage.statusLabel")} value={t("widgetSettingPage.statusValue")} />
      </SettingsSection>
    </SettingsScreen>
  );
}
