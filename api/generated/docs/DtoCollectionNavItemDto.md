# DtoCollectionNavItemDto


## Properties

Name | Type | Description | Notes
------------ | ------------- | ------------- | -------------
**article_id** | **string** |  | [optional] [default to undefined]
**cover** | [**DtoImageDto**](DtoImageDto.md) |  | [optional] [default to undefined]
**index** | **number** | Index 1-based 序号（与 current.index 同口径）。 | [optional] [default to undefined]
**item_id** | **string** |  | [optional] [default to undefined]
**title** | **string** |  | [optional] [default to undefined]

## Example

```typescript
import { DtoCollectionNavItemDto } from './api';

const instance: DtoCollectionNavItemDto = {
    article_id,
    cover,
    index,
    item_id,
    title,
};
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
