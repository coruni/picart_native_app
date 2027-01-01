import AsyncImage from "@/components/ui/AsyncImage";
import ThemedText from "@/components/ui/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { getImageUrl } from "@/lib/image";
import type { ImageSource } from "@/lib/image";
import Reanimated, {
  type FrameInfo,
  type SharedValue,
  useFrameCallback,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import Slider from "@react-native-community/slider";
import { useIsFocused } from "expo-router";
import * as ScreenOrientation from "expo-screen-orientation";
import { StatusBar } from "expo-status-bar";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import PauseIcon from "@hugeicons/core-free-icons/PauseIcon";
import PlayIcon from "@hugeicons/core-free-icons/PlayIcon";
import RotateCcwIcon from "@hugeicons/core-free-icons/RotateCcwIcon";
import HugeIcon from "@/components/ui/HugeIcon";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Modal,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Video, {
  type OnLoadData,
  type OnProgressData,
  type OnSeekData,
  type VideoRef,
} from "react-native-video";

type ArticleVideoPlayerProps = {
  videoUrl?: string | null;
  cover?: ImageSource;
};

function formatTime(value: number): string {
  const totalSeconds = Math.max(Math.floor(value || 0), 0);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes.toString().padStart(2, "0")}:${seconds
    .toString()
    .padStart(2, "0")}`;
}

const cornerStroke = {
  stroke: "currentColor",
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;
const enterFullscreenIcon = [
  ["path", { ...cornerStroke, d: "M3 9V3H9 M15 3H21V9 M21 15V21H15 M9 21H3V15" }],
] as const;
const exitFullscreenIcon = [
  ["path", { ...cornerStroke, d: "M3 9H9V3 M15 3V9H21 M21 15H15V21 M9 21V15H3" }],
] as const;

const SEEK_STEPS = 1000;
const PROGRESS_INTERVAL_MS = 100;

// 正常播放始终向前走，回调抖动只微调速度，不重置位置。
function advancePlayback(time: number, reference: number, dt: number) {
  "worklet";
  const drift = reference - time;
  const rate = 1 + Math.max(-0.15, Math.min(0.15, drift * 0.6));
  return time + dt * rate;
}

// 全屏和内嵌进度条各自测量宽度，共用播放时钟。
function SeekTrack({ progress, color }: { progress: SharedValue<number>; color: string }) {
  const seekWidth = useSharedValue(0);
  const fillStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: progress.get() }],
  }));
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.get() * seekWidth.get() }],
  }));
  return (
    <View
      pointerEvents="none"
      style={styles.seekTrack}
      onLayout={(event) => seekWidth.set(event.nativeEvent.layout.width)}
    >
      <Reanimated.View
        style={[styles.progressFill, { backgroundColor: color }, fillStyle]}
      />
      <Reanimated.View style={[StyleSheet.absoluteFill, thumbStyle]}>
        <View style={styles.seekThumb} />
      </Reanimated.View>
    </View>
  );
}

function ArticleVideoPlayer({ videoUrl, cover }: ArticleVideoPlayerProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const videoRef = useRef<VideoRef>(null);
  const progress = useSharedValue(0);
  const sample = useSharedValue(-1);
  const lastSample = useSharedValue(-1);
  const sampleFrame = useSharedValue(0);
  const isSeekingRef = useRef(false);
  const pendingSeek = useRef<{ target: number; until: number } | null>(null);
  const displayedSecond = useRef(0);
  const initialOrientationLockRef =
    useRef<ScreenOrientation.OrientationLock | null>(null);
  const [duration, setDuration] = useState(0);
  const [displayTime, setDisplayTime] = useState(0);
  const [fullscreenOrientation, setFullscreenOrientation] = useState<
    "landscape" | "portrait"
  >("portrait");
  const [inlineControlsVisible, setInlineControlsVisible] = useState(false);
  const [fullscreenControlsVisible, setFullscreenControlsVisible] =
    useState(true);
  const [paused, setPaused] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [stableFullscreenTopInset] = useState(() => insets.top);
  /** 全屏控件（顶栏 / 播放按钮 / 底栏）的统一显隐透明度，淡入淡出都走它 */
  const [chromeOpacity] = useState(() => new Animated.Value(1));
  // 追踪视频是否已加载完成
  const [isVideoLoaded, setIsVideoLoaded] = useState(false);
  // 追踪视频是否处于缓冲状态
  const [isBuffering, setIsBuffering] = useState(false);
  // 追踪视频是否播放完成（用于显示重播按钮）
  const [isEnded, setIsEnded] = useState(false);

  // 离开页面（push 评论详情等）自动暂停，回来自动续播
  const shouldBePaused = paused || !isFocused;

  const coverUrl = useMemo(() => getImageUrl(cover, "large"), [cover]);
  const fillStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: progress.get() }],
  }));
  const isFullscreenLandscape = fullscreenOrientation === "landscape";
  // 横屏时状态栏仍然占着顶部（沉浸是否生效跟 Modal / 机型有关），不能把 top 抹成 0，否则返回按钮直接顶进状态栏。
  const fullscreenTopInset = Math.max(
    insets.top,
    stableFullscreenTopInset,
    12,
  );
  // 横屏的挖孔 / 侧边手势条都在左右两侧，水平方向也要避开
  const fullscreenSideInset = isFullscreenLandscape
    ? Math.max(insets.left, insets.right)
    : 0;
  const fullscreenBottomInset = isFullscreenLandscape ? 0 : insets.bottom;
  const fullscreenTopHeight = fullscreenTopInset + 52;
  const fullscreenBottomHeight = fullscreenBottomInset + 56;

  const updateClock = useCallback((time: number, force = false) => {
    const second = Math.floor(time);
    if (force || displayedSecond.current !== second) {
      displayedSecond.current = second;
      setDisplayTime(time);
    }
  }, []);

  const running = isVideoLoaded && !shouldBePaused && !isBuffering && !isEnded;
  const tick = useCallback(({ timestamp, timeSincePreviousFrame }: FrameInfo) => {
    "worklet";
    const nativeTime = sample.get();
    if (nativeTime < 0 || duration <= 0) return;
    if (lastSample.get() !== nativeTime) {
      lastSample.set(nativeTime);
      sampleFrame.set(timestamp);
    }
    const age = timestamp - sampleFrame.get();
    // 回调长时间中断时停止外推，避免卡住或进入后台后仍然走时。
    if (age > 1000 || !timeSincePreviousFrame) return;
    const dt = Math.min(timeSincePreviousFrame, 50) / 1000;
    const next = advancePlayback(progress.get() * duration, nativeTime + age / 1000, dt);
    progress.set(Math.min(next / duration, 1));
  }, [duration, lastSample, progress, sample, sampleFrame]);
  const frames = useFrameCallback(tick, false);
  useEffect(() => {
    frames.setActive(running);
    if (!running) sample.set(-1);
  }, [frames, running, sample]);

  // 全屏控件整组淡入淡出：顶栏（返回）、中心播放键、底栏共用一个透明度，隐藏时再关掉 pointerEvents，避免透明按钮仍然吃点击。
  useEffect(() => {
    Animated.timing(chromeOpacity, {
      toValue: fullscreenControlsVisible ? 1 : 0,
      duration: 180,
      useNativeDriver: false,
    }).start();
  }, [chromeOpacity, fullscreenControlsVisible]);

  const handleLoad = useCallback((event: OnLoadData) => {
    setDuration(event.duration || 0);
    setIsVideoLoaded(true);
    setIsBuffering(false);
    const { width, height, orientation } = event.naturalSize;
    const isLandscape =
      orientation === "landscape" ||
      (width > 0 && height > 0 && width > height);
    setFullscreenOrientation(isLandscape ? "landscape" : "portrait");
  }, []);

  const handleLoadStart = useCallback(() => {
    pendingSeek.current = null;
    isSeekingRef.current = false;
    progress.set(0);
    updateClock(0, true);
    setDuration(0);
    setIsVideoLoaded(false);
    setIsBuffering(true);
    setIsEnded(false);
    setInlineControlsVisible(true);
  }, [progress, updateClock]);

  const handleProgress = useCallback(({ currentTime }: OnProgressData) => {
    if (isSeekingRef.current || isEnded || duration <= 0 || !Number.isFinite(currentTime)) return;
    const time = Math.max(0, Math.min(currentTime, duration));
    const pending = pendingSeek.current;
    if (pending) {
      // seek 发出后原生层可能还有上一位置的回调排队。
      if (Date.now() < pending.until && Math.abs(time - pending.target) > 0.5) return;
      pendingSeek.current = null;
    }
    updateClock(time);
    if (running) sample.set(time);
  }, [duration, isEnded, running, sample, updateClock]);

  const handleBuffer = useCallback((event: { isBuffering: boolean }) => {
    setIsBuffering(event.isBuffering);
  }, []);

  const lockFullscreenOrientation = useCallback(async () => {
    try {
      initialOrientationLockRef.current ??=
        await ScreenOrientation.getOrientationLockAsync();
      await ScreenOrientation.lockAsync(
        isFullscreenLandscape
          ? ScreenOrientation.OrientationLock.LANDSCAPE
          : ScreenOrientation.OrientationLock.PORTRAIT_UP,
      );
    } catch {
      initialOrientationLockRef.current = null;
    }
  }, [isFullscreenLandscape]);

  const restoreOrientationLock = useCallback(async () => {
    const initialOrientationLock = initialOrientationLockRef.current;
    initialOrientationLockRef.current = null;

    try {
      if (initialOrientationLock != null) {
        await ScreenOrientation.lockAsync(initialOrientationLock);
      } else {
        await ScreenOrientation.unlockAsync();
      }
    } catch {
      try {
        await ScreenOrientation.unlockAsync();
      } catch {
        // Some devices reject orientation changes while fullscreen is closing.
      }
    }
  }, []);

  const handleEnterFullscreen = useCallback(async () => {
    // 原生全屏 Dialog 负责显示画面（同一个播放实例，不重新加载），控件层等 Dialog 真正展示出来再开（见 handleFullscreenDidPresent）
    await lockFullscreenOrientation();
    videoRef.current?.presentFullscreenPlayer();
  }, [lockFullscreenOrientation]);

  /** 原生全屏 Dialog 已经显示：这时再开透明的控件层，层级才在它上面 */
  const handleFullscreenDidPresent = useCallback(() => {
    setFullscreenControlsVisible(true);
    // 上一次在全屏里把控件关掉后透明度可能是 0，进全屏先归位
    chromeOpacity.setValue(1);
    setFullscreen(true);
  }, [chromeOpacity]);

  const handleExitFullscreen = useCallback(() => {
    setFullscreen(false);
    videoRef.current?.dismissFullscreenPlayer();
  }, []);

  /** 原生 Dialog 关闭（自己按返回键 / 我们的按钮都走这里）：同步收起控件层并还方向 */
  const handleFullscreenWillDismiss = useCallback(() => {
    setFullscreen(false);
    void restoreOrientationLock();
  }, [restoreOrientationLock]);

  const handleTogglePlayback = useCallback(() => {
    setPaused((value) => !value);
  }, []);

  const handleEnd = useCallback(() => {
    const pending = pendingSeek.current;
    if (isSeekingRef.current) return;
    if (pending && Date.now() < pending.until && pending.target < duration - 0.5) return;
    pendingSeek.current = null;
    progress.set(1);
    updateClock(duration, true);
    setPaused(true);
    setIsEnded(true);
  }, [duration, progress, updateClock]);

  const handleSeekStart = useCallback(() => {
    isSeekingRef.current = true;
    pendingSeek.current = null;
    sample.set(-1);
    lastSample.set(-1);
  }, [lastSample, sample]);

  const handleSeekChange = useCallback((value: number) => {
    if (!isSeekingRef.current || duration <= 0) return;
    progress.set(Math.max(0, Math.min(value / duration, 1)));
    updateClock(value);
  }, [duration, progress, updateClock]);

  const handleSeekComplete = useCallback((value: number) => {
    const target = Math.max(0, Math.min(value, duration));
    isSeekingRef.current = false;
    pendingSeek.current = { target, until: Date.now() + 1500 };
    sample.set(-1);
    progress.set(duration > 0 ? target / duration : 0);
    updateClock(target, true);
    setIsEnded(false);
    videoRef.current?.seek(target);
  }, [duration, progress, sample, updateClock]);

  const handleSeek = useCallback(({ currentTime, seekTime }: OnSeekData) => {
    const pending = pendingSeek.current;
    if (!pending || !Number.isFinite(currentTime) || Math.abs(seekTime - pending.target) > 0.5) return;
    pendingSeek.current = null;
    const time = Math.max(0, Math.min(currentTime, duration));
    progress.set(duration > 0 ? time / duration : 0);
    updateClock(time, true);
  }, [duration, progress, updateClock]);

  const handleReplay = useCallback(() => {
    handleSeekComplete(0);
    setPaused(false);
  }, [handleSeekComplete]);

  const renderSeekbar = () => {
    const seekbarMax = duration || 1;
    return (
      <View style={styles.seekSlider}>
        <SeekTrack progress={progress} color={colors.primary} />
        <Slider
          style={styles.nativeSlider}
          minimumValue={0}
          maximumValue={seekbarMax}
          step={seekbarMax / SEEK_STEPS}
          value={Math.min(displayTime, duration)}
          disabled={!duration || !isVideoLoaded}
          minimumTrackTintColor="transparent"
          maximumTrackTintColor="transparent"
          thumbTintColor="transparent"
          onSlidingStart={handleSeekStart}
          onValueChange={handleSeekChange}
          onSlidingComplete={handleSeekComplete}
        />
      </View>
    );
  };

  const renderBottomControls = (isFullscreenView: boolean) => (
    <View
      style={[
        isFullscreenView ? styles.fullscreenControlBar : styles.controlBar,
        isFullscreenView
          ? {
              height: fullscreenBottomHeight,
              paddingBottom: fullscreenBottomInset + 8,
              paddingLeft: 18 + fullscreenSideInset,
              paddingRight: 18 + fullscreenSideInset,
            }
          : { paddingBottom: 12 },
      ]}
    >
      <ThemedText
        size={isFullscreenView ? 15 : 16}
        color="white"
        style={styles.timeText}
      >
        {formatTime(displayTime)}
      </ThemedText>
      {renderSeekbar()}
      <ThemedText
        size={isFullscreenView ? 15 : 16}
        color="white"
        style={styles.timeText}
      >
        {isVideoLoaded ? formatTime(duration) : "--:--"}
      </ThemedText>
      <Pressable
        style={styles.fullscreenButton}
        onPress={
          isFullscreenView ? handleExitFullscreen : handleEnterFullscreen
        }
        hitSlop={10}
      >
        <HugeIcon
          icon={isFullscreenView ? exitFullscreenIcon : enterFullscreenIcon}
          color="white"
          size={22}
          strokeWidth={2.5}
        />
      </Pressable>
    </View>
  );

  const renderCenterPlayback = () => (
    <Pressable
      style={styles.centerButton}
      onPress={isEnded ? handleReplay : handleTogglePlayback}
      hitSlop={12}
    >
      {isEnded ? (
        <HugeIcon icon={RotateCcwIcon} color="white" size={24} />
      ) : paused ? (
        <HugeIcon icon={PlayIcon} color="white" fill="white" size={26} />
      ) : (
        <HugeIcon icon={PauseIcon} color="white" fill="white" size={26} />
      )}
    </Pressable>
  );

  return (
    <>
      <View style={styles.placeholder}>
        {videoUrl ? (
          <Video
            ref={videoRef}
            source={{ uri: videoUrl }}
            poster={
              // 没有封面时不能传 { uri: undefined }，原生侧会拿空地址去加载直接崩
              coverUrl
                ? { source: { uri: coverUrl }, resizeMode: "contain" }
                : undefined
            }
            resizeMode="contain"
            // 全屏是同一个实例被原生 Dialog 接管，进度、播放状态都不用交接
            paused={shouldBePaused}
            controls={false}
            progressUpdateInterval={PROGRESS_INTERVAL_MS}
            onSeek={handleSeek}
            onLoadStart={handleLoadStart}
            onLoad={handleLoad}
            onProgress={handleProgress}
            onBuffer={handleBuffer}
            onEnd={handleEnd}
            // 全屏 Dialog 显示/关闭都以原生事件为准，JS 只负责叠控件层
            onFullscreenPlayerDidPresent={handleFullscreenDidPresent}
            onFullscreenPlayerWillDismiss={handleFullscreenWillDismiss}
            style={styles.absoluteFill}
          />
        ) : (
          <AsyncImage
            source={coverUrl}
            contentFit="contain"
            style={styles.absoluteFill}
            showLoading={false}
          />
        )}

        {isBuffering || !isVideoLoaded ? (
          // 加载/缓冲中：只显示加载动画，不显示其他控件
          <View style={styles.controlsOverlay} pointerEvents="none">
            <ActivityIndicator color="white" size="small" />
          </View>
        ) : inlineControlsVisible || isEnded ? (
          <View style={styles.controlsOverlay}>
            <Pressable
              style={styles.absoluteFill}
              onPress={() =>
                isEnded ? undefined : setInlineControlsVisible(false)
              }
            />
            {renderCenterPlayback()}
            {renderBottomControls(false)}
          </View>
        ) : (
          <>
            <Pressable
              style={styles.absoluteFill}
              onPress={() => videoUrl && setInlineControlsVisible(true)}
            />
            <View style={styles.progressTrack} pointerEvents="none">
              <Reanimated.View style={[styles.progressFill, { backgroundColor: colors.primary }, fillStyle]} />
            </View>
          </>
        )}
      </View>

      <Modal
        visible={fullscreen}
        // 这一层只放控件，画面在下面的原生全屏 Dialog 里，所以必须透明
        transparent
        animationType="none"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={handleExitFullscreen}
      >
        <StatusBar
          style="light"
          hidden={isFullscreenLandscape}
          animated={false}
        />
        <View style={styles.fullscreenOverlay}>
          <Pressable
            style={styles.absoluteFill}
            onPress={() => setFullscreenControlsVisible((value) => !value)}
          />

          {/* 顶栏（返回）跟其他控件同一套显隐，不再常驻 */}
          <Animated.View
            style={[
              styles.fullscreenTopBar,
              {
                height: fullscreenTopHeight,
                paddingTop: fullscreenTopInset,
                paddingLeft: 12 + fullscreenSideInset,
                paddingRight: 12 + fullscreenSideInset,
                opacity: chromeOpacity,
              },
            ]}
            pointerEvents={fullscreenControlsVisible ? "auto" : "none"}
          >
            <Pressable
              style={styles.backButton}
              onPress={handleExitFullscreen}
              hitSlop={10}
            >
              <HugeIcon icon={ArrowLeft01Icon} color="white" size={24} />
            </Pressable>
          </Animated.View>

          {isBuffering || !isVideoLoaded ? (
            <View
              style={[styles.fullscreenCenter, styles.absoluteFill]}
              pointerEvents="none"
            >
              <ActivityIndicator color="white" size="small" />
            </View>
          ) : (
            <>
              {/* 控件淡出后露出的细进度条，和控件反向淡入淡出，否则会和底栏 slider 同时出现 */}
              <Animated.View
                style={[
                  styles.progressTrack,
                  {
                    opacity: chromeOpacity.interpolate({
                      inputRange: [0, 1],
                      outputRange: [1, 0],
                    }),
                  },
                ]}
                pointerEvents="none"
              >
                <Reanimated.View style={[styles.progressFill, { backgroundColor: colors.primary }, fillStyle]} />
              </Animated.View>

              <Animated.View
                style={[styles.absoluteFill, { opacity: chromeOpacity }]}
                pointerEvents={fullscreenControlsVisible ? "box-none" : "none"}
              >
                {renderBottomControls(true)}
              </Animated.View>

              {/* 画面在 Modal 里是整屏居中的，中心按钮也得按整屏居中，不能让出上下控件条，否则安全区不等高时会偏下 */}
              <Animated.View
                style={[
                  styles.fullscreenCenter,
                  styles.absoluteFill,
                  { opacity: chromeOpacity },
                ]}
                pointerEvents={fullscreenControlsVisible ? "box-none" : "none"}
              >
                {renderCenterPlayback()}
              </Animated.View>
            </>
          )}
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  placeholder: {
    width: "100%",
    aspectRatio: 16 / 9,
    backgroundColor: "#000",
    overflow: "hidden",
  },
  absoluteFill: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  controlsOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(0,0,0,0.3)",
    justifyContent: "center",
  },
  centerButton: {
    alignSelf: "center",
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "rgba(0,0,0,0.42)",
    alignItems: "center",
    justifyContent: "center",
  },
  controlBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 18,
    paddingTop: 10,
    gap: 12,
  },
  fullscreenControlBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 18,
    paddingTop: 10,
    gap: 12,
  },
  timeText: {
    minWidth: 48,
    textAlign: "center",
  },
  seekSlider: {
    flex: 1,
    height: 32,
  },
  nativeSlider: {
    width: "100%",
    height: 32,
  },
  seekTrack: {
    position: "absolute",
    top: 14.5,
    left: 16,
    right: 16,
    height: 3,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.72)",
  },
  seekThumb: {
    position: "absolute",
    top: -5.5,
    marginLeft: -7,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: "white",
  },
  fullscreenButton: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  progressTrack: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 2,
    borderRadius: 1,
    backgroundColor: "rgba(255,255,255,0.28)",
  },
  progressFill: {
    borderRadius: 2,
    transformOrigin: "left center",
    height: "100%",
  },
  fullscreenOverlay: {
    flex: 1,
    // 画面在下面的原生全屏 Dialog 里，这层只叠控件，必须全透明
    backgroundColor: "transparent",
  },
  fullscreenTopBar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  backButton: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  fullscreenCenter: {
    position: "absolute",
    right: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
});

export default memo(ArticleVideoPlayer);
