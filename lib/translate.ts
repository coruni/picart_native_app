import i18n from "i18next";
import { franc } from "franc-min";

// 微软翻译服务封装（Edge 浏览器翻译的免鉴权端点）。

const TRANSLATE_ENDPOINT =
  "https://edge.microsoft.com/translate/translatetext";

/** 端点要求请求带浏览器 UA：无 UA 直接 400，UA 为 okhttp/curl 默认值则正常 */
const REQUEST_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0";

/** 单次请求最多合并的文本条数，超过则立即发出一批 */
const MAX_BATCH = 50;
/** 单次请求文本总长上限，超过就拆批（端点自身限制约 5 万字符） */
const MAX_BATCH_CHARS = 4000;
/** 合并窗口（毫秒）：收集这段时间内的翻译请求后统一发出 */
const FLUSH_DELAY = 16;

/** 微软翻译支持的目标语言代码（BCP-47 子集，按需扩充） */
export type TranslateLang = "zh-Hans" | "zh-Hant" | "en";

interface MicrosoftTranslateItem {
  detectedLanguage?: { language: string; score: number };
  translations: {
    text: string;
    to: string;
    sentLen?: { srcSentLen: number[]; transSentLen: number[] };
  }[];
}

/** i18n 语言代码 -> 微软翻译语言代码 */
function mapI18nLangToTranslate(lng: string): TranslateLang {
  if (lng.startsWith("zh")) {
    // 繁体（zh-Hant / zh-TW / zh-HK / zh-MO）走繁体，其余简体
    if (/hant|tw|hk|mo/i.test(lng)) return "zh-Hant";
    return "zh-Hans";
  }
  return "en";
}

/** 取当前 i18n 语言对应的翻译目标语言 */
export function getCurrentTargetLang(): TranslateLang {
  return mapI18nLangToTranslate(i18n.language || "en");
}

// 译文内存缓存：key = `${to}::${text}`，value = 译文
const cache = new Map<string, string>();

// 源语言检测缓存：key = 原文，value = BCP-47 风格语言代码（如 "zh"、"en"）
const detectedLangCache = new Map<string, string>();

// 两个缓存都是进程级 Map，不设上限的话长会话里会一直累积文章全文，因此按「最多 N 条、超出淘汰最早写入」控制（FIFO，足够用且无额外开销）。
const MAX_CACHE_ENTRIES = 1000;

function setBounded(
  target: Map<string, string>,
  key: string,
  value: string,
): void {
  if (!target.has(key) && target.size >= MAX_CACHE_ENTRIES) {
    const oldest = target.keys().next().value;
    if (oldest !== undefined) target.delete(oldest);
  }
  target.set(key, value);
}

/** franc ISO 639-3 -> BCP-47 主语言代码 */
const FRANC_TO_BCP47: Record<string, string> = {
  cmn: "zh", zho: "zh", yue: "zh", wuu: "zh",
  eng: "en",
  jpn: "ja",
  kor: "ko",
  fra: "fr",
  deu: "de",
  spa: "es",
  por: "pt",
  rus: "ru",
  ara: "ar",
  ita: "it",
  vie: "vi",
  tha: "th",
  ind: "id",
};

/** 按 Unicode 脚本识别 CJK 等语言，短文本也能可靠判断；无法识别返回 null */
function detectByScript(text: string): string | null {
  // 平假名/片假名 → 日文（即便夹杂汉字也优先判为日文）
  if (/[぀-ヿ]/.test(text)) return "ja";
  // 谚文 → 韩文
  if (/[가-힯ᄀ-ᇿ]/.test(text)) return "ko";
  // 汉字 → 中文
  if (/[㐀-鿿豈-﫿]/.test(text)) return "zh";
  return null;
}

