function sync(page) {
  if (!page || !page.getTabBar) return;
  const tabbar = page.getTabBar();
  if (tabbar && tabbar.syncToRoute) tabbar.syncToRoute(page.route);
}

module.exports = { sync };
