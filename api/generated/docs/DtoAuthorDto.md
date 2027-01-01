# DtoAuthorDto


## Properties

Name | Type | Description | Notes
------------ | ------------- | ------------- | -------------
**article_count** | **number** | 内容与社交计数（作者卡片 / 关注按钮旁展示）。 | [optional] [default to undefined]
**avatar** | [**DtoImageDto**](DtoImageDto.md) | Avatar 头像（origin + 三档缩略图，2026-12-02 起图片字段统一为对象）。 | [optional] [default to undefined]
**certification** | [**DtoCertificationBriefDto**](DtoCertificationBriefDto.md) | Certification 已通过的认证详情；未认证时不传（展示认证角标）。 | [optional] [default to undefined]
**created_at** | **string** | CreatedAt 注册时间（作者卡片的「加入于」）。 | [optional] [default to undefined]
**description** | **string** | Description 个人简介（作者卡片展示）。 | [optional] [default to undefined]
**equipped_decorations** | [**{ [key: string]: DtoEquippedDecorationDto; }**](DtoEquippedDecorationDto.md) | EquippedDecorations 作者当前佩戴的装饰品，按 type 分组。  空时不传（不是 null、不是空对象）—— 见 docs/21 §一 规则 ③。 对齐原 NestJS processUserDecorations()：Record&lt;decorationType, Decoration&gt;。 | [optional] [default to undefined]
**experience** | **number** |  | [optional] [default to undefined]
**follower_count** | **number** |  | [optional] [default to undefined]
**following_count** | **number** |  | [optional] [default to undefined]
**id** | **string** |  | [optional] [default to undefined]
**is_followed** | **boolean** |  | [optional] [default to undefined]
**is_member** | **boolean** | IsMember 是否会员（展示会员标识）；IsFollowed 当前访客是否已关注该作者。 | [optional] [default to undefined]
**level** | **number** | Level 用户等级；Experience 经验值（等级进度条用）。 | [optional] [default to undefined]
**likes** | **number** |  | [optional] [default to undefined]
**nick_id** | **number** |  | [optional] [default to undefined]
**nick_id_str** | **string** |  | [optional] [default to undefined]
**nickname** | **string** |  | [optional] [default to undefined]
**username** | **string** |  | [optional] [default to undefined]

## Example

```typescript
import { DtoAuthorDto } from './api';

const instance: DtoAuthorDto = {
    article_count,
    avatar,
    certification,
    created_at,
    description,
    equipped_decorations,
    experience,
    follower_count,
    following_count,
    id,
    is_followed,
    is_member,
    level,
    likes,
    nick_id,
    nick_id_str,
    nickname,
    username,
};
```

[[Back to Model list]](../README.md#documentation-for-models) [[Back to API list]](../README.md#documentation-for-api-endpoints) [[Back to README]](../README.md)
