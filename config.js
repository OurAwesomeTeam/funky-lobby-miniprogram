// Cloud environment configuration.
//
// Set CLOUD_ENV to your WeChat Cloud Development environment ID
// (微信开发者工具 → 云开发 → 设置 → 环境 ID). You also need a real (non-tourist)
// AppID in project.config.json for cloud features to work.
//
// While CLOUD_ENV is empty, the app runs in LOCAL mode: it falls back to the
// seed data in utils/data.js so the prototype still works without a backend.
module.exports = {
  CLOUD_ENV: 'cloud1-d5gbek9nyfa557917',

  // External mini program to open from the welcome "BOOK A TABLE · 订座/菜单"
  // button. Jumping between mini programs uses the target's AppID (not a URL).
  // Fill in the booking/menu mini program's AppID (and optional landing path).
  // ALSO add the same appId to app.json "navigateToMiniProgramAppIdList".
  BOOK_MINIPROGRAM: {
    // 优先方式：长按识别美团小程序码（最稳，绕开 navigate 的 path 问题）。
    // 填入店铺美团小程序码图片（云存储 fileID 或本地 /images 路径）后，
    // 点「Book a Table」会弹出该码，用户长按即可识别打开这家店。
    qrImage: 'cloud://cloud1-d5gbek9nyfa557917.636c-cloud1-d5gbek9nyfa557917-1438454485/book/book_poster.jpg',
    qrCaption: '长按图中小程序码 · 打开订座 / 菜单',
    // 兜底方式：未配置 qrImage 时改用小程序跳转。
    // path 用美团官方外链格式（去掉 .html）。poi_id 必须是“美团门店 POI ID”，
    // 不是大众点评 shopId —— 从商家后台「站外分享链接」或公众号图文路径法取得。
    appId: 'wx2c348cf579062e56',
    path: '/pages/restaurant/restaurant?act_page_code=&poi_id=1938004088',
    envVersion: 'release', // 'release' | 'trial' | 'develop'
  },
};
