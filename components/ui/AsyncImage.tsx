import imageError from "@/assets/images/placeholder/photo-error.png";
import imageLoading from "@/assets/images/placeholder/photo-loading.png";
import imagePlaceholder from "@/assets/images/placeholder/photo-default.png";
import { useTheme } from "@/hooks/useTheme";
import { Image, ImageProps } from "expo-image";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";

type AsyncImageProps = Omit<ImageProps, "placeholder"> & {
  placeholder?: ImageProps["placeholder"];
  errorImage?: ImageProps["source"];
  showLoading?: boolean;
  loadingComponent?: React.ReactNode;
  errorComponent?: React.ReactNode;
};

const LOADING_SKELETON_DELAY = 120;
const MAX_CACHED_IMAGE_KEYS = 500;
const loadedImageSourceKeys = new Set<string>();

function pruneLoadedKeys() {
  if (loadedImageSourceKeys.size > MAX_CACHED_IMAGE_KEYS) {
    const keysToDelete = Array.from(loadedImageSourceKeys).slice(
      0,
      loadedImageSourceKeys.size - MAX_CACHED_IMAGE_KEYS,
    );
    keysToDelete.forEach((key) => loadedImageSourceKeys.delete(key));
  }
}

function hasImageSource(source: ImageProps["source"]): boolean {
  if (!source) return false;
  if (typeof source === "string") return source.trim().length > 0;
  if (Array.isArray(source)) return source.some(hasImageSource);
  if (typeof source === "object") {
    if ("nativeRefType" in source) return true;
    return ["uri", "blurhash", "thumbhash"].some((key) => {
      const value = (source as Record<string, unknown>)[key];
      return typeof value === "string" && value.trim().length > 0;
    });
  }
  return true;
}

/**
 * 把 `{ uri }` 这类每帧新建的对象收敛成同一个引用。
 *
 * expo-image 按 source 对象是否变化决定要不要重新解析图片：调用方写
 * `source={{ uri }}` 时每次 render 都是新对象，图片会重新走一遍解码，
 * 已经在屏上的封面就会闪一下。这里按 uri 字符串缓存对象，值不变就复用。
 */
const stableSourceCache = new Map<string, ImageProps["source"]>();

function stabilizeSource(source: ImageProps["source"]): ImageProps["source"] {
  if (!source || typeof source !== "object" || Array.isArray(source)) return source;
  if (!("uri" in source)) return source;
  const uri = (source as { uri?: unknown }).uri;
  if (typeof uri !== "string" || !uri.trim()) return source;

  const cached = stableSourceCache.get(uri);
  // 只有「仅带 uri」的简单 source 才复用：带 headers 等额外字段的必须按原样传
  const isPlainSource = Object.keys(source).every((key) => key === "uri");
  if (!isPlainSource) return source;
  if (cached) return cached;

  stableSourceCache.set(uri, source);
  if (stableSourceCache.size > MAX_CACHED_IMAGE_KEYS) {
    const oldest = stableSourceCache.keys().next().value;
    if (oldest !== undefined) stableSourceCache.delete(oldest);
  }
  return source;
}

function getImageSourceKey(source: ImageProps["source"]): string | null {
  if (!source) return null;
  if (typeof source === "string") return source.trim() || null;
  if (typeof source === "number") return `asset:${source}`;
  if (Array.isArray(source)) {
    const keys = source.map(getImageSourceKey).filter(Boolean);
    return keys.length ? keys.join("|") : null;
  }
  if (typeof source === "object" && "uri" in source) {
    const uri = (source as { uri?: unknown }).uri;
    if (typeof uri === "string") return uri.trim() || null;
  }
  return String(source);
}

// 静态骨架：列表里每张图都跑一个无限循环动画会让主线程持续产生动画帧，而骨架本身只需覆盖「加载中的空白」，用不透明纯色块即可。
function ImageSkeleton() {
  const { theme } = useTheme();
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: theme.muted }]}
    />
  );
}

