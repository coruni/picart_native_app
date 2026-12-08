# ProductItemVO


## Properties

Name | Type | Description | Notes
------------ | ------------- | ------------- | -------------
**id** | **string** | 商品雪花 ID | [optional] [default to undefined]
**douyin_product_id** | **string** | 抖音商品 ID | [optional] [default to undefined]
**name** | **string** | 商品名 | [optional] [default to undefined]
**cover** | **string** | 封面 | [optional] [default to undefined]
**price_fen** | **number** | 售价（分） | [optional] [default to undefined]
**commission_rate** | **number** | 佣金率 | [optional] [default to undefined]
**featured_rate** | **number** | 精选比例 | [optional] [default to undefined]
**subsidy_rate** | **number** | 补贴比例 | [optional] [default to undefined]
**visibility** | **number** | 1 public / 2 private | [optional] [default to undefined]
**status** | **number** | 商品状态 | [optional] [default to undefined]
**guild_id** | **string** | 公会雪花 ID | [optional] [default to undefined]
**source** | **number** | 商品来源 | [optional] [default to undefined]
**created_at** | **string** | 创建时间 | [optional] [default to undefined]

## Example

```typescript
import { ProductItemVO } from './api';

const instance: ProductItemVO = {
    id,
    douyin_product_id,
    name,
    cover,
    price_fen,
    commission_rate,
    featured_rate,
    subsidy_rate,
    visibility,
    status,
    guild_id,
    source,
    created_at,
};
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
