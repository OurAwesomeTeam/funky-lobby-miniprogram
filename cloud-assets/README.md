# cloud-assets — 云存储内容图片

这些是**内容数据图片**（活动环境照 + 心动 LOBBY 人物照），不属于小程序主包，
已通过 `project.config.json` 的 `packOptions.ignore` 排除打包，仅保留在仓库里方便日后重传。

活动封面图已上传到 CloudBase 云存储 `events/seed/`，但 seed 现在不再生成虚拟活动。
如果后台新建活动需要复用这些图，直接使用对应的云端 fileID。心动资料示例照片已使用
`heart/seed/generated-20260604/` 下的云端 fileID。

## 文件清单与引用位置

| 文件 | 用途 | 被引用处 |
|---|---|---|
| `space_dining_wide.png` | 活动封面 / 心动照片 | 云存储备用 |
| `space_storefront.png` | 活动封面 / 心动照片 | 云存储备用 |
| `space_night_shisha.png` | 活动封面 / 心动照片 | 云存储备用 |
| `space_lounge_yellow.png` | 备用心动照片 | — |
| `event_cover_white.png` | 活动封面（Funky Open Night） | 云存储备用 |
| `heart_portrait_1.jpg` | 心动 LOBBY 人物照 | seedData.js |
| `room_key_1680.png` | 房卡图（当前未引用） | — |
| `looby_mascot_walking.png` | 吉祥物（当前未引用） | — |
| `wordmark_with_flower.png` | 字标（当前未引用） | — |

## 云端位置

目标环境：`funky-lobby-release-env-d3a9637e`

| 本地文件 | 云存储路径 |
|---|---|
| `event_cover_white.png` | `events/seed/event_cover_white.png` |
| `space_dining_wide.png` | `events/seed/space_dining_wide.png` |
| `space_night_shisha.png` | `events/seed/space_night_shisha.png` |
| `space_storefront.png` | `events/seed/space_storefront.png` |

前端 `<image>` 直接用 `cloud://...` fileID 即可显示；列表批量取 URL 可用
`wx.cloud.getTempFileURL`。

> 仍留在主包里的图片：`images/funky_lobby_logo_card.jpg`（topbar logo，已压到 45K）、
> `images/flower_mark.svg`。这些是 App 品牌/UI 资源，不上云。
