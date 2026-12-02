# DtoImageDto


## Properties

Name | Type | Description | Notes
------------ | ------------- | ------------- | -------------
**large** | **string** | Large 长边 1920px 缩略图。 | [optional] [default to undefined]
**medium** | **string** | Medium 长边 1024px 缩略图。 | [optional] [default to undefined]
**origin** | **string** | Origin 原图绝对地址（空 &#x3D; 该位置没有图片）。 | [optional] [default to undefined]
**small** | **string** | Small 长边 480px 缩略图。 | [optional] [default to undefined]

## Example

```typescript
import { DtoImageDto } from './api';

const instance: DtoImageDto = {
    large,
    medium,
    origin,
    small,
};
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
