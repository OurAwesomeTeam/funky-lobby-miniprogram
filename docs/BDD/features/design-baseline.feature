# language: zh-CN
# 设计基线一致性:小程序当前渲染 vs 设计稿原型基线(tests/e2e/design-baselines/,
# 由 tests/e2e/design-render.js 从 .design-ref 原型渲染生成;app 截图不可更新该基线)。
# 屏幕路由/就绪条件与种子组定义在 tests/e2e/screens.js(DESIGN_SCREENS / DESIGN_SEED_GROUPS)。
功能: 设计基线一致性（实现还原设计稿）
  作为团队
  我们希望小程序每屏的实现持续还原设计稿
  以便实现偏离设计(布局/配色/文案错位)时立即暴露

  # 语义说明(与旧 runner 等价):跨引擎(原型 Chromium vs 小程序 webview)渲染
  # 天然有出入,本套件默认"对比并记录"(diff 报告在 test-results/e2e-design/diff/,
  # 金标准是人工审阅);设 E2E_DESIGN_STRICT=1 时差异超阈值直接判失败。

  场景大纲: 屏幕与设计稿一致
    假如 设计种子组 "<种子组>" 已就绪
    当 我进入设计快照屏幕 "<屏幕>"
    那么 当前屏幕截图应与设计基线对比（方法 <方法>，差异记录到报告）

    例子:
      | 种子组      | 屏幕                       | 方法       |
      | base       | welcome                    | pixelmatch |
      | base       | discover                   | pixelmatch |
      | base       | event-detail               | ssim       |
      | base       | event-detail-unregistered  | ssim       |
      | base       | event-register             | pixelmatch |
      | base       | register-success           | pixelmatch |
      | base       | my-events-incoming         | pixelmatch |
      | base       | heart-discover-grid        | pixelmatch |
      | base       | heart-my-profile           | pixelmatch |
      | base       | heart-edit-profile         | ssim       |
      | past       | my-events-past             | pixelmatch |
      | past       | user-profile               | pixelmatch |
      | adminMatch | heart-lobby-swipe          | pixelmatch |
      | adminMatch | heart-candidate-profile    | ssim       |
      | adminMatch | heart-likes                | pixelmatch |
      | adminMatch | admin-heart-lobby          | pixelmatch |
      | adminMatch | admin-heart-profile        | ssim       |
      | admin      | admin-workbench            | pixelmatch |
      | admin      | admin-event-list           | pixelmatch |
      | admin      | admin-edit-event           | ssim       |
