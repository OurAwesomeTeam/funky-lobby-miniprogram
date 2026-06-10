// 系统区域(状态栏/胶囊/底部安全区)遮挡检查 —— 从旧 run.js 原样移植。
const assert = require('assert');

const SYSTEM_CHROME_SAFE_SELECTORS = [
  '[data-testid]',
  'text',
  'image',
  'input',
  'textarea',
  'button',
  'fl-icon',
  '.fl-topbar__logo',
  '.fl-topbar__icon-btn',
  '.fl-topbar__plaque',
  '.fl-back-pill',
  '.fl-cta',
  '.fl-pill-btn',
  '.fl-fav-btn',
  '.fl-event-card',
  '.fl-tabbar__item',
  '.fl-mine-handle',
  '.fl-mine-sheet__grab',
  '.fl-mine-sheet__title',
  '.fl-mine-sheet__close',
  '.fl-welcome__art',
  '.fl-welcome__copy',
  '.fl-welcome__cta',
  '.fl-welcome__primary',
  '.fl-welcome__secondary',
  '.fl-welcome__alt',
  '.fl-confirm__art',
  '.fl-confirm__copy',
  '.fl-confirm__cta',
  '.fl-confirm__stamp',
];

// 安装"带刘海 + 底部安全区"的机型档案(mock 窗口指标),返回检查所需的几何信息。
async function installNotchedDisplayProfile(miniProgram) {
  const system = await miniProgram.systemInfo();
  const width = system.windowWidth || system.screenWidth || 390;
  const height = system.windowHeight || system.screenHeight || 844;
  const screenHeight = system.screenHeight || height;
  const statusBarHeight = Math.max(44, system.statusBarHeight || 0);
  const capsuleWidth = Math.min(96, Math.max(88, Math.round(width * 0.24)));
  const realSafeBottom = system.safeArea && system.screenHeight
    ? Math.max(0, system.screenHeight - system.safeArea.bottom)
    : 0;
  const safeArea = Object.assign({}, system.safeArea || {}, {
    left: 0,
    right: width,
    top: statusBarHeight,
    bottom: screenHeight - realSafeBottom,
    width,
    height: screenHeight - realSafeBottom - statusBarHeight,
  });
  const menuButtonRect = {
    left: width - capsuleWidth - 8,
    right: width - 8,
    top: statusBarHeight + 3,
    bottom: statusBarHeight + 35,
    width: capsuleWidth,
    height: 32,
  };
  const profile = {
    systemInfo: Object.assign({}, system, {
      windowWidth: width,
      windowHeight: height,
      screenWidth: system.screenWidth || width,
      screenHeight,
      statusBarHeight,
      safeArea,
    }),
    windowWidth: width,
    windowHeight: height,
    screenHeight,
    statusBarHeight,
    menuButtonRect,
    menuRightInset: Math.max(22, width - menuButtonRect.left + 8),
    safeAreaBottomInset: realSafeBottom,
  };

  await miniProgram.mockWxMethod('getWindowInfo', profile.systemInfo);
  await miniProgram.mockWxMethod('getSystemInfoSync', profile.systemInfo);
  await miniProgram.mockWxMethod('getMenuButtonBoundingClientRect', profile.menuButtonRect);

  await miniProgram.evaluate((metrics) => {
    const app = getApp();
    if (!app || !app.globalData) return false;
    Object.assign(app.globalData, {
      statusBarHeight: metrics.statusBarHeight,
      menuButtonRect: metrics.menuButtonRect,
      menuRightInset: metrics.menuRightInset,
      safeAreaBottomInset: metrics.safeAreaBottomInset,
    });
    return true;
  }, profile);

  return profile;
}

// 撤销机型档案 mock(避免泄漏到后续视觉快照等场景)。
async function restoreDisplayProfile(miniProgram) {
  for (const method of ['getWindowInfo', 'getSystemInfoSync', 'getMenuButtonBoundingClientRect']) {
    try { await miniProgram.restoreWxMethod(method); } catch (e) {}
  }
}

