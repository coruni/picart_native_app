import avatarPlaceholder from "@/assets/images/placeholder/avatar_placeholder.webp";
import AsyncImage from "./AsyncImage";
import { useTheme } from "@/hooks/useTheme";
import { getImageUrl, type ImageSource } from "@/lib/image";
import { Image } from "expo-image";
import { memo, useMemo } from "react";
import { StyleSheet, View } from "react-native";

interface AvatarProps {
  uri?: ImageSource;
  size?: number;
  border?: boolean | number;
  avatarFrameUri?: ImageSource;
  rounded?: boolean;
}

export function Avatar({
  uri,
  size = 24,
  avatarFrameUri,
  rounded = true,
  border = true,
}: AvatarProps) {
  const { theme } = useTheme();
  const borderWidth = typeof border === "number" ? border : border ? StyleSheet.hairlineWidth : 0;
  const borderRadius = rounded ? size / 2 : 8;
  // 稳定 source，避免重渲染时重复加载；头像始终取 large。
  const imageSource = useMemo(() => {
    const url = getImageUrl(uri, "large");
    return url ? { uri: url } : avatarPlaceholder;
  }, [uri]);
  const frameSource = useMemo(() => {
    const url = getImageUrl(avatarFrameUri, "large");
    return url ? { uri: url } : null;
  }, [avatarFrameUri]);

  return (
    <View
      style={[
        styles.container,
        {
          width: size,
          height: size,
          borderRadius,
        },
      ]}
    >
      <AsyncImage
        source={imageSource}
        placeholder={avatarPlaceholder}
        errorImage={avatarPlaceholder}
        placeholderContentFit="cover"
        style={{ width: size, height: size, borderRadius }}
        contentFit="cover"
        cachePolicy="memory-disk"
        transition={0}
      />

      {borderWidth > 0 && (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { borderRadius, borderWidth, borderColor: borderWidth > 1 ? theme.card : theme.border },
          ]}
        />
      )}

      {frameSource && (
        <Image
          source={frameSource}
          style={{
            position: "absolute",
            width: size * 1.3 - 2.6,
            height: size * 1.3 - 2.6,
            borderRadius: size / 6,
          }}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={0}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    justifyContent: "center",
    alignItems: "center",
  },
});

export default memo(Avatar);
