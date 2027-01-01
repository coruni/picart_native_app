# DtoCertificationTypeDto


## Properties

Name | Type | Description | Notes
------------ | ------------- | ------------- | -------------
**code** | **string** |  | [optional] [default to undefined]
**description** | **string** | Description 这个身份代表什么（申请页说明文字）。 | [optional] [default to undefined]
**icon** | [**DtoImageDto**](DtoImageDto.md) | Icon 角标图标（origin + 三档缩略图对象，与全站图片口径一致）。 | [optional] [default to undefined]
**name** | **string** |  | [optional] [default to undefined]
**require_materials** | **boolean** | RequireMaterials 申请时是否必须提交材料。 | [optional] [default to undefined]
**sort** | **number** |  | [optional] [default to undefined]

## Example

```typescript
import { DtoCertificationTypeDto } from './api';

const instance: DtoCertificationTypeDto = {
    code,
    description,
    icon,
    name,
    require_materials,
    sort,
};
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
