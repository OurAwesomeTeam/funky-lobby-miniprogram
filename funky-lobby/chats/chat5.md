# 资料可见性管理

_Started 2026-05-28 10:06 UTC_

---

## User

第12屏的资料列表里，每一个人可以有一个visible和hidden的状态。但是要切换状态的话，就要点进这个人的资料，然后管理员才可以切换他的状态。然后资料列表里应该有一个条状的提醒提醒，现在还有多少人的资料是隐藏状态。

## User

Apply comment

## User

Apply comment

## Assistant

_[tool: grep]_

_[tool: read_file]_

_[tool: grep]_

_[tool: read_file]_

_[tool: grep]_

_[tool: str_replace_edit]_

Now let me find the end of the file to add the new AnonLikesNotice component:

_[tool: read_file]_

_[tool: str_replace_edit]_

Now update the styles to support the new layout (close button, fresh count, two-line text):

_[tool: str_replace_edit]_

_[tool: done]_

_[tool: fork_verifier_agent]_

改好了 ✓

第08屏「我的心动 · 结果」的提醒条：
- 改成了**可关闭**的卡片（右侧 × 按钮）。
- 主行显示「**+N** 个人对你心动 / 新心动」— 是上次关闭之后新增的数量。
- 副行显示「共 N 人 · 互相后才能看到对方」— 总数。
- 关闭状态记在 `localStorage`（`fl-anon-likes-seen`），有新的心动到来后会再次出现。
- 全部互相完成 / 还没人心动时整条隐藏。

## User

Verifier agent check completed

## Assistant

全部通过 ✓

