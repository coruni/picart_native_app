import { normalizeImageUrl } from "@/lib/image";

/** 内联帖子卡片所需的最小元数据，发布时由 picker 的 InlinePost 推导得到 */
export interface InlineArticleMeta {
  id: string;
  title: string;
  authorName: string;
  authorAvatar: string;
  cover: string;
  views: number;
}

const CARD_URI_PREFIX = "picart-article://card/";
export const INLINE_ARTICLE_HEIGHT = 84;

export function inlineArticleUri(post: InlineArticleMeta | InlineArticleMeta[], dark = false): string {
  return CARD_URI_PREFIX + encodeURIComponent(JSON.stringify({ posts: Array.isArray(post) ? post : [post], dark })).replace(/'/g, "%27");
}

export function decodeCardUri(uri: string): InlineArticleMeta[] | null {
  if (!uri.startsWith(CARD_URI_PREFIX)) return null;
  try {
    const value = JSON.parse(decodeURIComponent(uri.slice(CARD_URI_PREFIX.length)));
    const posts = Array.isArray(value?.posts) ? value.posts : [value];
    if (!posts.length || posts.some((post: InlineArticleMeta) => !post || typeof post.id !== "string" || typeof post.title !== "string")) return null;
    return posts.map((post: InlineArticleMeta) => ({
      id: post.id,
      title: post.title,
      authorName: typeof post.authorName === "string" ? post.authorName : "",
      authorAvatar: typeof post.authorAvatar === "string" ? post.authorAvatar : "",
      cover: typeof post.cover === "string" ? post.cover : "",
      views: typeof post.views === "number" && Number.isFinite(post.views) ? Math.max(0, post.views) : 0,
    }));
  } catch {
    return null;
  }
}

export function restoreInlineArticleAttachments(html: string): string {
  return html.replace(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*\/?\s*>/gi, (tag, uri: string) => {
    const post = decodeCardUri(uri);
    return post ? buildInlineArticleListHtml(post) : tag;
  });
}

// 属性里的尖括号不是标签边界，必须整段跳过引号中的内容。
const DIV_TAG_RE = /<\/?div\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
const DIV_OPEN_RE = /<div\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;

function readDivAttribute(tag: string, name: string): string | undefined {
  const attributes = /\s+([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let attribute: RegExpExecArray | null;
  while ((attribute = attributes.exec(tag))) {
    if (attribute[1].toLowerCase() === name) {
      return attribute[2] ?? attribute[3] ?? attribute[4] ?? "";
    }
  }
  return undefined;
}

// 按 div 深度取完整块，卡片内部还有多层 div，不能用非贪婪正则截取。
export function prepareInlineArticleAttachments(html: string, width: number, dark = false): string {
  const opening = new RegExp(DIV_OPEN_RE.source, "gi");
  return replaceBlocks(html);

  function replaceBlocks(source: string): string {
    let result = "";
    let cursor = 0;
    let match: RegExpExecArray | null;
    while ((match = opening.exec(source))) {
      const classes = readDivAttribute(match[0], "class") ?? "";
      if (!classes.split(/\s+/).includes("ql-inline-article-list")) continue;
      const tags = new RegExp(DIV_TAG_RE.source, "gi");
      tags.lastIndex = opening.lastIndex;
      let depth = 1;
      let end = opening.lastIndex;
      let tag: RegExpExecArray | null;
      while ((tag = tags.exec(source))) {
        depth += /^<\//.test(tag[0]) ? -1 : 1;
        if (depth === 0) { end = tags.lastIndex; break; }
      }
      if (depth !== 0) break;
      const attr = readDivAttribute(match[0], "data-articles");
      let replacement = source.slice(match.index, end);
      try {
        const json = (attr ?? "[]")
          .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
          .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
        const posts: InlineArticleMeta[] = JSON.parse(json);
        if (Array.isArray(posts) && posts.length) {
          replacement = `<p style="text-align:center"><img src="${inlineArticleUri(posts, dark)}" width="${Math.max(120, Math.round(width - 32))}" height="${INLINE_ARTICLE_HEIGHT * posts.length}" /></p>`;
        }
      } catch { /* 无法识别的旧块保留，不静默删除正文。 */ }
      result += source.slice(cursor, match.index) + replacement;
      cursor = end;
      opening.lastIndex = end;
    }
    return result + source.slice(cursor);
  }
}

const WEB_URL = process.env.EXPO_PUBLIC_WEB_URL ?? "";

export const postLink = (id: string) => `${WEB_URL}/article/${id}`;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 属性值用单引号包裹，所以把单引号也转义掉，避免 JSON 里的撇号提前截断属性 */
function escapeAttr(value: string): string {
  return escapeHtml(value).replace(/'/g, "&#39;");
}

function formatViews(count: number): string {
  if (count >= 10000) {
    return `${(count / 10000).toFixed(1).replace(/\.0$/, "")}万`;
  }
  return String(count);
}

/** 封面：有图就铺满，没图退化为占位图标（和网页端 blot 同款 SVG） */
function coverHtml(cover?: string): string {
  const src = cover ? normalizeImageUrl(cover) : "";
  if (src) {
    return `<div class="inline-article-cover"><img src="${escapeAttr(
      src,
    )}" alt="" loading="lazy" /></div>`;
  }
  return `<div class="inline-article-cover inline-article-cover-placeholder">
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
      <circle cx="8.5" cy="8.5" r="1.5"/>
      <polyline points="21 15 16 10 5 21"/>
    </svg>
  </div>`;
}

function avatarHtml(avatar?: string): string {
  const src = avatar ? normalizeImageUrl(avatar) : "";
  if (src) {
    return `<img src="${escapeAttr(
      src,
    )}" alt="" class="inline-article-author-avatar-img" />`;
  }
  return `<div class="inline-article-author-avatar-fallback">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
      <circle cx="12" cy="7" r="4"/>
    </svg>
  </div>`;
}

// 生成网页端 `InlineArticleListBlot` 同结构的卡片块。
export function buildInlineArticleListHtml(posts: InlineArticleMeta[]): string {
  if (!posts.length) return "";
  const articles = posts.map((p) => ({
    id: p.id,
    title: p.title,
    authorName: p.authorName,
    authorAvatar: p.authorAvatar,
    cover: p.cover,
    views: p.views,
  }));
  const dataAttr = escapeAttr(JSON.stringify(articles));
  const cards = posts
    .map((post) => {
      const title = post.title || `Post #${post.id}`;
      return `<div class="inline-article-card" data-article-id="${escapeAttr(
        post.id,
      )}">
  <div class="inline-article-wrapper">
    ${coverHtml(post.cover)}
    <div class="inline-article-content">
      <div class="inline-article-title">${escapeHtml(title)}</div>
      <div class="inline-article-meta">
        <div class="inline-article-author">
          <div class="inline-article-author-avatar">${avatarHtml(
            post.authorAvatar,
          )}</div>
          <span class="inline-article-author-name">${escapeHtml(
            post.authorName,
          )}</span>
        </div>
        <div class="inline-article-views">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
            <circle cx="12" cy="12" r="3"/>
          </svg>
          <span>${formatViews(post.views)}</span>
        </div>
      </div>
    </div>
  </div>
</div>`;
    })
    .join("");
  return `<div class="ql-inline-article-list" contenteditable="false" data-articles='${dataAttr}'>${cards}</div>`;
}

// 把正文里内联帖子选择器生成的 `📄 标题` 链接，替换成 `ql-inline-article-list` 卡片块。
const INLINE_POST_LINK =
  /<a\s+([^>]*?)href="([^"]*?\/article\/(\d+)(?:[^"]*))"([^>]*)>\s*📄[\s\S]*?<\/a>/gi;

export function upgradeInlinePosts(
  html: string,
  map: Record<string, InlineArticleMeta>,
): string {
  if (!html || Object.keys(map).length === 0) return html;
  const linkRun = new RegExp(`(?:${INLINE_POST_LINK.source})(?:\\s*(?:${INLINE_POST_LINK.source}))*`, "gi");
  const upgraded = html.replace(linkRun, (run) => {
    const posts = Array.from(run.matchAll(new RegExp(INLINE_POST_LINK.source, "gi")));
    if (posts.some((match) => !map[match[3]])) {
      return run.replace(INLINE_POST_LINK, (link, _pre: string, _href: string, id: string) =>
        map[id] ? buildInlineArticleListHtml([map[id]]) : link,
      );
    }
    return buildInlineArticleListHtml(posts.map((match) => map[match[3]]));
  });
  // 卡片是块元素，不能留在只包着卡片的段落里，否则 WebView 会自动拆出空段。
  return upgraded.replace(
    /<p(?:\s[^>]*)?>\s*(<div class="ql-inline-article-list"[\s\S]*?<\/div>)\s*<\/p>/gi,
    "$1",
  );
}
