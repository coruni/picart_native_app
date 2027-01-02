import * as SplashScreen from "expo-splash-screen";
import LottieView from "lottie-react-native";
import { useCallback, useEffect, useState } from "react";
import { Animated, StyleSheet, useColorScheme } from "react-native";

const source = require("@/assets/animations/staring-splash.json");

export default function StartupSplash({ ready }: { ready: boolean }) {
  const dark = useColorScheme() === "dark";
  const [opacity] = useState(() => new Animated.Value(1));
  const [finished, setFinished] = useState(false);
  const [hidden, setHidden] = useState(false);
  const finish = useCallback(() => setFinished(true), []);
  const onFinish = useCallback((cancelled: boolean) => {
    if (!cancelled) setFinished(true);
  }, []);

  useEffect(() => {
    // 播放器未回调时也能进入首页。
    const timer = setTimeout(finish, 2400);
    return () => clearTimeout(timer);
  }, [finish]);

  useEffect(() => {
    if (!ready || !finished) return;
    const fade = Animated.timing(opacity, {
      toValue: 0,
      duration: 180,
      useNativeDriver: true,
    });
    fade.start(({ finished }) => {
      if (finished) setHidden(true);
    });
    return () => fade.stop();
  }, [ready, finished, opacity]);

  if (hidden) return null;
  return (
    <Animated.View
      onLayout={() => SplashScreen.hide()}
      accessibilityViewIsModal
      style={[
        styles.overlay,
        { backgroundColor: dark ? "#000000" : "#F5F7FF", opacity },
      ]}
    >
      <LottieView
        source={source}
        style={styles.logo}
        autoPlay
        loop={false}
        onAnimationFinish={onFinish}
        onAnimationFailure={finish}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 100,
    alignItems: "center",
    justifyContent: "center",
  },
  logo: { width: 200, height: 200 },
});