/** 本地检测文本语言，返回 BCP-47 主语言代码；无法识别时返回 null；纯数字/符号返回 "num" */
function detectLangLocally(text: string): string | null {
  // 数字实体（编辑器存中文的形态）要先还原，否则整段中文会被判成 "num"
  const plain = decodeEntitiesForTranslate(text.replace(/<[^>]*>/g, " "))
    .replace(/&[a-z]+;/gi, " ")
    .trim();
  if (!plain) return null;
  // 纯数字、标点、空白，无需翻译（短内容也要检测）
  if (/^[\d\s\p{P}\p{S}]+$/u.test(plain)) return "num";

  // CJK 等脚本即便很短也能可靠识别，优先处理
  const scriptLang = detectByScript(plain);
  if (scriptLang) return scriptLang;

  // 较长文本交给 franc 统计检测，保留对法语/西语等欧洲语言的识别能力
  if (plain.length >= 10) {
    const code = franc(plain, { minLength: 10 });
    if (code !== "und") return FRANC_TO_BCP47[code] ?? code.slice(0, 2);
  }

  // 短拉丁文本 franc 无法判断，本应用非 CJK 目标语言只有英文，视为英文
  const letters = plain.replace(/[\d\s\p{P}\p{S}]/gu, "");
  if (letters && /^[A-Za-zÀ-ÖØ-öø-ÿ]+$/.test(letters)) return "en";

  return null;
}

/** 查询某段文本检测到的源语言，缓存未命中时同步做本地检测并写入缓存 */
export function getDetectedLang(text: string): string | null {
  if (detectedLangCache.has(text)) return detectedLangCache.get(text)!;
  const detected = detectLangLocally(text);
  if (detected) setBounded(detectedLangCache, text, detected);
  return detected;
}

function cacheKey(to: TranslateLang, text: string): string {
  return `${to}::${text}`;
}

/** 同步读取译文缓存，命中返回译文，否则返回 null */
export function getCachedTranslation(text: string, to: TranslateLang): string | null {
  if (!text || !text.trim()) return null;
  return cache.get(cacheKey(to, text)) ?? null;
}

export function getCachedHtmlTranslation(html: string, to: TranslateLang): string | null {
  return cache.get(`html::${cacheKey(to, html)}`) ?? null;
}

// 进行中的请求：同一 key 的并发翻译复用同一个 Promise，避免重复请求
type Deferred = {
  promise: Promise<string>;
  resolve: (value: string) => void;
  reject: (reason: unknown) => void;
};
const inflight = new Map<string, Deferred>();

