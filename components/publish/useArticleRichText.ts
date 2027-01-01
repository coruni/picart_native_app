import { useCallback, useEffect, useRef, useState } from "react";
import type { NativeSyntheticEvent } from "react-native";
import type {
  EnrichedTextInputInstance,
  OnChangeSelectionEvent,
  OnChangeStateEvent,
  OnLinkDetected,
} from "react-native-enriched-html";

// 富文本编辑器是无状态的原生输入框，撤销/重做只能靠 HTML 快照。
const HISTORY_LIMIT = 50;
// 撤销栈的总字符上限：条数限制管不住长文，50 份全量 HTML 轻松吃掉几 MB，超了就丢最老的（至少留最新一份）。
const HISTORY_MAX_CHARS = 200_000;
const SNAPSHOT_DELAY_MS = 600;
// setValue 会触发 onChangeText，用这个标记跳过由撤销/重做自己引发的变化
const APPLY_GUARD_MS = 300;

export interface RichTextSelection {
  start: number;
  end: number;
  text: string;
}

interface HistoryState {
  stack: string[];
  index: number;
}

export interface UseArticleRichTextOptions {
  onChangeText?: (text: string) => void;
}

export interface ArticleRichTextToolbarState {
  canUndo: boolean;
  canRedo: boolean;
}

