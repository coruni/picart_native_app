# DtoAuditCertificationRequest


## Properties

Name | Type | Description | Notes
------------ | ------------- | ------------- | -------------
**reason** | **string** | Reason 审核意见（拒绝时建议填写，会回显给申请人）。 | [optional] [default to undefined]
**status** | **string** | Status 审核结论：**只有 APPROVED / REJECTED 两个合法值**（PENDING/REVOKED 传进来是 10008）。 | [default to undefined]

## Example

```typescript
import { DtoAuditCertificationRequest } from './api';

const instance: DtoAuditCertificationRequest = {
    reason,
    status,
};
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
