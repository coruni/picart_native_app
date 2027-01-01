import { useCallback, useMemo, useState } from "react";
import { Animated, Easing } from "react-native";

export function useDialogMotion() {
  const [motion] = useState(() => new Animated.Value(0));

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

  const animateOut = useCallback((onClosed: () => void) => {
    motion.stopAnimation();
    Animated.timing(motion, {
      toValue: 0,
      duration: 140,
      easing: Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) onClosed();
    });
  }, [motion]);

  const cardMotion = useMemo(() => ({
    transform: [
      { scale: motion.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
      { translateY: motion.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) },
    ],
  }), [motion]);

  return { motion, cardMotion, animateIn, animateOut };
}
