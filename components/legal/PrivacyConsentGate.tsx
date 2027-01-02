import { Markdown } from "@/components/rich-text/Markdown";
import Button from "@/components/ui/Button";
import ThemedText from "@/components/ui/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { getLocalAgreement, type LegalType } from "@/locales/legal";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { BackHandler, Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function PrivacyConsentGate({ onAgree }: { onAgree: () => void }) {
  const { theme, isDark } = useTheme();
  const { t, i18n } = useTranslation();
  const [viewing, setViewing] = useState<LegalType | null>(null);
  const [declined, setDeclined] = useState(false);
  const linkColor = isDark ? "#A6B7FF" : "#4058C8";

  useEffect(() => {
    if (!viewing) return;
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      setViewing(null);
      return true;
    });
    return () => listener.remove();
  }, [viewing]);

  return (
    <SafeAreaView
      style={[styles.root, { backgroundColor: theme.background }]}
      onLayout={() => SplashScreen.hide()}
    >
      <View style={styles.frame}>
        <View style={[styles.card, { backgroundColor: theme.card }]}>
          {viewing ? (
            <>
              <View style={[styles.header, { borderBottomColor: theme.border }]}>
                <ThemedText accessibilityRole="header" fontWeight="600" size={16} style={styles.shrink}>
                  {t(viewing === "privacy" ? "privacyGate.privacy" : "privacyGate.terms")}
                </ThemedText>
                <Pressable accessibilityRole="button" hitSlop={12} onPress={() => setViewing(null)}>
                  <ThemedText size={15} color={linkColor}>{t("privacyGate.close")}</ThemedText>
                </Pressable>
              </View>
              <ScrollView key={viewing} style={styles.shrink} contentContainerStyle={styles.document}>
                <Markdown source={getLocalAgreement(viewing, i18n.language.startsWith("zh") ? "zh" : "en")} />
              </ScrollView>
            </>
          ) : (
            <ScrollView key={declined ? "declined" : "welcome"} style={styles.shrink} contentContainerStyle={styles.body}>
              <Image accessible={false} source={require("@/assets/images/staring-logo.png")} style={styles.logo} />
              <ThemedText accessibilityRole="header" fontWeight="700" size={21} style={styles.title}>
                {t(declined ? "privacyGate.declinedTitle" : "privacyGate.title")}
              </ThemedText>
              <ThemedText size={14} lineHeight={23}>
                {t(declined ? "privacyGate.declinedMessage" : "privacyGate.intro")}
              </ThemedText>
              {!declined && (
                <ThemedText size={14} lineHeight={23} style={styles.permissions}>
                  {t("privacyGate.permissions")}
                </ThemedText>
              )}
              <View style={styles.links}>
                {(["terms", "privacy"] as const).map((type) => (
                  <Pressable key={type} accessibilityRole="link" style={styles.link} onPress={() => setViewing(type)}>
                    <ThemedText size={14} fontWeight="600" color={linkColor}>
                      {t(type === "privacy" ? "privacyGate.privacy" : "privacyGate.terms")}
                    </ThemedText>
                  </Pressable>
                ))}
              </View>
              {declined ? (
                <Button fullWidth variant="outline" label={t("privacyGate.review")} onPress={() => setDeclined(false)} />
              ) : (
                <>
                  <Button fullWidth label={t("privacyGate.agree")} onPress={onAgree} />
                  <Button fullWidth variant="ghost" tone="neutral" label={t("privacyGate.disagree")} onPress={() => setDeclined(true)} />
                </>
              )}
            </ScrollView>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  frame: { flex: 1, alignItems: "center", justifyContent: "center", padding: 20 },
  card: { width: "100%", maxWidth: 420, maxHeight: "100%", borderRadius: 24, overflow: "hidden" },
  shrink: { flexShrink: 1 },
  body: { padding: 24, paddingBottom: 16 },
  logo: { width: 76, height: 76, alignSelf: "center" },
  title: { textAlign: "center", marginTop: 8, marginBottom: 16 },
  permissions: { marginTop: 8 },
  links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", marginVertical: 10 },
  link: { minHeight: 44, paddingHorizontal: 10, justifyContent: "center" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    padding: 18,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  document: { padding: 20 },
});
