import ThemedText from "@/components/ui/ThemedText";
import { useTranslation } from "react-i18next";
import { StyleSheet } from "react-native";

export default function AppBrand() {
  const { t } = useTranslation();
  const appName = t("settingsPage.appFallbackName");

  return (
    <ThemedText
      testID="app-brand"
      size={32}
      fontWeight="800"
      style={styles.name}
    >
      {appName}
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  name: {
    textAlign: "center",
  },
});
