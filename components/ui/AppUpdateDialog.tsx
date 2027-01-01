import { useDialogMotion } from "@/hooks/useDialogMotion";
import { useRef } from "react";
import { useTheme } from "@/hooks/useTheme";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useTranslation } from "react-i18next";
import { Animated, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import Svg, { Circle, Ellipse, Path } from "react-native-svg";
import ThemedText from "./ThemedText";

type Props = {
  version: string;
  notes: string[];
  onClose: () => void;
  onUpdate: () => void;
};

export default function AppUpdateDialog({ version, notes, onClose, onUpdate }: Props) {
  const { theme, isDark } = useTheme();
  const { t } = useTranslation();
  const { motion, cardMotion, animateIn, animateOut } = useDialogMotion();
  const closing = useRef(false);
  const dismiss = (afterClose: () => void) => {
    if (closing.current) return;
    closing.current = true;
    animateOut(afterClose);
  };
  const cancel = () => dismiss(onClose);
  const accent = isDark ? "#a5b4ff" : "#5169dc";
  return (
    <Modal
      transparent
      animationType="none"
      hardwareAccelerated
      statusBarTranslucent
      navigationBarTranslucent
      onShow={animateIn}
      onRequestClose={cancel}
    >
      <Animated.View style={[styles.overlay, { opacity: motion }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={cancel} accessibilityLabel={t("appUpdate.later")} />
        <Animated.View style={[styles.card, { backgroundColor: theme.card }, cardMotion]}>
          <ScrollView bounces={false} style={styles.scroll} showsVerticalScrollIndicator={false}>
            <LinearGradient
              colors={isDark ? ["#303966", theme.card] : ["#e2eaff", theme.card]}
              style={styles.hero}
            >
              <Svg width="100%" height={136} viewBox="0 0 344 136" style={StyleSheet.absoluteFill}>
                <Ellipse cx={172} cy={71} rx={135} ry={31} rotation={-12} origin="172,71" stroke={isDark ? "#6978ac" : "#bccdff"} fill="none" />
                <Circle cx={60} cy={111} r={5} fill="#65d9bd" />
                <Circle cx={279} cy={30} r={6} fill="#849dff" />
                <Circle cx={94} cy={43} r={2.5} fill="#9cabff" />
                <Path d="M75 48Q76 59 86 60Q76 61 75 72Q74 61 64 60Q74 59 75 48Z" fill="#8498ff" />
                <Path d="M260 86Q261 95 269 96Q261 97 260 106Q259 97 251 96Q259 95 260 86Z" fill="#65d9bd" />
              </Svg>
              <View style={styles.logoTile}>
                <Image source={require("@/assets/images/staring-logo.png")} style={styles.logo} />
              </View>
            </LinearGradient>
            <View style={styles.heading}>
              <ThemedText accessibilityRole="header" size={22} fontWeight="700">{t("appUpdate.title")}</ThemedText>
              <View style={[styles.version, { backgroundColor: theme.primary + "1A" }]}>
                <ThemedText color={accent} fontWeight="600" size={13}>{version.replace(/^v?/i, "v")}</ThemedText>
              </View>
            </View>
            <View style={styles.notes}>
              {notes.map((note, index) => (
                <View key={index} style={styles.row}>
                  <View style={[styles.dot, { backgroundColor: theme.primary }]} />
                  <ThemedText size={14} lineHeight={22} color={isDark ? "#ccd2e3" : "#475569"} style={styles.note}>
                    {note}
                  </ThemedText>
                </View>
              ))}
            </View>
          </ScrollView>
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              onPress={() => dismiss(onUpdate)}
              style={({ pressed }) => [styles.update, { backgroundColor: theme.primary, opacity: pressed ? 0.8 : 1 }]}
            >
              <ThemedText color="white" size={16} fontWeight="600">{t("appUpdate.now")}</ThemedText>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={cancel} style={styles.later}>
              <ThemedText size={14} color={theme.mutedForeground}>{t("appUpdate.later")}</ThemedText>
            </Pressable>
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(10,16,36,0.48)", justifyContent: "center", alignItems: "center", padding: 24 },
  card: { width: "100%", maxWidth: 344, maxHeight: "90%", borderRadius: 24, overflow: "hidden" },
  scroll: { flexGrow: 0, flexShrink: 1 },
  hero: { height: 136, justifyContent: "center", alignItems: "center" },
  logoTile: {
    width: 76, height: 76, borderRadius: 21, backgroundColor: "white",
    transform: [{ rotate: "-9deg" }], boxShadow: "0 9px 20px rgba(67,93,177,0.17)",
  },
  logo: { width: 76, height: 76 },
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "center", flexWrap: "wrap", gap: 10, paddingHorizontal: 16 },
  version: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 9 },
  notes: { paddingHorizontal: 25, paddingTop: 22, gap: 10 },
  row: { flexDirection: "row", gap: 10 },
  dot: { width: 5, height: 5, marginTop: 9, borderRadius: 3 },
  note: { flex: 1 },
  actions: { paddingHorizontal: 22, paddingTop: 24, paddingBottom: 6 },
  update: { minHeight: 48, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  later: { minHeight: 50, alignItems: "center", justifyContent: "center" },
});
