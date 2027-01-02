import { LinearGradient } from "expo-linear-gradient";
import AsyncImage from "@/components/ui/AsyncImage";
import type { ImageData } from "@/types/api";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { VideoPlayBadge } from "./VideoPlayBadge";

// 列表回收后直接使用上次解码的比例，避免竖图再次从横屏高度展开。
const MAX_PORTRAIT_HEIGHT = 280;
const ratios = new Map<string, number>();

function aspectRatio({ width, height }: Pick<ImageData, "width" | "height">) {
  if (!width || !height) return;
  const ratio = width / height;
  return Number.isFinite(ratio) && ratio > 0 ? ratio : undefined;
}

export function VideoCover({ uri, cover }: { uri?: string; cover?: ImageData | string }) {
  const declared = typeof cover === "object" && cover ? aspectRatio(cover) : undefined;
  const [measured, setMeasured] = useState(() => uri ? ratios.get(uri) : undefined);
  const ratio = declared ?? measured ?? 16 / 9;

  if (!uri) {
    return (
      <LinearGradient colors={["#25324B", "#435779"]} style={[styles.frame, { aspectRatio: 16 / 9 }]}>
        <VideoPlayBadge />
      </LinearGradient>
    );
  }

  return (
    <View style={[styles.frame, ratio < 1 && { maxWidth: MAX_PORTRAIT_HEIGHT * ratio, maxHeight: MAX_PORTRAIT_HEIGHT }]}>
      <AsyncImage
        source={uri}
        style={{ width: "100%", aspectRatio: ratio }}
        contentFit="cover"
        onLoad={({ source }) => {
          if (declared) return;
          const next = aspectRatio(source);
          if (!next || measured === next) return;
          ratios.set(uri, next);
          if (ratios.size > 300) {
            const oldest = ratios.keys().next().value;
            if (oldest !== undefined) ratios.delete(oldest);
          }
          setMeasured(next);
        }}
      />
      <VideoPlayBadge uri={uri} />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: "100%",
    alignSelf: "flex-start",
    borderRadius: 8,
    overflow: "hidden",
  },
});
