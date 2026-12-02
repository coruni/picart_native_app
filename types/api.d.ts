import type { DtoImageDto, DtoThumbnailsDto } from "@/api";

// 新接口的图片尺寸为平铺字段，旧缓存仍可能带元信息和 thumbnails。
export interface ImageData extends DtoImageDto {
  url?: string;
  width?: number;
  height?: number;
  size?: number;
  original?: string;
  thumbnails?: DtoThumbnailsDto;
}