const ImageRequest: React.FC<AsyncImageProps> = ({
  placeholder = imagePlaceholder,
  errorImage = imageError,
  showLoading = true,
  loadingComponent,
  errorComponent,
  style,
  source,
  transition,
  recyclingKey,
  onLoadStart,
  onLoad,
  onError,
  ...rest
}) => {
  const [failed, setFailed] = useState(false);
  const [retried, setRetried] = useState(false);
  const [loadingKey, setLoadingKey] = useState<string>();
  const loadingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hasSource = hasImageSource(source);
  const loadingImage = placeholder === imagePlaceholder ? imageLoading : placeholder;
  const imageSource = stabilizeSource(hasSource ? source : placeholder ?? errorImage);
  const sourceKey = getImageSourceKey(imageSource) ?? undefined;
  const retryPending = failed && !retried && /^https?:\/\//i.test(sourceKey ?? "");
  const hasError = hasSource && failed && !retryPending;

  // 同一张网络图片最多重试一次。切换图片或离开列表时取消等待。
  useEffect(() => {
    if (!retryPending) return;
    const timer = setTimeout(() => {
      setFailed(false);
      setRetried(true);
    }, 600);
    return () => clearTimeout(timer);
  }, [retryPending]);
  // 会话内已加载过：跳过骨架、跳过淡入，直接显示（滚动回收复用时最常见）
  const hasLoadedSource = sourceKey
    ? loadedImageSourceKeys.has(sourceKey)
    : false;
  const shouldShowLoading = showLoading && hasSource && !hasLoadedSource;
  // 原生占位图已经覆盖加载期，只有自定义加载层或未提供占位图时才需要骨架。
  const needsOverlay = shouldShowLoading && (loadingComponent != null || !placeholder);
  const showSkeleton = needsOverlay && !!sourceKey && loadingKey === sourceKey && !hasError;

  const clearLoadingTimer = useCallback(() => {
    if (loadingTimerRef.current) {
      clearTimeout(loadingTimerRef.current);
      loadingTimerRef.current = null;
    }
  }, []);

  const handleLoadStart = useCallback(() => {
    clearLoadingTimer();
    setFailed(false);
    setLoadingKey(undefined);
    if (!needsOverlay) return;

    loadingTimerRef.current = setTimeout(() => {
      setLoadingKey(sourceKey);
    }, LOADING_SKELETON_DELAY);
  }, [clearLoadingTimer, needsOverlay, sourceKey]);

  const handleLoad = useCallback(() => {
    clearLoadingTimer();
    // 只记录真实图片的 key，占位图不算「已加载」，否则无图卡片会命中错误分支
    if (hasSource && sourceKey) {
      loadedImageSourceKeys.add(sourceKey);
      pruneLoadedKeys();
    }
    setFailed(false);
    setLoadingKey(undefined);
  }, [clearLoadingTimer, hasSource, sourceKey]);

  const handleError = useCallback(() => {
    clearLoadingTimer();
    if (sourceKey) loadedImageSourceKeys.delete(sourceKey);
    setLoadingKey(undefined);
    setFailed(true);
  }, [clearLoadingTimer, sourceKey]);

  useEffect(() => clearLoadingTimer, [clearLoadingTimer]);

  const resolvedTransition =
    transition ??
    (Platform.OS === "android" || hasLoadedSource
      ? 0
      : { duration: 200, effect: "cross-dissolve" as const });

  return (
    <View style={[style, styles.container]}>
      <Image
        {...rest}
        key={retried ? "retry" : "initial"}
        source={imageSource}
        contentFit={!hasSource && placeholder === imagePlaceholder ? "contain" : rest.contentFit}
        placeholder={showLoading && hasSource ? loadingImage : undefined}
        placeholderContentFit={rest.placeholderContentFit ?? "contain"}
        cachePolicy="memory-disk"
        transition={resolvedTransition}
        recyclingKey={recyclingKey ?? sourceKey}
        style={[
          StyleSheet.absoluteFill,
          style,
          // 失败时保留原 source 不切换，否则 errorImage 的 onLoadStart 会把 hasError 重置回 false
          hasError ? styles.hidden : null,
        ]}
        onLoadStart={() => {
          handleLoadStart();
          onLoadStart?.();
        }}
        onLoad={(event) => {
          handleLoad();
          onLoad?.(event);
        }}
        onError={(event) => {
          handleError();
          onError?.(event);
        }}
      />

      {hasError ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {errorComponent ?? (
            <Image
              cachePolicy="memory-disk"
              source={errorImage}
              contentFit={errorImage === imageError ? "contain" : rest.contentFit ?? "contain"}
              style={StyleSheet.absoluteFill}
            />
          )}
        </View>
      ) : null}

      {showSkeleton ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {loadingComponent ?? <ImageSkeleton />}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    overflow: "hidden",
  },
  hidden: {
    opacity: 0,
  },
});

// 列表复用时隔离不同图片的定时器、失败状态和原生回调。
export default function AsyncImage(props: AsyncImageProps) {
  return <ImageRequest key={getImageSourceKey(props.source)} {...props} />;
}
