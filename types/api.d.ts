import type { DtoImageDto, DtoThumbnailsDto } from "@/api";

// 后端图片模型已统一成 origin（原图）+ large/medium/small（三档缩略图）。
// 这里只保留旧的图片缓存和本地上传结果可能带的字段，新代码不要再用 original / url 当原图。
export interface ImageData extends DtoImageDto {
  url?: string;
  width?: number;
  height?: number;
  size?: number;
  original?: string;
  thumbnails?: DtoThumbnailsDto;
}
