# DtoUploadWatermarkDto


## Properties

Name | Type | Description | Notes
------------ | ------------- | ------------- | -------------
**enabled** | **boolean** | Enabled 水印总开关（config 键 upload_watermark_enabled）。 | [optional] [default to undefined]
**location** | **number** | Location 单点定位的九宫格位置（type&#x3D;2 生效）：   1 左上  2 上中  3 右上   4 中左  5 中中  6 中右   7 左下  8 下中  9 右下 | [optional] [default to undefined]
**opacity** | **number** | Opacity 不透明度 0~1（config 键 upload_watermark_opacity_percent 除以 100）。 默认 0.16 —— 淡到不干扰看图，但截图外传时仍能追溯来源。 | [optional] [default to undefined]
**position** | **string** | Position 【已废弃】旧字符串位置，type/location 生效后被忽略；仅为兼容旧前端保留。 | [optional] [default to undefined]
**skip_scenes** | **Array&lt;string&gt;** | SkipScenes 不加水印的上传场景（固定含 avatar：头像不加水印）。 | [optional] [default to undefined]
**text_template** | **string** | TextTemplate 水印文案模板（config 键 upload_watermark_text_template）。 占位符：{nickname} 上传者昵称、{username} 用户名、{site} 站点名。 | [optional] [default to undefined]
**type** | **number** | Type 水印形态（2026-12-02）：1&#x3D;全屏平铺（斜向铺满），2&#x3D;单点定位。 | [optional] [default to undefined]

## Example

```typescript
import { DtoUploadWatermarkDto } from './api';

const instance: DtoUploadWatermarkDto = {
    enabled,
    location,
    opacity,
    position,
    skip_scenes,
    text_template,
    type,
};
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
