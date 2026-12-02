import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Animated,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TipBubble } from "@/constants/theme";

type ToastPosition = "top" | "center" | "bottom";

type ToastOptions = {
  message: string;
  duration?: number;
  position?: ToastPosition;
};

type ToastInput = string | ToastOptions;

type ToastContextValue = {
  showToast: (input: ToastInput) => void;
  hideToast: () => void;
};

const DEFAULT_DURATION = 2000;
const NETWORK_NOTICE_DURATION = 2400;
// 断网时一批请求会一起失败：网络提示在冷却期内只出现一次，
// 它还在屏上的这段时间，页面自己的「操作失败」也让位，否则会一条接一条地闪。
const NETWORK_NOTICE_COOLDOWN = 6000;
const NETWORK_NOTICE_MUTE = NETWORK_NOTICE_DURATION;
let networkNoticeAt = 0;
let suppressUntil = 0;
const ToastContext = createContext<ToastContextValue | null>(null);

let toastHandler: ToastContextValue | null = null;

export const toast = {
  show(input: ToastInput) {
    toastHandler?.showToast(input);
  },
  /** 断网专用：带冷却，连着的失败只弹一条 */
  showNetwork(message: string) {
    // Provider 还没挂上（冷启动最早期）就别占用冷却，等真的能弹时再算
    if (!toastHandler) return;

    const now = Date.now();
    if (now - networkNoticeAt < NETWORK_NOTICE_COOLDOWN) return;
    networkNoticeAt = now;
    toastHandler?.showToast({ message, duration: NETWORK_NOTICE_DURATION });
    // 必须放在 showToast 之后，否则这一条自己也会被让位规则挡掉
    suppressUntil = now + NETWORK_NOTICE_MUTE;
  },
  hide() {
    toastHandler?.hideToast();
  },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const opacity = useMemo(() => new Animated.Value(0), []);
  const translateY = useMemo(() => new Animated.Value(8), []);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [options, setOptions] = useState<ToastOptions | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const hideToast = useCallback(() => {
    clearTimer();
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 0,
        duration: 160,
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 8,
        duration: 160,
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished) setOptions(null);
    });
  }, [clearTimer, opacity, translateY]);

  const showToast = useCallback(
    (input: ToastInput) => {
      // 网络提示刚出现，同一批失败请求的后续文案一律让位
      if (Date.now() < suppressUntil) return;

      const nextOptions =
        typeof input === "string" ? { message: input } : input;
      // 空串不弹：断网文案已经由 showNetwork 统一出过，调用方拿到的可能是空串
      if (!nextOptions.message.trim()) return;

      clearTimer();
      setOptions(nextOptions);
      opacity.stopAnimation();
      translateY.stopAnimation();
      opacity.setValue(0);
      translateY.setValue(8);

      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start();

      timerRef.current = setTimeout(
        hideToast,
        nextOptions.duration ?? DEFAULT_DURATION,
      );
    },
    [clearTimer, hideToast, opacity, translateY],
  );

  useEffect(() => {
    toastHandler = { showToast, hideToast };
    return () => {
      if (toastHandler?.showToast === showToast) toastHandler = null;
      clearTimer();
    };
  }, [clearTimer, hideToast, showToast]);

  const position = options?.position ?? "center";
  const positionStyle = getPositionStyle(position, insets.top, insets.bottom);

  return (
    <ToastContext.Provider value={{ showToast, hideToast }}>
      {children}
      <View pointerEvents="none" style={[styles.layer, positionStyle]}>
        {options ? (
          <Animated.View
            style={[
              styles.toast,
              {
                opacity,
                transform: [{ translateY }],
              },
            ]}
          >
            <Text style={styles.message}>{options.message}</Text>
          </Animated.View>
        ) : null}
      </View>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}

function getPositionStyle(
  position: ToastPosition,
  topInset: number,
  bottomInset: number,
): ViewStyle {
  if (position === "top") {
    return {
      top: topInset + 56,
      justifyContent: "flex-start",
    };
  }

  // bottom
  if (position === "bottom") {
    return {
      bottom: bottomInset + 64,
      justifyContent: "flex-end",
    };
  }

  return {
    top: 0,
    bottom: 0,
    justifyContent: "center",
  };
}

const styles = StyleSheet.create({
  layer: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: "center",
    paddingHorizontal: 24,
    zIndex: 9999,
    elevation: 9999,
  },
  toast: {
    maxWidth: "100%",
    minHeight: 44,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: TipBubble.backgroundColor,
    alignItems: "center",
    justifyContent: "center",
  },
  message: {
    color: TipBubble.color,
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },
});