export function useArticleRichText({
  onChangeText,
}: UseArticleRichTextOptions = {}) {
  const inputRef = useRef<EnrichedTextInputInstance | null>(null);
  const selectionRef = useRef<RichTextSelection>({ start: 0, end: 0, text: "" });
  const historyRef = useRef<HistoryState>({ stack: [""], index: 0 });
  const snapshotTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const applyingHistoryRef = useRef(false);
  const applyGuardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 切换发布类型会重挂编辑器；用于丢弃上一份编辑器还在路上的异步快照
  const historyVersionRef = useRef(0);

  const [focused, setFocused] = useState(false);
  const [activeState, setActiveState] = useState<OnChangeStateEvent | null>(
    null,
  );
  // 光标所在的链接（原生只在真正落进链接时回传范围），「移除链接」用它精确定位
  const [activeLink, setActiveLink] = useState<OnLinkDetected | null>(null);
  const [activeCard, setActiveCard] = useState<(OnLinkDetected & { anchorX?: number; anchorY?: number }) | null>(null);
  const [historyState, setHistoryState] = useState<ArticleRichTextToolbarState>(
    { canUndo: false, canRedo: false },
  );

  const syncHistoryState = useCallback(() => {
    const history = historyRef.current;
    setHistoryState({
      canUndo: history.index > 0,
      canRedo: history.index < history.stack.length - 1,
    });
  }, []);

  // 纯文本基线：首帧 defaultValue 回填不算用户改动。
  const lastTextRef = useRef<string | null>(null);
  const markUndoAvailable = useCallback(() => {
    setHistoryState((prev) =>
      prev.canUndo && !prev.canRedo ? prev : { canUndo: true, canRedo: false },
    );
  }, []);

  const getHTML = useCallback(async () => {
    try {
      return (await inputRef.current?.getHTML()) ?? "";
    } catch {
      return "";
    }
  }, []);

  const clearSnapshotTimer = useCallback(() => {
    if (snapshotTimerRef.current) {
      clearTimeout(snapshotTimerRef.current);
      snapshotTimerRef.current = null;
    }
  }, []);

  const pushHistory = useCallback(
    (html: string) => {
      const history = historyRef.current;
      if (history.stack[history.index] === html) return;

      const stack = [
        ...history.stack.slice(0, history.index + 1),
        html,
      ].slice(-HISTORY_LIMIT);

      // 再从最老的开始按总字符数裁一次，至少保留最新一份
      let total = 0;
      let firstKept = 0;
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        total += stack[i]?.length ?? 0;
        if (total > HISTORY_MAX_CHARS && i < stack.length - 1) {
          firstKept = i + 1;
          break;
        }
      }

      history.stack = stack.slice(firstKept);
      history.index = history.stack.length - 1;
      syncHistoryState();
    },
    [syncHistoryState],
  );

  const captureSnapshot = useCallback(async () => {
    // 编辑器已经卸载（切换类型）时 getHTML 只会返回空串，别把它记进新历史
    if (!inputRef.current) return;

    const version = historyVersionRef.current;
    const html = await getHTML();
    if (version !== historyVersionRef.current) return;
    if (!inputRef.current || applyingHistoryRef.current) return;
    pushHistory(html);
    // 内容绕一圈又回到原样时 pushHistory 会跳过，撤销按钮的乐观置位得收回来，否则会出现「按钮亮着但点了没反应」
    syncHistoryState();
  }, [getHTML, pushHistory, syncHistoryState]);

  const scheduleSnapshot = useCallback(() => {
    clearSnapshotTimer();
    snapshotTimerRef.current = setTimeout(() => {
      snapshotTimerRef.current = null;
      void captureSnapshot();
    }, SNAPSHOT_DELAY_MS);
  }, [captureSnapshot, clearSnapshotTimer]);

  useEffect(() => {
    return () => {
      clearSnapshotTimer();
      if (applyGuardTimerRef.current) clearTimeout(applyGuardTimerRef.current);
    };
  }, [clearSnapshotTimer]);

  const handleFocus = useCallback(() => setFocused(true), []);
  // 失焦时立刻补一次快照：工具栏改格式不一定触发 onChangeText，不补这一下，暂停 600ms 内的最后一次改动可能撤不回去。
  const handleBlur = useCallback(() => {
    setFocused(false);
    clearSnapshotTimer();
    void captureSnapshot();
  }, [captureSnapshot, clearSnapshotTimer]);

  const handleChangeText = useCallback(
    (event: NativeSyntheticEvent<{ value: string }>) => {
      const value = event.nativeEvent.value;
      // 首帧回填时 lastTextRef 还是 null，不算「用户改动」
      const changed = lastTextRef.current !== null && lastTextRef.current !== value;
      lastTextRef.current = value;
      onChangeText?.(value);
      if (applyingHistoryRef.current) return;
      if (changed) markUndoAvailable();
      scheduleSnapshot();
    },
    [markUndoAvailable, onChangeText, scheduleSnapshot],
  );

  // 工具栏的加粗 / 标题 / 对齐 / 插图等命令只改 HTML、不改纯文本，onChangeText 不会触发，撤销栈需要由工具栏主动通知一次。
  const markContentChanged = useCallback(() => {
    if (applyingHistoryRef.current) return;
    markUndoAvailable();
    scheduleSnapshot();
  }, [markUndoAvailable, scheduleSnapshot]);

  const handleSelectionChange = useCallback(
    (event: NativeSyntheticEvent<OnChangeSelectionEvent>) => {
      const { start, end, text } = event.nativeEvent;
      selectionRef.current = { start, end, text };
    },
    [],
  );

  const handleStateChange = useCallback(
    (event: NativeSyntheticEvent<OnChangeStateEvent>) => {
      setActiveState(event.nativeEvent);
    },
    [],
  );

  const handleLinkDetected = useCallback((event: OnLinkDetected) => {
    if (event.text === "picart-card-tap") {
      setActiveCard(event);
      setActiveLink(null);
      return;
    }
    setActiveLink(event.url ? event : null);
  }, []);
  const dismissCard = useCallback(() => setActiveCard(null), []);

  // 撤销/重做前先把当前内容记下来，避免刚输入的内容还停留在快照间隔内
  const applyHistory = useCallback(
    async (direction: -1 | 1) => {
      clearSnapshotTimer();
      await captureSnapshot();
      const history = historyRef.current;
      const nextIndex = history.index + direction;
      if (nextIndex < 0 || nextIndex >= history.stack.length) return;

      history.index = nextIndex;
      applyingHistoryRef.current = true;
      // setValue 会把光标丢回文首，先把当前位置记下来，换完内容再放回去
      const caret = selectionRef.current.start;
      inputRef.current?.setValue(history.stack[nextIndex]);
      syncHistoryState();
      setTimeout(() => {
        if (!inputRef.current) return;
        inputRef.current.setSelection(caret, caret);
      }, 40);

      if (applyGuardTimerRef.current) clearTimeout(applyGuardTimerRef.current);
      applyGuardTimerRef.current = setTimeout(() => {
        applyingHistoryRef.current = false;
      }, APPLY_GUARD_MS);
    },
    [captureSnapshot, clearSnapshotTimer, syncHistoryState],
  );

  const undo = useCallback(() => {
    void applyHistory(-1);
  }, [applyHistory]);

  const redo = useCallback(() => {
    void applyHistory(1);
  }, [applyHistory]);

  // 切换发布类型时编辑框会卸载重挂，历史必须一起清空
  const resetHistory = useCallback(
    (seedHtml = "") => {
      clearSnapshotTimer();
      historyVersionRef.current += 1;
      lastTextRef.current = null;
      historyRef.current = { stack: [seedHtml], index: 0 };
      syncHistoryState();
    },
    [clearSnapshotTimer, syncHistoryState],
  );

  return {
    inputRef,
    selectionRef,
    focused,
    activeState,
    activeLink,
    activeCard,
    dismissCard,
    historyState,
    handleFocus,
    handleBlur,
    handleChangeText,
    handleSelectionChange,
    handleStateChange,
    handleLinkDetected,
    markContentChanged,
    getHTML,
    undo,
    redo,
    resetHistory,
  };
}

export type ArticleRichTextController = ReturnType<typeof useArticleRichText>;
