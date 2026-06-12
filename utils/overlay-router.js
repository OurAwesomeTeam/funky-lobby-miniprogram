const OVERLAY_ROUTES = {
  'pages/detail/detail': true,
  'pages/register/register': true,
  'pages/success/success': true,
  'pages/my-events/my-events': true,
  'pages/candidate/candidate': true,
  'pages/heart-likes/heart-likes': true,
  'pages/heart-my-profile/heart-my-profile': true,
  'pages/heart-discover/heart-discover': true,
  'pages/heart-edit/heart-edit': true,
  'pages/heart-wizard/heart-wizard': true,
  'pages/admin-events/admin-events': true,
  'pages/admin-edit/admin-edit': true,
  'pages/admin-registrations/admin-registrations': true,
  'pages/admin-heart-profile/admin-heart-profile': true,
};

function normalizeRoute(route) {
  return String(route || '').replace(/^\//, '').split('?')[0];
}

function parseUrl(url) {
  const raw = String(url || '');
  const parts = raw.replace(/^\//, '').split('?');
  const route = normalizeRoute(parts[0]);
  const query = {};
  const qs = parts.slice(1).join('?');
  if (qs) {
    qs.split('&').forEach((pair) => {
      if (!pair) return;
      const i = pair.indexOf('=');
      const k = i === -1 ? pair : pair.slice(0, i);
      const v = i === -1 ? '' : pair.slice(i + 1);
      if (!k) return;
      query[decodeURIComponent(k)] = decodeURIComponent(v || '');
    });
  }
  return { route, query, url: '/' + route + (qs ? '?' + qs : '') };
}

function isOverlayRoute(route) {
  return !!OVERLAY_ROUTES[normalizeRoute(route)];
}

function currentHome() {
  const stack = getCurrentPages();
  const top = stack[stack.length - 1];
  return top && top.route === 'pages/home/home' ? top : null;
}

function fallbackNavigate(url) {
  wx.navigateTo({ url });
}

function open(url) {
  const parsed = parseUrl(url);
  const home = currentHome();
  if (home && isOverlayRoute(parsed.route) && home.openOverlayUrl) {
    home.openOverlayUrl(url);
    return true;
  }
  fallbackNavigate(url);
  return false;
}

function replace(url) {
  const parsed = parseUrl(url);
  const home = currentHome();
  if (home && isOverlayRoute(parsed.route) && home.replaceOverlayUrl) {
    home.replaceOverlayUrl(url);
    return true;
  }
  wx.redirectTo({ url });
  return false;
}

function replaceAll(url) {
  const parsed = parseUrl(url);
  const home = currentHome();
  if (home && isOverlayRoute(parsed.route) && home.replaceAllOverlayUrl) {
    home.replaceAllOverlayUrl(url);
    return true;
  }
  wx.reLaunch({ url });
  return false;
}

function back(options) {
  const home = currentHome();
  if (home && home.closeTopOverlay && home.closeTopOverlay(options || {})) return true;
  wx.navigateBack({
    delta: (options && options.delta) || 1,
    fail: () => {
      const fallbackUrl = options && options.fallbackUrl;
      if (fallbackUrl) wx.reLaunch({ url: fallbackUrl });
    },
  });
  return false;
}

function closeAll(options) {
  const home = currentHome();
  if (home && home.closeAllOverlays) {
    home.closeAllOverlays(options || {});
    return true;
  }
  const fallbackUrl = options && options.fallbackUrl;
  if (fallbackUrl) wx.reLaunch({ url: fallbackUrl });
  return false;
}

function toHomeView(view, options) {
  const home = currentHome();
  if (home) {
    if (home.switchView) home.switchView(view || 'discover');
    if (home.closeAllOverlays) home.closeAllOverlays(Object.assign({ immediate: true }, options || {}));
    return true;
  }
  wx.reLaunch({ url: '/pages/home/home?view=' + (view || 'discover') });
  return false;
}

module.exports = {
  OVERLAY_ROUTES,
  parseUrl,
  isOverlayRoute,
  open,
  replace,
  replaceAll,
  back,
  closeAll,
  toHomeView,
};
