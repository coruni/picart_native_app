# DtoApplyCertificationRequest


## Properties

Name | Type | Description | Notes
------------ | ------------- | ------------- | -------------
**description** | **string** |  | [optional] [default to undefined]
**materials** | **Array&lt;string&gt;** |  | [optional] [default to undefined]
**organization_name** | **string** |  | [optional] [default to undefined]
**real_name** | **string** |  | [optional] [default to undefined]
**slogan** | **string** |  | [optional] [default to undefined]
**type** | **string** | Type 认证身份类型 code，**必须是 GET /user/certification/types 里返回的某个 code** （2026-12-02：身份有多种，存表可后台增减，客户端不要写死）。 传不存在的 code → 10008；传已停用（enabled&#x3D;false）的 code → 20032。 | [default to undefined]

## Example

```typescript
import { DtoApplyCertificationRequest } from './api';

const instance: DtoApplyCertificationRequest = {
    description,
    materials,
    organization_name,
    real_name,
    slogan,
    type,
};
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