async function assertPageAvoidsSystemChrome(page, display, pageName) {
  const viewport = {
    width: display.windowWidth,
    height: display.windowHeight,
  };
  const topZones = [
    {
      name: '状态栏/灵动岛',
      rect: { left: 0, top: 0, right: viewport.width, bottom: display.statusBarHeight },
    },
    {
      name: '微信右上角胶囊',
      rect: expandRect(display.menuButtonRect, 4),
    },
  ];
  const topRects = await collectVisibleRects(page, SYSTEM_CHROME_SAFE_SELECTORS, viewport);

  for (const item of topRects) {
    for (const zone of topZones) {
      assert(
        !rectsOverlap(item.rect, zone.rect),
        `${pageName} 的 ${item.label} 被${zone.name}遮挡：${JSON.stringify(item.rect)} vs ${JSON.stringify(zone.rect)}`,
      );
    }
  }

  if (display.safeAreaBottomInset > 0) {
    const bottomZone = {
      left: 0,
      top: viewport.height - display.safeAreaBottomInset,
      right: viewport.width,
      bottom: viewport.height,
    };
    const bottomRects = await collectVisibleRects(page, [
      '.fl-tabbar__item',
      '.fl-cta-bar .fl-cta',
      '.fl-cta-bar__registered',
      '.fl-mine-handle',
    ], viewport, []);
    for (const item of bottomRects) {
      assert(
        !rectsOverlap(item.rect, bottomZone),
        `${pageName} 的 ${item.label} 被底部安全区遮挡：${JSON.stringify(item.rect)} vs ${JSON.stringify(bottomZone)}`,
      );
    }
  }
}

async function collectVisibleRects(page, selectors, viewport, ignoredTestIds) {
  const ignored = new Set(ignoredTestIds || []);
  const items = [];
  const seen = new Set();

  for (const selector of selectors) {
    const elements = await page.$$(selector);
    for (const el of elements) {
      const testId = await safeAttribute(el, 'data-testid');
      if (testId && ignored.has(testId)) continue;

      const [offset, size, cls] = await Promise.all([
        el.offset().catch(() => null),
        el.size().catch(() => null),
        safeAttribute(el, 'class'),
      ]);
      if (!offset || !size || size.width <= 1 || size.height <= 1) continue;

      const rect = {
        left: offset.left,
        top: offset.top,
        right: offset.left + size.width,
        bottom: offset.top + size.height,
        width: size.width,
        height: size.height,
      };
      if (!isRectInViewport(rect, viewport)) continue;
      if (isFullViewportContainer(rect, viewport)) continue;

      const key = [selector, testId || '', cls || '', rect.left, rect.top, rect.right, rect.bottom].join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({
        label: testId ? `[data-testid="${testId}"]` : `${selector}${cls ? `.${String(cls).split(/\s+/).filter(Boolean).join('.')}` : ''}`,
        rect,
      });
    }
  }

  return items;
}

async function safeAttribute(el, name) {
  try {
    return await el.attribute(name);
  } catch (e) {
    return '';
  }
}

function expandRect(rect, gap) {
  return {
    left: rect.left - gap,
    top: rect.top - gap,
    right: rect.right + gap,
    bottom: rect.bottom + gap,
  };
}

function rectsOverlap(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function isRectInViewport(rect, viewport) {
  return rect.right > 0 && rect.left < viewport.width && rect.bottom > 0 && rect.top < viewport.height;
}

function isFullViewportContainer(rect, viewport) {
  return rect.left <= 1
    && rect.top <= 1
    && rect.right >= viewport.width - 1
    && rect.bottom >= viewport.height - 1;
}

module.exports = {
  installNotchedDisplayProfile,
  restoreDisplayProfile,
  assertPageAvoidsSystemChrome,
};
