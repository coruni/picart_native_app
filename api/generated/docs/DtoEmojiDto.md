# DtoEmojiDto


## Properties

Name | Type | Description | Notes
------------ | ------------- | ------------- | -------------
**category** | **string** |  | [optional] [default to undefined]
**code** | **string** |  | [optional] [default to undefined]
**created_at** | **string** |  | [optional] [default to undefined]
**file_size** | **number** |  | [optional] [default to undefined]
**height** | **number** |  | [optional] [default to undefined]
**id** | **string** |  | [optional] [default to undefined]
**is_public** | **boolean** |  | [optional] [default to undefined]
**mime_type** | **string** |  | [optional] [default to undefined]
**name** | **string** |  | [optional] [default to undefined]
**status** | **string** | active / inactive / deleted | [optional] [default to undefined]
**tags** | **string** | 逗号分隔（原实现如此） | [optional] [default to undefined]
**type** | **string** | system / user | [optional] [default to undefined]
**updated_at** | **string** |  | [optional] [default to undefined]
**url** | [**DtoImageDto**](DtoImageDto.md) |  | [optional] [default to undefined]
**use_count** | **number** |  | [optional] [default to undefined]
**user_id** | **string** |  | [optional] [default to undefined]
**width** | **number** |  | [optional] [default to undefined]

## Example

```typescript
import { DtoEmojiDto } from './api';

const instance: DtoEmojiDto = {
    category,
    code,
    created_at,
    file_size,
    height,
    id,
    is_public,
    mime_type,
    name,
    status,
    tags,
    type,
    updated_at,
    url,
    use_count,
    user_id,
    width,
};
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
