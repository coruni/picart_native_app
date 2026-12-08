# DtoCommentArticleBriefDto


## Properties

Name | Type | Description | Notes
------------ | ------------- | ------------- | -------------
**author_id** | **string** |  | [optional] [default to undefined]
**category** | [**DtoCategoryBriefDto**](DtoCategoryBriefDto.md) |  | [optional] [default to undefined]
**cover** | **string** |  | [optional] [default to undefined]
**id** | **string** |  | [optional] [default to undefined]
**images** | [**Array&lt;DtoImageDto&gt;**](DtoImageDto.md) | Images 文章图片（2026-12-04 用户指定）：作者上传的 images 优先， 为空时从正文 content 的 &lt;img&gt; 标签兜底提取。空时输出 []（docs/21 数组规则）。  与 ArticleDto.Images 同口径 —— 每项是 {origin,large,medium,small} 图片对象。 前端评论卡片可据此显示缩略图，不必再单独请求文章详情。 | [optional] [default to undefined]
**summary** | **string** |  | [optional] [default to undefined]
**title** | **string** |  | [optional] [default to undefined]

## Example

```typescript
import { DtoCommentArticleBriefDto } from './api';

const instance: DtoCommentArticleBriefDto = {
    author_id,
    category,
    cover,
    id,
    images,
    summary,
    title,
};
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
