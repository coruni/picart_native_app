import { useEffect, useMemo, useState } from "react";
import {
  getCachedHtmlTranslation,
  getCachedTranslation,
  getCurrentTargetLang,
  translateHtml,
  translateText,
} from "@/lib/translate";
import { useSettingsStore } from "@/store/settingsStore";

type ArticleText = { title: string; html: string };
const FIRST_PAINT_WAIT_MS = 2000;

export function useArticleTranslation(title: string, html: string) {
  const enabled = useSettingsStore((s) => s.autoTranslate);
  const target = getCurrentTargetLang();
  // 按原文和目标语言隔离结果，刷新点赞等无关状态时保留用户的切换选择。
  const request = useMemo(() => {
    const cachedTitle = enabled && title ? getCachedTranslation(title, target) : title;
    const cachedHtml = enabled && html ? getCachedHtmlTranslation(html, target) : html;
    return { title, html, target, cachedTitle, cachedHtml };
  }, [enabled, title, html, target]);

  const [result, setResult] = useState<{
    request: typeof request;
    text: ArticleText;
    original: boolean;
  } | null>(null);

  useEffect(() => {
    const { cachedTitle, cachedHtml, title, html, target } = request;
    if (cachedTitle !== null && cachedHtml !== null) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) setResult({ request, text: { title, html }, original: true });
    }, FIRST_PAINT_WAIT_MS);

    async function translateBody() {
      if (cachedHtml !== null) return cachedHtml;
      try {
        return (await translateHtml(html, target)).html;
      } catch {
        if (cancelled) return html;
        return translateHtml(html, target).then((value) => value.html).catch(() => html);
      }
    }

    void Promise.all([
      cachedTitle ?? translateText(title, target).catch(() => title),
      translateBody(),
    ]).then(([nextTitle, nextHtml]) => {
      clearTimeout(timer);
      if (cancelled) return;
      // 超时后用户已经开始读原文，迟到的译文只提供切换入口。
      setResult((prev) => ({
        request,
        text: { title: nextTitle, html: nextHtml },
        original: prev?.request === request && prev.original,
      }));
    });

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [request]);

  const current = result?.request === request ? result : null;
  const pending = !current && (request.cachedTitle === null || request.cachedHtml === null);
  const text = current?.text ?? {
    title: request.cachedTitle ?? title,
    html: request.cachedHtml ?? html,
  };
  const showingOriginal = current?.original ?? false;

  return {
    pending,
    showingOriginal,
    showTranslateBanner: !pending && (text.title !== title || text.html !== html),
    displayTitle: showingOriginal ? title : text.title,
    displayHtml: showingOriginal ? html : text.html,
    setShowingOriginal: (original: boolean) => setResult({ request, text, original }),
  };
}
