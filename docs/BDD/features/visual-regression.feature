# language: zh-CN
# 视觉回归(应用自比):每屏当前截图 vs 已认可基线(tests/e2e/visual-regression-baselines/)。
# 更新基线: E2E_UPDATE_VISUAL=1 npm run test:e2e:visual-regression
# 屏幕的路由与就绪条件在 tests/e2e/screens.js 的 VISUAL_SCREENS 注册表里。
功能: 视觉回归（应用自比快照）
  作为团队
  我们希望每个核心屏幕的渲染与上次认可的样子逐像素一致
  以便无声的视觉回归(错位/丢样式/字体回退)能被自动拦下

  背景:
    假如 视觉快照种子已就绪（管理员 + 心动资料 + 收到点赞 + 过往活动 + 互相心动）

  场景大纲: 屏幕视觉自比
    当 我进入视觉快照屏幕 "<屏幕>"
    那么 当前屏幕截图应与视觉基线一致

    例子:
      | 屏幕                 |
      | welcome             |
      | discover            |
      | event-detail        |
      | register-confirm    |
      | register-success    |
      | profile             |
      | heart-deck          |
      | heart-my-profile    |
      | heart-likes         |
      | admin-heart         |
      | heart-discover      |
      | candidate-matched   |
      | admin-heart-profile |

  场景: 无资料门禁视觉自比
    假如 无资料用户种子已就绪
    当 我进入视觉快照屏幕 "heart-intro-no-profile"
    那么 当前屏幕截图应与视觉基线一致

  # 空牌组只展示"都看完啦"标题与说明,不提供"编辑我的资料"按钮(见 heart-swipe.feature 空牌组场景)。
  场景: 空牌组视觉自比
    假如 空牌组种子已就绪（有资料且已划完所有候选）
    当 我进入视觉快照屏幕 "heart-deck-empty"
    那么 当前屏幕截图应与视觉基线一致