// 待发送队列：按目标语言分组收集原文
const pending = new Map<TranslateLang, string[]>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function createDeferred(): Deferred {
  let resolve!: (value: string) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<string>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** 向微软翻译服务发送一批文本，返回原始响应数组（顺序与入参一致） */
async function requestTranslate(
  texts: string[],
  to: TranslateLang,
  from = "",
): Promise<MicrosoftTranslateItem[]> {
  const url = `${TRANSLATE_ENDPOINT}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

  const send = () =>
    fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": REQUEST_USER_AGENT,
      },
      body: JSON.stringify(texts),
    });

  // 限流 / 网关抖动 / 单条内容触发 400 都可能出现：重试两次，间隔退避
  let response = await send();
  for (let attempt = 0; attempt < 2 && (response.status === 429 || response.status >= 500); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    response = await send();
  }

  if (!response.ok) {
    throw new Error(`Translate request failed: HTTP ${response.status}`);
  }

  const data: unknown = await response.json();
  if (!Array.isArray(data)) {
    throw new Error("Translate response is not an array");
  }

  return data as MicrosoftTranslateItem[];
}

/** 端点自动识别出错时会原样回显（见 requestTranslateSafe 的说明），此时用显式源语言再发一次 */
function guessSourceLang(text: string, to: TranslateLang): string {
  // 目标英文 → 源语言多半是中文；目标中文 → 源语言多半是英文
  return to === "en" ? "zh-Hans" : "en";
}

/**
 * 重发结果是否明显丢内容。
 * 硬指定 from 后，句子里不属于该语言的片段会被端点直接吞掉（`你好 hello world` → `Hello world`）；
 * 这类结果看着像译文，实际少了原文的内容，不能拿来当译文用。
 * 判断方式：数原文各语言的字符量，看译文长度够不够承载它们。
 */
function dropsContent(source: string, translated: string): boolean {
  const cjkCount = (source.match(/[\u3400-\u9fff\uf900-\ufaff]/g) ?? []).length;
  const latinWordCount = (source.match(/[A-Za-z]{3,}/g) ?? []).length;
  // 只有中英混排才可能被吞字；单语文本的正常长度压缩不管
  if (cjkCount === 0 || latinWordCount === 0) return false;

  const cjkOut = (translated.match(/[\u3400-\u9fff\uf900-\ufaff]/g) ?? []).length;
  const latinWordOut = (translated.match(/[A-Za-z]{3,}/g) ?? []).length;
  // 原文的中文和英文都该在译文里有对应物：任一边全没了就是被吞
  if (cjkCount > 0 && cjkOut === 0 && latinWordOut === latinWordCount) return true;
  return false;
}

/**
 * 翻译一段文本，失败或没有译文时返回 null（不抛错）。
 * 整批失败 / 返回条数对不上时拆成单条再发一次：一批里只要有一条内容有问题，
 * 整个批次都会 400，之前的结果就是「部分正文始终是原文」。
 */
async function requestTranslateSafe(
  texts: string[],
  to: TranslateLang,
): Promise<(string | null)[]> {
  if (texts.length === 0) return [];

  const collect = (data: MicrosoftTranslateItem[], source: string[]) =>
    source.map((text, index) => {
      const translated = data[index]?.translations?.[0]?.text;
      // 端点的 detectedLanguage 不可信：中文里夹英文时它会给出 en（score=1）并原样回显，
      // 写进缓存会让「原文是否已是目标语言」判断整个翻车。只在本地都认不出来时才采信。
      const detected = data[index]?.detectedLanguage?.language;
      if (detected && !detectLangLocally(text)) {
        setBounded(detectedLangCache, text, detected);
      }
      return typeof translated === "string" && translated.trim() ? translated : null;
    });

  // 「译文和原文一模一样」说明端点把这段判成目标语言、直接回显了原文。
  // 中文里夹英文时它的置信度会误判（score 1 判成 en），只能指定 from 重发。
  const retranslateEcho = async (
    results: (string | null)[],
    source: string[],
  ): Promise<(string | null)[]> => {
    const from = guessSourceLang(source[0] ?? "", to);
    const echoed = results
      .map((value, index) => (value !== null && value.trim() === source[index]!.trim() ? index : -1))
      .filter((index) => index >= 0);
    if (echoed.length === 0) return results;

    const retried = await Promise.all(
      echoed.map(async (index) => {
        const original = source[index]!;
        try {
          const data = await requestTranslate([original], to, from);
          const translated = data[0]?.translations?.[0]?.text;
          if (typeof translated !== "string" || !translated.trim()) return null;
          // 指定 from 是硬指定：句子里不属于该语言的片段会被直接吞掉（`你好 hello` → `Hello`）。
          // 这种结果虽然「翻了」，但少了原文内容，宁可放弃也不要用。
          return dropsContent(original, translated) ? null : translated;
        } catch {
          return null;
        }
      }),
    );
    const next = [...results];
    // 重试没拿到更好结果的（null），保留端点的原样回显：等价于这一段不翻，
    // 但绝不能变成 null 让整篇被判失败（那会把已经翻好的段落一起退回去）
    echoed.forEach((index, position) => {
      const value = retried[position];
      if (value) next[index] = value;
    });
    return next;
  };

  try {
    const data = await requestTranslate(texts, to);
    const results = await retranslateEcho(collect(data, texts), texts);
    if (results.every((item) => item !== null)) return results;
    if (texts.length === 1) return results;
  } catch {
    if (texts.length === 1) {
      return retranslateEcho([null], texts);
    }
  }

  // 有漏翻就逐条补发：定位到底哪一条被端点拒了，其余照常翻译。
  // 串行补发，一批 50 条全失败时不会一次性打出 50 个并发请求把端点打挂
  const results: (string | null)[] = [];
  for (const text of texts) {
    try {
      const data = await requestTranslate([text], to);
      const [result] = await retranslateEcho(collect(data, [text]), [text]);
      results.push(result ?? null);
    } catch {
      results.push(null);
    }
  }
  return results;
}

/** 发出某目标语言队列中已收集的全部文本 */
function flushLang(to: TranslateLang, texts: string[]): void {
  void (async () => {
    try {
      // 走 requestTranslateSafe 而不是裸 requestTranslate：标题 / 段落也都可能是
      // 「英文技术词多、中文少」的混排，端点会误判成目标语言并原样回显，
      // 那样正文翻好了、标题却还是原文，页面就显示得半中半英。
      const results = await requestTranslateSafe(texts, to);
      texts.forEach((source, index) => {
        const translated = results[index];
        const key = cacheKey(to, source);
        const deferred = inflight.get(key);
        if (typeof translated === "string" && translated.trim()) {
          setBounded(cache, key, translated);
          deferred?.resolve(translated);
        } else {
          deferred?.resolve(source);
        }
        inflight.delete(key);
      });
    } catch (error) {
      texts.forEach((source) => {
        const key = cacheKey(to, source);
        inflight.get(key)?.reject(error);
        inflight.delete(key);
      });
    }
  })();
}

/** 处理所有目标语言的待发送队列 */
function flushAll(): void {
  flushTimer = null;
  for (const [to, texts] of pending) {
    if (texts.length > 0) flushLang(to, texts);
  }
  pending.clear();
}

/** 把单条文本加入合并队列，返回其译文 Promise */
function enqueue(text: string, to: TranslateLang): Promise<string> {
  const key = cacheKey(to, text);

  const existing = inflight.get(key);
  if (existing) return existing.promise;

  const deferred = createDeferred();
  inflight.set(key, deferred);

  const queue = pending.get(to) ?? [];
  queue.push(text);
  pending.set(to, queue);

  // 队列达到上限立即发出当前语言这批
  if (queue.length >= MAX_BATCH) {
    pending.set(to, []);
    flushLang(to, queue);
  } else if (flushTimer === null) {
    flushTimer = setTimeout(flushAll, FLUSH_DELAY);
  }

  return deferred.promise;
}

// - 空字符串原样返回，不发请求 - 命中缓存直接返回 - 否则进入合并队列，与同帧内的其他翻译合并成一次请求
export async function translateText(
  text: string,
  to: TranslateLang = getCurrentTargetLang(),
): Promise<string> {
  if (!text || !text.trim()) return text;
  // 纯数字 / 符号没有可翻的内容：不发请求，也避免调用方把它当成译文
  if (!hasTranslatableContent(text)) return text;

  if (!detectedLangCache.has(text)) {
    const detected = detectLangLocally(text);
    if (detected) setBounded(detectedLangCache, text, detected);
  }

  const cached = cache.get(cacheKey(to, text));
  if (cached !== undefined) return cached;

  // 原文已经是目标语言时直接当译文返回，不发请求：列表里每张卡都会调这里，命中短路能省掉整屏的网络往返。
  if (isAlreadyTargetLang(detectedLangCache.get(text) ?? null, text, to)) {
    setBounded(cache, cacheKey(to, text), text);
    return text;
  }

  return enqueue(text, to);
}

// 批量翻译一组文本，返回与入参顺序、长度一一对应的译文数组。
export async function translateBatch(
  texts: string[],
  to: TranslateLang = getCurrentTargetLang(),
): Promise<string[]> {
  if (texts.length === 0) return [];
  return Promise.all(texts.map((text) => translateText(text, to)));
}

/** 清空翻译内存缓存（如切换语言或需要释放内存时调用） */
export function clearTranslateCache(): void {
  cache.clear();
}

export interface TranslateHtmlResult {
  html: string;
  detectedLang: string | null;
  /** 是否真的有内容被翻译（调用方据此决定要不要挂「已翻译 / 查看原文」） */
  translated: boolean;
}

/** HTML 里不需要翻译的容器，内部的文本节点原样保留 */
const HTML_SKIP_TAGS = new Set(["script", "style", "pre", "code", "kbd", "samp"]);

/** 块级容器：新块开始时，如果外层的跳过标签没闭合，就当它已经结束 */
const HTML_BLOCK_TAGS = new Set([
  "p",
  "div",
  "section",
  "article",
  "blockquote",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "li",
  "table",
  "thead",
  "tbody",
  "tr",
  "td",
  "th",
  "figure",
]);

/** 自闭合标签，不参与嵌套栈 */
const HTML_VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

type HtmlToken = { text: string; translatable: boolean };

const INLINE_AUTHOR_CLASS = "inline-article-author-name";

function isInlineAuthor(tag: string): boolean {
  if (!tag.includes(INLINE_AUTHOR_CLASS)) return false;
  const attr = /\sclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
  const classes = attr?.[1] ?? attr?.[2] ?? attr?.[3] ?? "";
  return classes.split(/\s+/).includes(INLINE_AUTHOR_CLASS);
}

// 把 HTML 切成一串「标签」与「文本节点」。
function tokenizeHtml(html: string): HtmlToken[] {
  const tokens: HtmlToken[] = [];
  const stack: { name: string; author: boolean }[] = [];

  // 注释要整体吃掉：里面的 <pre> 之类会被当成真标签压栈，后面的正文就全被判成跳过区
  const parts = html.split(/(<!--[\s\S]*?-->|<[^>]*>)/);

  for (const part of parts) {
    if (!part) continue;

    if (part.startsWith("<!--")) {
      tokens.push({ text: part, translatable: false });
      continue;
    }

    if (part.startsWith("<")) {
      tokens.push({ text: part, translatable: false });

      const name = /^<\s*\/?\s*([a-zA-Z][\w-]*)/.exec(part)?.[1]?.toLowerCase();
      if (!name) continue;

      const isClosing = /^<\s*\//.test(part);
      const isSelfClosing =
        /\/\s*>$/.test(part) || HTML_VOID_TAGS.has(name) || part.startsWith("<!");

      if (isClosing) {
        for (let i = stack.length - 1; i >= 0; i--) {
          if (stack[i]!.name === name) {
            stack.splice(i, 1);
            break;
          }
        }
      } else if (!isSelfClosing) {
        // 跳过区不外溢到相邻块：编辑器导出的正文里 <pre> / <code> 常常没闭合，
        // 一旦把它留在栈里，后面所有段落都会被判成「代码」漏翻。
        if (HTML_BLOCK_TAGS.has(name)) {
          for (let i = stack.length - 1; i >= 0; i -= 1) {
            if (HTML_SKIP_TAGS.has(stack[i]!.name)) stack.splice(i, 1);
          }
        }
        stack.push({ name, author: isInlineAuthor(part) });
      }
      continue;
    }

    const skipped = stack.some((tag) => tag.author || HTML_SKIP_TAGS.has(tag.name));
    tokens.push({ text: part, translatable: !skipped });
  }

  return tokens;
}

/** 文本节点是否值得送翻译：至少含一个字母/汉字，纯数字与符号跳过 */
function needsTranslation(text: string): boolean {
  // 先解码实体再判断：编辑器会把中文存成 &#20320; 这种数字实体，
  // 直接抹掉实体等于把整段中文当成「纯符号」，段落就被跳过了
  const plain = decodeEntitiesForTranslate(text).trim();
  if (!plain) return false;
  if (!/\p{L}/u.test(plain)) return false;
  return !/^[\d\s\p{P}\p{S}]+$/u.test(plain);
}

/** 送翻译前用的实体表：端点不认 HTML 实体，原样送过去会把词拆开（`a&nbsp;b` 译成「一个 b」） */
const TRANSLATE_ENTITY_MAP: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
  "&mdash;": "—",
  "&ndash;": "–",
  "&hellip;": "…",
  "&middot;": "·",
  "&ldquo;": "“",
  "&rdquo;": "”",
  "&lsquo;": "‘",
  "&rsquo;": "’",
};

function decodeEntitiesForTranslate(text: string): string {
  return text
    // 数字实体是编辑器保存中文的实际形态（&#20320; = 你），不还原的话整段会被当成纯符号跳过
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(
      /&(?:nbsp|amp|lt|gt|quot|apos|mdash|ndash|hellip|middot|ldquo|rdquo|lsquo|rsquo);/gi,
      (entity) => TRANSLATE_ENTITY_MAP[entity.toLowerCase()] ?? entity,
    );
}

// 译文回填 HTML 时要重新转义：端点可能返回 < > & 等字面量，直接塞进 innerHTML 会把结构冲掉
function encodeEntitiesForHtml(text: string): string {
  return text
    .replace(/&(?!(?:[a-z][a-z0-9]*|#\d+|#x[0-9a-f]+);)/gi, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// 这段内容里有没有真正值得翻译的东西。
export function hasTranslatableContent(text: string): boolean {
  if (!text) return false;
  if (text.includes(INLINE_AUTHOR_CLASS)) {
    return tokenizeHtml(text).some((token) => token.translatable && needsTranslation(token.text));
  }
  const plain = text
    // pre/code 里的内容本来就不送翻译，判断时也排除
    .replace(/<(script|style|pre|code|kbd|samp)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .trim();
  return needsTranslation(plain);
}

// 原文是否已经是目标语言（可跳过请求）。
function isAlreadyTargetLang(detected: string | null, text: string, to: TranslateLang): boolean {
  if (!detected) return false;
  if (to === "zh-Hant") return false;

  // 整段里只要混着「非目标语言」的文字就必须送去翻，不能因为另一种文字占多数就整段跳过。
  // 典型场景：中文正文里夹一段英文，拉丁字母数远超汉字，按占优判定会被当成「已是英文」而不翻。
  const plain = decodeEntitiesForTranslate(text.replace(/<[^>]*>/g, " "));
  const hasCjk = /[\u3400-\u9fff\uf900-\ufaff]/.test(plain);
  const hasLatin = /[A-Za-z]/.test(plain);

  if (to === "zh-Hans") {
    // 目标中文：有拉丁字母就得翻（中文段落里夹英文单词也一样）
    if (hasLatin && !hasCjk) return false;
    return detected === "zh" && hasCjk;
  }

  // 目标英文：有汉字就得翻
  if (hasCjk) return false;
  return detected === to;
}

/** 按条数与字符总量把下标切成若干批 */
function chunkIndices(indices: number[], texts: string[]): number[][] {
  const chunks: number[][] = [];
  let current: number[] = [];
  let chars = 0;

  for (const index of indices) {
    const size = texts[index]?.length ?? 0;
    if (current.length > 0 && (current.length >= MAX_BATCH || chars + size > MAX_BATCH_CHARS)) {
      chunks.push(current);
      current = [];
      chars = 0;
    }
    current.push(index);
    chars += size;
  }

  if (current.length > 0) chunks.push(current);
  return chunks;
}

// 翻译 HTML 内容。新端点不支持 textType=html，直接送标签会被改写（属性引号变中文引号、标签错位），因此在本地按标签切分，只翻译文本节点，再按原顺序拼回去。
export async function translateHtml(
  html: string,
  to: TranslateLang = getCurrentTargetLang(),
): Promise<TranslateHtmlResult> {
  if (!html || !html.trim()) {
    return { html, detectedLang: null, translated: false };
  }

  const key = `html::${cacheKey(to, html)}`;
  const detectedKey = `detected::${cacheKey(to, html)}`;
  const cached = cache.get(key);
  if (cached !== undefined) {
    const detectedLang = cache.get(detectedKey) ?? detectLangLocally(html);
    // 缓存里的 html 和入参不同，说明当时确实翻译过
    return { html: cached, detectedLang, translated: cached !== html };
  }

  const localLang = detectLangLocally(html);

  // 正文里没有可翻的文字（纯数字、只有图片和标签）：原样返回
  if (!hasTranslatableContent(html)) {
    return { html, detectedLang: localLang, translated: false };
  }

  // 是否已是目标语言只能逐段判断：整篇判一次的话，中文正文里夹着的英文段落会被一起跳过
  const tokens = tokenizeHtml(html);
  const indices = tokens.reduce<number[]>((acc, token, index) => {
    if (!token.translatable || !needsTranslation(token.text)) return acc;
    if (isAlreadyTargetLang(detectLangLocally(token.text), token.text, to)) return acc;
    acc.push(index);
    return acc;
  }, []);

  if (indices.length === 0) {
    // 一段要翻的都没有 → 整篇本来就是目标语言，缓存原文，调用方据此隐藏翻译标语
    setBounded(cache, key, html);
    if (localLang) setBounded(cache, detectedKey, localLang);
    return { html, detectedLang: localLang, translated: false };
  }

  // 送出翻译的条数 vs 真正拿回译文的条数：全都没翻出来时要让调用方知道是失败，而不是「翻译成功但没变化」
  let attempted = 0;
  let translatedCount = 0;

  for (const chunk of chunkIndices(indices, tokens.map((t) => t.text))) {
    // 保留首尾空白，避免拼回去后内联元素之间粘连；实体在这一步还原成真实字符再送，
    // 不然 &nbsp; 会把英文单词拆开、译文跟着断词
    const payload = chunk.map((index) => {
      const raw = tokens[index]!.text;
      const lead = /^\s*/.exec(raw)?.[0] ?? "";
      const trail = /\s*$/.exec(raw)?.[0] ?? "";
      return decodeEntitiesForTranslate(raw.slice(lead.length, raw.length - trail.length));
    });

    // 单条失败不再连累整批：requestTranslateSafe 内部会拆条重试，返回 null 表示这条确实没翻出来
    const results = await requestTranslateSafe(payload, to);
    attempted += payload.length;

    chunk.forEach((tokenIndex, position) => {
      const raw = tokens[tokenIndex]!.text;
      const lead = /^\s*/.exec(raw)?.[0] ?? "";
      const trail = /\s*$/.exec(raw)?.[0] ?? "";
      const translated = results[position];

      if (translated) {
        translatedCount += 1;
        // 回填前重新转义，端点的译文字面量里可能带 < > & 这类字符
        tokens[tokenIndex]!.text = `${lead}${encodeEntitiesForHtml(translated.trim())}${trail}`;
      }
    });
  }

  // 一条都没翻出来才向上抛，交由调用方展示原文；零星的失败保留原文片段，不影响其余段落
  if (attempted > 0 && translatedCount === 0) {
    throw new Error("Translate failed");
  }

  const translatedHtml = tokens.map((token) => token.text).join("");
  // 源语言用整篇的本地检测结果：tokens 里的文本此刻已经是译文，
  // 再拿去检测会得到目标语言，调用方据此判断「原文是否已是目标语言」就会把翻译标识藏掉。
  const detectedLang = localLang;
  setBounded(cache, key, translatedHtml);
  // 读写要同一个 map：上面缓存命中时读的是 cache.get(detectedKey)
  if (detectedLang) setBounded(cache, detectedKey, detectedLang);

  // 有段落真的拿到了译文才算「翻译过」：全是符号 / 数字时译文与原文相同，不该挂标语
  return { html: translatedHtml, detectedLang, translated: translatedCount > 0 };
}
