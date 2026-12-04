# GuildItemVO

★ ID = 公会雪花 ID（YG 2026-10-29 终版：对外 id 即雪花，自增不出参）。 0.2.6 扩展（契约 §3.2）：badge/recruit_status/category + 统计四格。

## Properties

Name | Type | Description | Notes
------------ | ------------- | ------------- | -------------
**id** | **string** | 雪花 ID（字符串） | [default to undefined]
**guild_no** | **string** | guild_no | [default to undefined]
**name** | **string** | 名称 | [default to undefined]
**type** | **number** | type | [default to undefined]
**status** | **number** | 状态码（含义随接口语义） | [default to undefined]
**member_count** | **number** | member_count | [default to undefined]
**cover** | **string** | cover | [default to undefined]
**avatar** | **string** | Avatar 公会头像（YG 2026-11-25；与 Cover 封面不同：头像&#x3D;小图标，封面&#x3D;大图） | [default to undefined]
**has_applied** | **boolean** | HasApplied 登录后标出当前用户是否已有该公会在途申请；未登录恒 false。 | [default to undefined]
**is_member** | **boolean** | IsMember 登录后标出当前用户是否已是该公会有效会员；未登录恒 false（0.2.6 契约 §3.2）。 | [default to undefined]
**badge** | **string** | Badge 认证徽章：\&#39;\&#39; 无 / official 官方认证 / gold 金牌公会（0.2.6） | [default to undefined]
**recruit_status** | **number** | RecruitStatus 招募状态：1 正在招募 / 0 暂停招募（0.2.6） | [default to undefined]
**category** | **string** | Category 主营类目（0.2.6） | [default to undefined]
**product_count** | **number** | ProductCount 公会商品数（0.2.6 统计四格） | [default to undefined]
**month_gmv_fen** | **number** | MonthGmvFen 本月成交额（分；账单域聚合，0.2.6） | [default to undefined]
**month_sales** | **number** | MonthSales 本月成交笔数（0.2.6） | [default to undefined]

## Example

```typescript
import { GuildItemVO } from './api';

const instance: GuildItemVO = {
    id,
    guild_no,
    name,
    type,
    status,
    member_count,
    cover,
    avatar,
    has_applied,
    is_member,
    badge,
    recruit_status,
    category,
    product_count,
    month_gmv_fen,
    month_sales,
};
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
