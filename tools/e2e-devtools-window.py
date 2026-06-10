#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""跨平台版「把 e2e 的微信开发者工具窗口移到专用显示器」。

取代原来的 Hammerspoon 脚本(funky-e2e-devtools.lua,仅 macOS 且依赖 Hammerspoon)。
用 pywinctl + pymonctl 做窗口/显示器操作,理论上 macOS / Windows 通用(WeChat DevTools
没有 Linux 版,故只针对这两个平台)。tests/e2e/run.js 会在三个时机分别调用:

    python3 tools/e2e-devtools-window.py snapshot    # launch 之前:记录已存在的 DevTools 窗口
    python3 tools/e2e-devtools-window.py move-out     # launch 之后:把"新出现"的窗口移到专屏并铺满
    python3 tools/e2e-devtools-window.py move-back     # 跑完后:还原窗口到原位置/大小

设计要点(与 Hammerspoon 版一致):
  * 靠"snapshot 后新出现的窗口"锁定 e2e 那个窗口,绝不动你别的项目的 DevTools 窗口;
    只有一个窗口时直接移(无歧义)。找不到新窗口则什么都不动(宁可不动也不误移)。
  * 三次调用是三个独立进程,窗口集合/原始位置等状态写到临时 JSON 文件里跨进程传递。
  * 关键是把窗口移到"空的专用显示器"上,从而不被任何窗口遮挡——这才是截图稳定的根因。
    铺满(resize)是尽力而为:macOS 上 DevTools(NW.js)窗口会拒绝改大小,但 SDK 截图
    走的是 miniProgram.screenshot() 渲染,跟窗口像素尺寸无关,所以不铺满也不影响截图。

平台/权限注意:
  * macOS 上移动"别的 App 的窗口"需要给「运行测试的那个进程(你的终端 / node)」开启
    辅助功能(Accessibility)权限,否则 move 会失败。pywinctl 走的是 AppleScript/System Events。
  * macOS 上窗口句柄是 (appName, title),DevTools 多窗口同标题时无法区分——此时退化为
    "不动"(安全),单窗口的常规场景不受影响。
  * pymonctl 给显示器名字带 `_<id>` 后缀(如 `WechatDevMonitor_15`),所以按前缀匹配。

环境变量:
  WECHAT_DEVTOOLS_APP      覆盖 DevTools 进程名匹配子串(默认含 wechatdevtools / 微信开发者工具)
  WECHAT_DEV_MONITOR       专用显示器名前缀(默认 WechatDevMonitor)
  WECHAT_HOME_MONITOR      结束后回到的显示器名前缀(默认空 -> 主显示器)
  E2E_DEVTOOLS_STATE_FILE  跨进程状态文件路径(默认系统临时目录下)
