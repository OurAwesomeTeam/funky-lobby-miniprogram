# Funky Lobby · 活动报名小程序

WeChat mini program implementing the **"Funky Lobby Event App"** design
(claude.ai/design handoff bundle in `funky-lobby/`). Default theme: Black + Yellow,
Monoton display type, fullbleed overlay event cards, with the 心动的 Lobby (Heart Lobby)
matching flow and a back-of-house admin mode.

## Run it

1. Open the **WeChat DevTools** (微信开发者工具) and import this folder as a mini program.
2. The project is set to AppID `wxa4421a8af0d815d2` (required for cloud features).
3. The Monoton / Manrope display fonts load at runtime via `wx.loadFontFace` from Google
   Fonts. In DevTools enable **本地设置 → 不校验合法域名** (or add `fonts.gstatic.com` to the
   request domain allowlist) so they load; without them the UI falls back to a bold sans.

## Structure

- `app.js / app.json / app.wxss` — globals, font loading, design tokens, shared component styles
- `styles/screens.wxss` — heart-lobby + admin screen styles (imported by `app.wxss`)
- `utils/data.js` — seed events, heart profiles, matches (ported from the design's `data.js`)
- `utils/store.js` — favorites, registration, admin/onboarded flags, heart visibility (persisted to storage)
- `components/`
  - `icon` — renders the design's SVG icon set + flower/heart-stamp as colored data-URI images
  - `topbar` — in-screen sticky bar (status-bar spacer, centered logo, back pill, action slot)
  - `tabbar` — custom bottom tab bar (user: Discover/Heart/Profile · admin: Events/Heart/Profile)
  - `event-card` — fullbleed overlay event card (favorite toggle, registered stamp, CTA)
- `pages/` — 16 screens:
  - Entry: `welcome`, `signin`
  - Events: `discover`, `detail`, `register`, `success`, `my-events`
  - Heart Lobby: `heart`, `candidate`, `my-heart`
  - `profile`
  - Admin: `admin`, `admin-events`, `admin-edit`, `admin-heart`, `admin-heart-profile`

## Flows

- **Welcome** → Check In → **Sign In** → Discover (user). "Staff Entrance" → admin mode.
- Discover sorts events Registered → Favorited → others, each by date. Tap a card → Detail → Sign Up → Success (marks registered; favorites persist).
- **Heart**: swipe deck (like/pass cycles), tap card → candidate profile; match banner → matched profile with yellow mutual stamp. "我的心动" has Profile + 互相心动 tabs.
- **Admin**: workbench metrics drill into filtered event lists; events open the editor. Heart admin manages per-profile visibility (toggle inside the detail page; the deck/list reflect it).
- Sign Out (Profile) clears the session and returns to Welcome.

The original design bundle is kept in `funky-lobby/` for reference and is excluded from the
mini-program package via `project.config.json`.
