# Funky Lobby · 活动报名小程序

WeChat mini program implementing the **"Funky Lobby Event App"** design
(claude.ai/design handoff bundle in `funky-lobby/`). Default theme: Black + Yellow,
Enzia display type, fullbleed overlay event cards, with the 心动的 Lobby (Heart Lobby)
matching flow and a back-of-house admin mode.

## Run it

1. Open the **WeChat DevTools** (微信开发者工具) and import this folder as a mini program.
2. The project is set to AppID `wxa4421a8af0d815d2` (required for cloud features).
3. The Enzia Light font is bundled at `fonts/enzia-light.otf` and loaded at runtime via
   `wx.loadFontFace`; no Google Fonts domain setup is required.

## Tests

- `npm run test:unit` — pure-logic unit tests.
- `npm run test:e2e` — drives the WeChat DevTools simulator via `miniprogram-automator`. See [docs/E2E_TESTS.md](docs/E2E_TESTS.md) for setup (test env, automation port, suites).

The e2e `visual`/`design` suites screenshot the simulator, so the DevTools window must stay
un-occluded. A small cross-platform Python helper (`tools/e2e-devtools-window.py`, via
`pywinctl`) parks that window on a spare monitor during the run and restores it afterward.
One-time, optional setup:

```sh
python3 -m venv tools/.venv
tools/.venv/bin/pip install -r tools/requirements-e2e.txt   # Windows: tools\.venv\Scripts\pip install ...
```

It's a no-op when skipped (`E2E_DEVTOOLS_MONITOR=0` disables it). On macOS the terminal running
the tests needs Accessibility permission to move the window. Details in [docs/E2E_TESTS.md](docs/E2E_TESTS.md).

## Structure

- `app.js / app.json / app.wxss` — globals, font loading, design tokens, shared component styles
- `styles/screens.wxss` — heart-lobby + admin screen styles (imported by `app.wxss`)
- `utils/data.js` — static form enums used by profile editors
- `utils/store.js` — lightweight session flags only; user-visible data is cloud-backed
- `components/`
  - `icon` — renders the design's SVG icon set + flower/heart-stamp as colored data-URI images
  - `topbar` — in-screen sticky bar (status-bar spacer, centered logo, back pill, action slot)
  - `tabbar` — bottom tab shortcut rendered inside `pages/home/home`
  - `event-card` — fullbleed overlay event card (favorite toggle, registered stamp, CTA)
- `components/page-overlays/` — overlay wrappers that reuse existing page markup and logic for Back-capable pages; generated from the `OVERLAY_ROUTES` manifest by `npm run gen:overlays` (do not edit by hand — `tests/unit/overlayArtifacts.test.js` checks for drift)
- `utils/overlay-router.js` — opens Back-capable pages inside the `home` overlay stack when possible, with old page routes kept as fallback; its `OVERLAY_ROUTES` is the single registration point (the manifest) for overlay-capable routes
- `pages/` — 16 screens:
  - Entry: `welcome`, `home`
  - Events: `discover`, `detail`, `register`, `success`, `my-events`
  - Heart Lobby: `heart`, `candidate`, `my-heart`
  - `profile`
  - Admin: `admin`, `admin-events`, `admin-edit`, `admin-heart`, `admin-heart-profile`

## Flows

- **Welcome** → Check In → **Sign In** → Discover (user). "Staff Entrance" → admin mode.
- Discover sorts events Registered → Favorited → others, each by date. Tap a card → Detail → Sign Up → Success. From the `home` host, these Back-capable screens open as right-slide overlays instead of pushed pages.
- **Heart**: swipe deck only shows candidates whose gender preferences match both sides; like writes a user-to-user attitude, skip only advances the current session, block hides a profile permanently, tap card → candidate profile; mutual likes keep the card in place with a gold match celebration and actions to view details or continue. "我的心动" has Profile + 互相心动 tabs.
- **Admin**: workbench metrics drill into filtered event lists; events open the editor. Heart admin manages per-profile visibility (toggle inside the detail page; the deck/list reflect it).
- Sign Out (Profile) clears the session and returns to Welcome.

The original design bundle is kept in `funky-lobby/` for reference and is excluded from the
mini-program package via `project.config.json`.