"""

import json
import os
import sys
import tempfile

DEFAULT_APP_SUBSTRINGS = ["wechatdevtools", "微信开发者工具", "wechatwebdevtools", "wechat devtools"]
TARGET_MONITOR_PREFIX = os.environ.get("WECHAT_DEV_MONITOR", "WechatDevMonitor")
HOME_MONITOR_PREFIX = os.environ.get("WECHAT_HOME_MONITOR", "")  # 空 -> 主显示器
STATE_FILE = os.environ.get("E2E_DEVTOOLS_STATE_FILE") or os.path.join(
    tempfile.gettempdir(), "funky-e2e-devtools-window.json"
)


def log(msg):
    print("[funky-e2e] " + msg, file=sys.stderr)


def app_substrings():
    override = os.environ.get("WECHAT_DEVTOOLS_APP")
    return [override.lower()] if override else DEFAULT_APP_SUBSTRINGS


def is_devtools(win):
    try:
        name = (win.getAppName() or "").lower()
    except Exception:
        return False
    return any(sub.lower() in name for sub in app_substrings())


def handle_key(win):
    """跨进程稳定的窗口标识:Windows 是 HWND(int),macOS 是 (app, title) 元组。"""
    try:
        h = win.getHandle()
    except Exception:
        h = getattr(win, "title", None)
    if isinstance(h, (list, tuple)):
        return "\x1f".join(str(p) for p in h)
    return str(h)


def devtools_windows(pwc):
    return [w for w in pwc.getAllWindows() if is_devtools(w)]


def find_monitor(pmc, prefix):
    if not prefix:
        return None
    low = prefix.lower()
    for m in pmc.getAllMonitors():
        if m.name.lower().startswith(low) or low in m.name.lower():
            return m
    return None


def home_monitor(pmc):
    return find_monitor(pmc, HOME_MONITOR_PREFIX) or pmc.getPrimary()


def load_state():
    try:
        with open(STATE_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {"snapshot": [], "moved": {}}


def save_state(state):
    try:
        with open(STATE_FILE, "w", encoding="utf-8") as f:
            json.dump(state, f, ensure_ascii=False)
    except Exception as e:
        log("写入状态文件失败:%s" % e)


def box_tuple(win):
    b = win.box
    return [int(b.left), int(b.top), int(b.width), int(b.height)]


def place(win, left, top, width, height):
    """移动 + 改大小 + 抬到前面;每步单独 try,部分失败也尽量完成。"""
    try:
        win.moveTo(int(left), int(top))
    except Exception as e:
        log("moveTo 失败:%s" % e)
    try:
        win.resizeTo(int(width), int(height))
    except Exception as e:
        log("resizeTo 失败:%s" % e)
    for m in ("raiseWindow", "activate"):
        if hasattr(win, m):
            try:
                getattr(win, m)()
                break
            except Exception:
                continue


def cmd_snapshot(pwc, pmc):
    wins = devtools_windows(pwc)
    state = load_state()
    state["snapshot"] = [handle_key(w) for w in wins]
    state["moved"] = {}
    save_state(state)
    log("snapshot:记录 %d 个已存在窗口" % len(wins))
    return 0


def cmd_move_out(pwc, pmc):
    target = find_monitor(pmc, TARGET_MONITOR_PREFIX)
    if not target:
        log("move-out:找不到显示器前缀 '%s'——不动任何窗口" % TARGET_MONITOR_PREFIX)
        return 0
    state = load_state()
    before = set(state.get("snapshot", []))
    cur = devtools_windows(pwc)
    if len(cur) <= 1:
        cands = cur  # 唯一窗口,无歧义
    else:
        cands = [w for w in cur if handle_key(w) not in before]
    if not cands:
        log("move-out:未发现新窗口(可能同标题无法区分)——不动任何窗口")
        return 0
    px, py = int(target.position.x), int(target.position.y)
    pw, ph = int(target.size.width), int(target.size.height)
    moved = state.setdefault("moved", {})
    for w in cands:
        key = handle_key(w)
        if key not in moved:
            moved[key] = box_tuple(w)  # 记下铺满前的大小/位置,move-back 时还原
        place(w, px, py, pw, ph)
    save_state(state)
    log("move-out:已把 %d 个窗口移到 %s(尽量铺满)" % (len(cands), target.name))
    return 0


def cmd_move_back(pwc, pmc):
    state = load_state()
    moved = state.get("moved", {})
    if not moved:
        log("move-back:无记录,跳过")
        return 0
    by_key = {handle_key(w): w for w in devtools_windows(pwc)}
    home = home_monitor(pmc)
    n = 0
    for key, box in moved.items():
        w = by_key.get(key)
        if not w:
            continue
        left, top, width, height = box
        # 还原到 e2e 前的原始位置/大小(原本就在主屏,等价于移回主屏)。
        place(w, left, top, width, height)
        n += 1
    state["moved"] = {}
    state["snapshot"] = []
    save_state(state)
    log("move-back:已还原 %d 个窗口(主屏 %s)" % (n, home.name if home else "?"))
    return 0


def cmd_debug(pwc, pmc):
    log("显示器:" + ", ".join(repr(m.name) for m in pmc.getAllMonitors()))
    log("主显示器:%r" % pmc.getPrimary().name)
    wins = devtools_windows(pwc)
    log("DevTools 窗口数:%d" % len(wins))
    for w in wins:
        log("  key=%r title=%r box=%s" % (handle_key(w), getattr(w, "title", ""), box_tuple(w)))
    log("状态文件:%s" % STATE_FILE)
    return 0


COMMANDS = {
    "snapshot": cmd_snapshot,
    "move-out": cmd_move_out,
    "move-back": cmd_move_back,
    "debug": cmd_debug,
}


def main(argv):
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        print("用法: e2e-devtools-window.py {%s}" % "|".join(COMMANDS))
        return 0
    cmd = argv[0]
    if cmd not in COMMANDS:
        log("未知命令:%s(可用:%s)" % (cmd, ", ".join(COMMANDS)))
        return 2
    try:
        import pywinctl
        import pymonctl
    except Exception as e:
        # 没装依赖就静默跳过(退出码 0),不影响 e2e。安装:pip install -r tools/requirements-e2e.txt
        log("未安装 pywinctl/pymonctl,跳过窗口管理(%s)" % e)
        return 0
    try:
        return COMMANDS[cmd](pywinctl, pymonctl)
    except Exception as e:
        # 任何运行期错误都不应让 e2e 挂掉;打印后静默跳过。
        log("%s 执行出错(忽略):%s" % (cmd, e))
        return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
