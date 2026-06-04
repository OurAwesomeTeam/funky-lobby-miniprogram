// In-app bottom-tab navigation.
//
// The 5 tab views live on a single host page (pages/home/home) and are toggled
// in place — that is what removes the switch-back flash. The bottom bar
// (components/tabbar) calls goTab() on every tab tap, whether the tap happens on
// the host itself or on a pushed sub-page (detail/register/...). Either way we
// land on the host's target view with NO page-swap flash:
//   • host already on top   → just switch the view in place (delta 0)
//   • host below sub-pages   → set the view on the live host first, then
//     navigateBack to it (returning to the already-composited host never flashes)
//   • no host in the stack   → cold deep-link straight into a sub-page: reLaunch
//     the host (one acceptable rebuild)
//
// We resolve the host from getCurrentPages() (the authoritative live stack)
// rather than a stored reference, so we can never switch a stale/hidden host
// instance while the user is looking at a different one.

function goTab(id) {
  if (!id) return;
  const stack = getCurrentPages();
  let hostIdx = -1;
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    if (stack[i] && stack[i].route === 'pages/home/home') { hostIdx = i; break; }
  }

  if (hostIdx !== -1) {
    const host = stack[hostIdx];
    if (host && host.closeAllOverlays) host.closeAllOverlays({ immediate: true });
    if (host && host.switchView) host.switchView(id);
    const delta = stack.length - 1 - hostIdx;
    if (delta > 0) {
      wx.navigateBack({ delta, fail: () => wx.reLaunch({ url: '/pages/home/home?view=' + id }) });
    }
    return;
  }
  wx.reLaunch({ url: '/pages/home/home?view=' + id });
}

module.exports = { goTab };
