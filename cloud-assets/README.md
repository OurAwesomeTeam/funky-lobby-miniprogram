# cloud-assets — 待上传云存储的内容图片

这些是**内容数据图片**（活动环境照 + 心动 LOBBY 人物照），不属于小程序主包，
已通过 `project.config.json` 的 `packOptions.ignore` 排除打包，仅保留在仓库里方便日后上传。

> ⚠️ 在上传到云存储之前，`utils/data.js` 与 `cloudfunctions/seed/seedData.js` 里仍用
> `/images/xxx.png` 引用它们——这些图在模拟器里会显示为空白，属预期现象。

## 文件清单与引用位置

| 文件 | 用途 | 被引用处 |
|---|---|---|
| `space_dining_wide.png` | 活动封面 / 心动照片 | data.js, seedData.js |
| `space_storefront.png` | 活动封面 / 心动照片 | data.js, seedData.js |
| `space_night_shisha.png` | 活动封面 / 心动照片 | data.js, seedData.js |
| `space_lounge_yellow.png` | 心动照片（HEART_ME） | data.js |
| `event_cover_white.png` | 活动封面（Funky Open Night） | data.js, seedData.js |
| `heart_portrait_1.jpg` | 心动 LOBBY 人物照 | data.js, seedData.js |
| `room_key_1680.png` | 房卡图（当前未引用） | — |
| `looby_mascot_walking.png` | 吉祥物（当前未引用） | — |
| `wordmark_with_flower.png` | 字标（当前未引用） | — |

## Phase 1 上传步骤（云环境就绪后）

1. 用 `wx.cloud.uploadFile` 或控制台「存储」把本目录图片传到云存储，
   建议路径前缀：`events/`（活动封面）、`heart/`（人物照）。
2. 记录每个文件返回的 `fileID`（形如 `cloud://env.xxx/events/space_dining_wide.png`）。
3. 把 `seedData.js`（和 `data.js` 的本地兜底）里对应的 `/images/xxx` 替换为该 `fileID`。
4. 前端 `<image>` 直接用 `fileID` 即可显示；列表批量取 URL 可用 `wx.cloud.getTempFileURL`。

> 仍留在主包里的图片：`images/funky_lobby_logo_card.jpg`（topbar logo，已压到 45K）、
> `images/flower_mark.svg`。这些是 App 品牌/UI 资源，不上云。
