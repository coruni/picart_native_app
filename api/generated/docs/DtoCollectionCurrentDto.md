# DtoCollectionCurrentDto


## Properties

Name | Type | Description | Notes
------------ | ------------- | ------------- | -------------
**article_id** | **string** |  | [optional] [default to undefined]
**index** | **number** | Index 1-based 序号（第几篇）。找不到时为 0。 | [optional] [default to undefined]
**item_id** | **string** | ItemID collection_items 行 ID（不是文章 ID）。 | [optional] [default to undefined]
**sort** | **number** |  | [optional] [default to undefined]

## Example

```typescript
import { DtoCollectionCurrentDto } from './api';

const instance: DtoCollectionCurrentDto = {
    article_id,
    index,
    item_id,
    sort,
};
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
