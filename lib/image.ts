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
  // 新接口是平铺尺寸，旧内容和本地上传结果仍可能带 thumbnails。
  for (const key of SIZE_FALLBACKS[size]) {
    const flat = image[key as keyof DtoImageDto];
    const nested = image.thumbnails?.[key as keyof NonNullable<ImageData["thumbnails"]>];
    const url = normalizeImageUrl(flat) ?? normalizeImageUrl(nested);
    if (url) return url;
  }

  const original = normalizeImageUrl(image.origin)
    ?? normalizeImageUrl(image.original)
    ?? normalizeImageUrl(image.url);
  if (original || size !== "original") return original;

  // 没有原图的旧数据仍可查看，不能拼接文件名猜原图地址。
  return normalizeImageUrl(image.large)
    ?? normalizeImageUrl(image.thumbnails?.large)
    ?? normalizeImageUrl(image.medium)
    ?? normalizeImageUrl(image.small);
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
