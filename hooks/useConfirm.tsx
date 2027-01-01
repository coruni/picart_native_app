import ThemedText from "@/components/ui/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import React, {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Animated, Easing, Modal, Pressable, StyleSheet, View } from "react-native";

type ConfirmOptions = {
  title: string;
  message: string;
  confirmText: string;
  onConfirm: () => void | Promise<void>;
  onCancel?: () => void;
};

type ConfirmContextValue = {
  confirm: (options: ConfirmOptions) => void;
  dismiss: () => void;
  visible: boolean;
  consumeCancelCloseGuard: () => boolean;
};

const ConfirmContext = createContext<ConfirmContextValue | null>(null);

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const [motion] = useState(() => new Animated.Value(0));
  const optionsRef = useRef<ConfirmOptions | null>(null);

  const closeDialog = useCallback(() => {
    motion.stopAnimation();
    Animated.timing(motion, {
      toValue: 0,
      duration: 140,
      easing: Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        setVisible(false);
        setOptions(null);
      }
    });
  }, [motion]);

  const animateIn = useCallback(() => {
    motion.stopAnimation();
    motion.setValue(0);
    Animated.timing(motion, {
      toValue: 1,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [motion]);
  const cancelCloseGuardUntilRef = useRef(0);

  const confirm = useCallback((options: ConfirmOptions) => {
    motion.stopAnimation();
    optionsRef.current = options;
    setOptions(options);
    setVisible(true);
    if (visible) animateIn();
  }, [animateIn, motion, visible]);

  const handleCancel = useCallback(() => {
    const currentOptions = optionsRef.current;
    cancelCloseGuardUntilRef.current = Date.now() + 300;
    optionsRef.current = null;
    if (!currentOptions) return;
    closeDialog();
    currentOptions.onCancel?.();
  }, [closeDialog]);

  const handleConfirm = useCallback(async () => {
    const currentOptions = optionsRef.current;
    cancelCloseGuardUntilRef.current = 0;
    optionsRef.current = null;
    if (!currentOptions) return;
    closeDialog();
    await currentOptions.onConfirm();
  }, [closeDialog]);

  const consumeCancelCloseGuard = useCallback(() => {
    if (Date.now() > cancelCloseGuardUntilRef.current) {
      return false;
    }

    cancelCloseGuardUntilRef.current = 0;
    return true;
  }, []);

  return (
    <ConfirmContext.Provider
      value={{
        confirm,
        dismiss: handleCancel,
        visible,
        consumeCancelCloseGuard,
      }}
    >
      {children}
      <Modal
        visible={visible}
        transparent
        animationType="none"
        onShow={animateIn}
        hardwareAccelerated
        onRequestClose={handleCancel}
      >
        <Animated.View style={[styles.overlay, { opacity: motion }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={handleCancel} />
          <Animated.View
            style={[
              styles.card,
              { backgroundColor: theme.card },
              {
                transform: [
                  { scale: motion.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
                  { translateY: motion.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) },
                ],
              },
            ]}
          >
            <View style={styles.header}>
              <ThemedText fontWeight="600" size={16}>
                {options?.title}
              </ThemedText>
            </View>
            <ThemedText size={14} color={theme.secondary} style={styles.body}>
              {options?.message}
            </ThemedText>
            <View style={styles.actions}>
              <Pressable
                style={({ pressed }) => [
                  styles.btn,
                  { opacity: pressed ? 0.75 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] },
                  {
                    borderColor: "transparent",
                    backgroundColor: theme.primary + "26",
                  },
                ]}
                onPress={handleCancel}
              >
                <ThemedText size={15} color={theme.primary} numberOfLines={1}>
                  {t("cancel")}
                </ThemedText>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.btn,
                  { opacity: pressed ? 0.75 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] },
                  {
                    backgroundColor: theme.primary,
                    borderColor: theme.primary,
                  },
                ]}
                onPress={handleConfirm}
              >
                <ThemedText
                  size={15}
                  color="white"
                  fontWeight="600"
                  numberOfLines={1}
                >
                  {options?.confirmText}
                </ThemedText>
              </Pressable>
            </View>
          </Animated.View>
        </Animated.View>
      </Modal>
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error("useConfirm must be used within ConfirmProvider");
  return ctx;
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 28,
  },
  card: {
    width: "100%",
    borderRadius: 14,
    overflow: "hidden",
  },
  header: {
    paddingTop: 20,
    paddingBottom: 8,
    paddingHorizontal: 20,
    alignItems: "center",
  },
  body: {
    paddingHorizontal: 20,
    textAlign: "center",
    lineHeight: 20,
  },
  actions: {
    gap: 12,
    flexDirection: "row",
    paddingHorizontal: 20,
    paddingVertical: 20,
  },
  btn: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 40,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
