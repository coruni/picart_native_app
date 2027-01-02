import Svg, { Path } from "react-native-svg";
import { Image } from "expo-image";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

export function VideoPlayIcon({ compact = false }: { compact?: boolean }) {
  const size = compact ? 17 : 28;
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40">
      {/* 圆耳尖和脸颊连成一条轮廓，中间镂空播放三角。 */}
      <Path
        fill="#FFFFFF"
        fillRule="evenodd"
        d="M4.5 18 C4.5 14 4 8 5.2 4.8 Q6 2.5 8.4 3.8 L16 9 Q20 8 24 9 L31.6 3.8 Q34 2.5 34.8 4.8 C36 8 35.5 14 35.5 18 Q37 21 36.5 24.5 C35.5 32 29 36 20 36 C11 36 4.5 32 3.5 24.5 Q3 21 4.5 18 Z M15 16.1 Q15 13.7 17.2 15 L27.4 21 Q29.4 22.2 27.4 23.4 L17.2 29.4 Q15 30.7 15 28.3 Z"
      />
    </Svg>
  );
}

export function VideoPlayBadge({ uri, compact = false }: { uri?: string; compact?: boolean }) {
  const [bounds, setBounds] = useState<{ width: number; height: number }>();
  return (
    <View
      pointerEvents="none"
      style={styles.overlay}
      onLayout={({ nativeEvent: { layout: { width, height } } }) => {
        setBounds((prev) => prev?.width === width && prev.height === height ? prev : { width, height });
      }}
    >
      <View style={[videoControlStyle, compact && styles.compact]}>
        {/* 以封面原布局居中裁切，模糊范围只覆盖按钮。 */}
        {uri && bounds && (
          <Image
            source={uri}
            style={[styles.blur, bounds]}
            recyclingKey={uri}
            cachePolicy="memory-disk"
            contentFit="cover"
            blurRadius={compact ? 8 : 14}
            transition={0}
          />
        )}
        <View style={styles.tint} />
        <VideoPlayIcon compact={compact} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: "center",
    alignItems: "center",
  },
  control: {
    alignSelf: "center",
    width: 48,
    height: 48,
    borderRadius: 24,
    overflow: "hidden",
    backgroundColor: "rgba(0,0,0,0.42)",
    alignItems: "center",
    justifyContent: "center",
  },
  blur: { position: "absolute" },
  tint: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,0.32)" },
  compact: { width: 30, height: 30, borderRadius: 15 },
});

export const videoControlStyle = styles.control;
