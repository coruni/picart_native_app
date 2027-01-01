import type { DtoImageDto } from "@/api";
import type { ImageData } from "@/types/api";

export type ImageSource = DtoImageDto | Partial<ImageData> | string | null | undefined;

export type ImageSize = "thumbnail" | "small" | "medium" | "large" | "original";

// 图片地址归一化的两个基准站。
const API_ORIGIN = toOrigin(process.env.EXPO_PUBLIC_API_URL);
const WEB_ORIGIN = toOrigin(process.env.EXPO_PUBLIC_WEB_URL);

function toOrigin(value?: string): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  const match = /^(https?:)\/\/([^/?#]+)/i.exec(raw);
  return match ? `${match[1].toLowerCase()}//${match[2]}` : null;
}

// 把后端返回的图片地址整理成可以直接交给 `Image` / `WebView` 的绝对地址。
export function normalizeImageUrl(
  value?: string | null,
): string | undefined {
  if (typeof value !== "string") return undefined;

  let url = value.trim();
  if (!url) return undefined;

  // 本地文件 / 内联数据 / 原生相册标识，保持原样
  if (/^(data:|blob:|file:|content:|ph:|assets-library:|asset:)/i.test(url)) {
    return url;
  }

  if (url.startsWith("//")) {
    url = `https:${url}`;
  }

  if (url.startsWith("/")) {
    const base = /^\/uploads\//i.test(url)
      ? (API_ORIGIN ?? WEB_ORIGIN)
      : (WEB_ORIGIN ?? API_ORIGIN);
    if (base) url = `${base}${url}`;
  }

  // 当前后端测试环境仍使用 http，不强制升级协议，保持原样即可。

  return url;
}

type ResolvableImage = DtoImageDto & Partial<ImageData>;

// 每档的兜底顺序：先按自己要的档位，缺失时找邻近尺寸，最后才用原图 origin。
// 只要四档里任意一档有地址就有图，不会因为 small 缺失就显示成空图。
const SIZE_FALLBACKS: Record<ImageSize, readonly string[]> = {
  thumbnail: ["small", "thumb", "medium", "large"],
  small: ["small", "thumb", "medium", "large"],
  medium: ["medium", "small", "thumb", "large"],
  large: ["large", "medium", "small", "thumb"],
  original: [],
};

export function getImageUrl(
  source: ImageSource,
  size: ImageSize = "original",
): string | undefined {
  if (!source) return undefined;

  if (typeof source === "string") {
    return normalizeImageUrl(source);
  }

  const image = source as ResolvableImage;
  const origin =
    normalizeImageUrl(image.origin) ??
    normalizeImageUrl(image.original) ??
    normalizeImageUrl(image.url);

  // 原图就是 origin，只有它算原图。不能回退到 large/small —— 发布页回填时会把压缩图重新提交成原图，越存越糊。
  if (size === "original") return origin;

  // 新接口是平铺尺寸，旧内容和本地上传结果仍可能带 thumbnails。
  for (const key of SIZE_FALLBACKS[size]) {
    const flat = image[key as keyof DtoImageDto];
    const nested = image.thumbnails?.[key as keyof NonNullable<ImageData["thumbnails"]>];
    const url = normalizeImageUrl(flat) ?? normalizeImageUrl(nested);
    if (url) return url;
  }

  // 缩略图全部缺失时用原图兜底：原图永远清晰，比反方向安全。
  return origin;
}

// 没有封面时后端仍会下发字段，形状是 { origin: "", large: "", medium: "", small: "" }。
// 对象恒为真值，只判 `if (cover)` 会一路通过，最后拿空地址进 AsyncImage 退化成占位图 —— 判断有没有图只能看解析结果。
export function hasImage(source: ImageSource): boolean {
  return getImageUrl(source, "small") !== undefined;
}

// 卡片封面：优先文章的 cover，没有（含全空串的图片对象）就用 images[0]，都用指定档位取，不再单独给 cover 换口径。
export function getCoverUrl(
  cover: ImageSource,
  images?: readonly ImageSource[] | null,
  size: ImageSize = "small",
): string | undefined {
  return getImageUrl(cover, size) ?? getImageUrl(images?.[0], size);
}

export function findImageByUrl(
  url: string,
  images: readonly ImageSource[] = [],
): ImageSource {
  const target = normalizeImageUrl(url);
  return images.find((image) => {
    if (!target || !image) return false;
    if (typeof image === "string") return normalizeImageUrl(image) === target;
    const data = image as ResolvableImage;
    return [data.origin, data.original, data.url, data.small, data.medium, data.large,
      ...Object.values(data.thumbnails ?? {})]
      .some((candidate) => normalizeImageUrl(candidate) === target);
  });
}

export function getHtmlViewerImage(src: string, images?: readonly ImageSource[]) {
  const url = src.replace(/&amp;/g, "&");
  const imageData = findImageByUrl(url, images);
  const metadata: Partial<ImageData> | null | undefined = typeof imageData === "object" ? imageData : undefined;
  return {
    imageData,
    previewUrl: url,
    viewerUrl: url,
    originalUrl: getImageUrl(imageData || url, "original"),
    width: metadata?.width,
    height: metadata?.height,
    sizeBytes: metadata?.size,
  };
}

export function resolveHtmlImages(html: string, images: readonly ImageSource[] = []): string {
  return html.replace(/(<img\b[^>]*?\bsrc\s*=\s*)(["'])(.*?)\2/gi, (match, prefix, quote, url) => {
    const image = findImageByUrl(url.replace(/&amp;/g, "&"), images);
    const resolved = image ? getImageUrl(image, "large") : getImageUrl(url, "large");
    return resolved ? `${prefix}${quote}${resolved.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")}${quote}` : match;
  });
}

export function getImageSource(
  source: ImageSource,
  size: ImageSize = "original",
): string | undefined {
  return getImageUrl(source, size);
}
