# DtoArticleCollectionDto


## Properties

Name | Type | Description | Notes
------------ | ------------- | ------------- | -------------
**avatar** | [**DtoImageDto**](DtoImageDto.md) | Avatar / Cover 图片对象（origin + 三档缩略图，与全站图片口径一致）。 | [optional] [default to undefined]
**cover** | [**DtoImageDto**](DtoImageDto.md) |  | [optional] [default to undefined]
**created_at** | **string** |  | [optional] [default to undefined]
**current** | [**DtoCollectionCurrentDto**](DtoCollectionCurrentDto.md) | Current 当前文章在合集中的位置。 | [optional] [default to undefined]
**description** | **string** |  | [optional] [default to undefined]
**id** | **string** |  | [optional] [default to undefined]
**is_public** | **boolean** |  | [optional] [default to undefined]
**item_count** | **number** |  | [optional] [default to undefined]
**name** | **string** |  | [optional] [default to undefined]
**navigation** | [**DtoCollectionNavigationDto**](DtoCollectionNavigationDto.md) | Navigation 上一篇 / 下一篇（首篇时 prev 不传，末篇时 next 不传）。 | [optional] [default to undefined]
**updated_at** | **string** |  | [optional] [default to undefined]
**views** | **number** |  | [optional] [default to undefined]

## Example

```typescript
import { DtoArticleCollectionDto } from './api';

const instance: DtoArticleCollectionDto = {
    avatar,
    cover,
    created_at,
    current,
    description,
    id,
    is_public,
    item_count,
    name,
    navigation,
    updated_at,
    views,
};
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
