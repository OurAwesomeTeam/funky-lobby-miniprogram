// Screen 12 — Admin · Heart Lobby management / 心动 Lobby 管理
// Admin-only screen for reviewing heart profiles + recent matches.
// Reached via the admin bottom tab (middle: heart).
//
// Each profile carries a visible/hidden flag. Only admin can toggle it,
// and toggle happens inside the profile detail (screen 12b), never inline.

// ─────────────────────────────────────────────────────────────
// Profiles + visibility store (shared between list + detail)
// ─────────────────────────────────────────────────────────────
const FL_HEART_PROFILES = (() => {
  const c = window.FL_HEART_CANDIDATES;
  return [
    {
      id: 'h-me',
      displayName: 'Daisy 戴茜',
      city: '上海',
      ageRange: '28–32',
      gender: 'female',
      occupation: '品牌策划 · Brand Lead',
      photo: __R('assets/heart_portrait_1.jpg'),
      bio: '常驻 Funky Lobby 的二楼座位。喜欢手冲、唱片店、和会讲故事的人。',
      receivedLikes: 14,
      matches: 2,
      visible: true,
      flag: null,
    },
    {
      id: c[0].id,
      displayName: c[0].displayName,
      city: c[0].city,
      ageRange: c[0].ageRange,
      gender: c[0].gender,
      occupation: c[0].occupation,
      photo: c[0].photo,
      bio: c[0].bio,
      receivedLikes: 9,
      matches: 1,
      visible: true,
      flag: null,
    },
    {
      id: c[1].id,
      displayName: c[1].displayName,
      city: c[1].city,
      ageRange: c[1].ageRange,
      gender: c[1].gender,
      occupation: c[1].occupation,
      photo: c[1].photo,
      bio: c[1].bio,
      receivedLikes: 23,
      matches: 4,
      visible: false,
      flag: '用户本人申请暂时隐藏',
    },
    {
      id: c[2].id,
      displayName: c[2].displayName,
      city: c[2].city,
      ageRange: c[2].ageRange,
      gender: c[2].gender,
      occupation: c[2].occupation,
      photo: c[2].photo,
      bio: c[2].bio,
      receivedLikes: 6,
      matches: 0,
      visible: true,
      flag: null,
    },
    {
      id: 'h-x',
      displayName: 'X 阿建',
      city: '上海',
      ageRange: '30–34',
      gender: 'male',
      occupation: '独立摄影师 · Photographer',
      photo: __R('assets/space_storefront.png'),
      bio: '拍黑白胶片，常驻徐汇。周末偶尔在 Lobby 客串 DJ。',
      receivedLikes: 31,
      matches: 0,
      visible: false,
      flag: '管理员复核中 · 资料疑似不完整',
    },
  ];
})();

// Tiny external store so list + detail share state.
const _FL_HEART_LISTENERS = new Set();
let _FL_HEART_VERSION = 0;
function _flHeartNotify() {
  _FL_HEART_VERSION++;
  _FL_HEART_LISTENERS.forEach((fn) => fn());
}
function flToggleProfileVisibility(id) {
  const p = FL_HEART_PROFILES.find((x) => x.id === id);
  if (!p) return;
  p.visible = !p.visible;
  if (p.visible) p.flag = null;
  _flHeartNotify();
}

// ─────────────────────────────────────────────────────────────
// Screen 12 — Admin Heart Lobby (list)
// ─────────────────────────────────────────────────────────────
function FL_AdminHeartScreen() {
  // subscribe to visibility version
  React.useSyncExternalStore(
    (cb) => { _FL_HEART_LISTENERS.add(cb); return () => _FL_HEART_LISTENERS.delete(cb); },
    () => _FL_HEART_VERSION,
    () => _FL_HEART_VERSION,
  );
  const profiles = FL_HEART_PROFILES;
  const candidates = window.FL_HEART_CANDIDATES;
  const nav = window.useNav ? window.useNav() : null;
  const live = !!(nav && nav.isLive);

  const hiddenCount = profiles.filter((p) => !p.visible).length;
  const visibleCount = profiles.length - hiddenCount;

  // Mutual-match pairs (synthetic) — unchanged
  const matchPairs = [
    {
      id: 'm-001', when: '2 小时前',
      a: { name: 'Daisy 戴茜', gender: 'female', photo: __R('assets/heart_portrait_1.jpg') },
      b: { name: 'Kai 凯', gender: 'male', photo: candidates[1].photo },
    },
    {
      id: 'm-002', when: '今天 11:24',
      a: { name: 'Daisy 戴茜', gender: 'female', photo: __R('assets/heart_portrait_1.jpg') },
      b: { name: 'Luna 露娜', gender: 'female', photo: __R('assets/space_storefront.png') },
    },
    {
      id: 'm-003', when: '昨天',
      a: { name: 'Kai 凯', gender: 'male', photo: candidates[1].photo },
      b: { name: '小柚', gender: 'female', photo: candidates[0].photo },
    },
    {
      id: 'm-004', when: '昨天',
      a: { name: 'Kai 凯', gender: 'male', photo: candidates[1].photo },
      b: { name: 'Vee 微微', gender: 'female', photo: __R('assets/space_dining_wide.png') },
    },
    {
      id: 'm-005', when: '3 天前',
      a: { name: 'Kai 凯', gender: 'male', photo: candidates[1].photo },
      b: { name: 'Mira 米拉', gender: 'non_binary_or_other', photo: __R('assets/space_lounge_yellow.png') },
    },
  ];

  const todayLikes = 47;
  const totalMatches = matchPairs.length + 2;

  const openProfile = (id) => {
    if (live) nav.navigate('admin-heart-profile', { profileId: id });
  };

  return (
    <div className="screen">
      <FL_TopBar caption="Admin" title="心动的 Lobby 管理" />
      <div className="screen-scroll">
        <div className="fl-hero fl-hero--admin">
          <div className="fl-hero__eyebrow">
            <span className="dot" />
            <span>Heart Admin · 心动管理 · 今天状态</span>
          </div>
        </div>

        {/* Stats — 3 metrics */}
        <div className="fl-metric-grid fl-metric-grid--quad fl-metric-grid--3up">
          <div className="fl-metric">
            <span className="fl-metric__num">{profiles.length}</span>
            <span className="fl-metric__label">Profiles</span>
            <span className="fl-metric__sub">用户资料</span>
          </div>
          <div className="fl-metric">
            <span className="fl-metric__num">{todayLikes}</span>
            <span className="fl-metric__label">Likes</span>
            <span className="fl-metric__sub">今日心动</span>
          </div>
          <a href="#matches" className="fl-metric fl-metric--clickable">
            <span className="fl-metric__num">{totalMatches}</span>
            <span className="fl-metric__label">Matches</span>
            <span className="fl-metric__sub">明细 ↓</span>
          </a>
        </div>

        <FL_Section
          caption={`Profiles · 用户资料 · ${profiles.length}`}
          title="资料列表"
          action={
            <button type="button" style={{
              background: 'transparent', border: 0,
              fontFamily: 'var(--fl-font-body)',
              fontSize: 10, letterSpacing: '0.22em',
              textTransform: 'uppercase',
              color: 'var(--fl-screen-soft)',
              cursor: 'pointer',
            }}>Refresh</button>
          }
        />

        {/* Hidden-count reminder bar */}
        <div className={`fl-hidden-banner ${hiddenCount === 0 ? 'fl-hidden-banner--clear' : ''}`}>
          <span className="fl-hidden-banner__icon" aria-hidden="true">
            {hiddenCount === 0 ? <Icon.Eye width="14" height="14" /> : <Icon.EyeOff width="14" height="14" />}
          </span>
          <div className="fl-hidden-banner__text">
            {hiddenCount === 0 ? (
              <>
                <strong>全部资料对外可见</strong>
                <small>All {visibleCount} profiles are visible in the Heart Lobby.</small>
              </>
            ) : (
              <>
                <strong>当前有 {hiddenCount} 份资料处于隐藏状态</strong>
                <small>{hiddenCount} hidden · {visibleCount} visible · 点开任一资料后可切换</small>
              </>
            )}
          </div>
          <span className="fl-hidden-banner__count">{hiddenCount}/{profiles.length}</span>
        </div>

        <div>
          {profiles.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`fl-admin-heart-row ${!p.visible ? 'fl-admin-heart-row--hidden' : ''}`}
              onClick={() => openProfile(p.id)}
            >
              <div
                className="fl-admin-heart-row__avatar"
                style={{ backgroundImage: `url(${p.photo})` }}
              >
                {!p.visible && (
                  <span className="fl-admin-heart-row__avatar-veil" aria-hidden="true">
                    <Icon.EyeOff width="16" height="16" />
                  </span>
                )}
              </div>
              <div className="fl-admin-heart-row__main">
                <h4 className="fl-admin-heart-row__name">
                  {p.displayName}
                  <FL_GenderMark gender={p.gender} />
                </h4>
                <span className="fl-admin-heart-row__meta">
                  {p.city} · 收到 <strong>{p.receivedLikes}</strong> · 互相 <strong>{p.matches}</strong>
                </span>
                {p.flag && (
                  <span className="fl-admin-heart-row__reason">⚑ {p.flag}</span>
                )}
              </div>
              <div className="fl-admin-heart-row__side">
                <span className={`fl-vis-pip ${p.visible ? 'fl-vis-pip--on' : 'fl-vis-pip--off'}`}>
                  {p.visible ? (
                    <><Icon.Eye width="10" height="10" /> Visible</>
                  ) : (
                    <><Icon.EyeOff width="10" height="10" /> Hidden</>
                  )}
                </span>
                <Icon.Chev width="14" height="14" />
              </div>
            </button>
          ))}
        </div>

        {/* Match pairs detail */}
        <FL_Section
          caption={`Matches · 互相心动明细 · ${matchPairs.length}+`}
          title="最近互相"
        />
        <div id="matches" className="fl-admin-match-list">
          {matchPairs.map((m) => (
            <div key={m.id} className="fl-admin-match-pair">
              <div className="fl-admin-match-pair__side">
                <div
                  className="fl-admin-match-pair__avatar"
                  style={{ backgroundImage: `url(${m.a.photo})` }}
                />
                <span className="fl-admin-match-pair__name">
                  {m.a.name}
                  <FL_GenderMark gender={m.a.gender} />
                </span>
              </div>
              <div className="fl-admin-match-pair__heart">
                <Icon.HeartFilled width="14" height="14" />
              </div>
              <div className="fl-admin-match-pair__side fl-admin-match-pair__side--right">
                <span className="fl-admin-match-pair__name">
                  {m.b.name}
                  <FL_GenderMark gender={m.b.gender} />
                </span>
                <div
                  className="fl-admin-match-pair__avatar"
                  style={{ backgroundImage: `url(${m.b.photo})` }}
                />
              </div>
              <div className="fl-admin-match-pair__when">{m.when}</div>
            </div>
          ))}
        </div>

        <div style={{ height: 16 }} />
      </div>
      <FL_TabBar active="admin-heart" admin={true} />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Screen 12b — Admin Heart Profile detail
//   Reached by tapping a row on screen 12.
//   The visibility toggle lives here — admins must open the
//   profile (and read it) before flipping the switch.
// ─────────────────────────────────────────────────────────────
function FL_AdminHeartProfileScreen({ profileId }) {
  React.useSyncExternalStore(
    (cb) => { _FL_HEART_LISTENERS.add(cb); return () => _FL_HEART_LISTENERS.delete(cb); },
    () => _FL_HEART_VERSION,
    () => _FL_HEART_VERSION,
  );
  const p = FL_HEART_PROFILES.find((x) => x.id === profileId) || FL_HEART_PROFILES[0];

  const genderLabel = {
    male: '男', female: '女', non_binary_or_other: '非二元/其他',
  }[p.gender] || '—';

  return (
    <div className="screen">
      <FL_TopBar back={true} caption="Heart Admin" title={p.displayName} />
      <div className="screen-scroll">

        {/* Status strip — mirrors the event-edit page idiom */}
        <div className={`fl-status-strip ${p.visible ? '' : 'fl-status-strip--off'}`}>
          <span className={`fl-status-strip__pip ${p.visible ? '' : 'fl-status-strip__pip--draft'}`} />
          <div className="fl-status-strip__text">
            {p.visible ? '资料可见 · 出现在心动 Lobby' : '资料隐藏 · 不出现在心动 Lobby'}
            <small>{p.visible ? 'Visible · In Heart Lobby deck' : 'Hidden · Skipped by the deck'}</small>
          </div>
          <span className="fl-status-strip__role">Admin only</span>
        </div>

        {/* Hero — large avatar + name */}
        <div className="fl-admin-hp-hero">
          <div
            className={`fl-admin-hp-hero__photo ${p.visible ? '' : 'fl-admin-hp-hero__photo--hidden'}`}
            style={{ backgroundImage: `url(${p.photo})` }}
          >
            {!p.visible && (
              <div className="fl-admin-hp-hero__veil">
                <Icon.EyeOff width="20" height="20" />
                <span>Hidden</span>
              </div>
            )}
          </div>
          <div className="fl-admin-hp-hero__head">
            <h1 className="fl-admin-hp-hero__name">
              {p.displayName}
              <FL_GenderMark gender={p.gender} />
            </h1>
            <p className="fl-admin-hp-hero__meta">
              {p.ageRange} · {p.city} · {p.occupation}
            </p>
          </div>
        </div>

        {/* Stats — small inline */}
        <div className="fl-admin-hp-stats">
          <div className="fl-admin-hp-stat">
            <span className="fl-admin-hp-stat__num">{p.receivedLikes}</span>
            <span className="fl-admin-hp-stat__label">收到心动 · Likes</span>
          </div>
          <div className="fl-admin-hp-stats__sep" />
          <div className="fl-admin-hp-stat">
            <span className="fl-admin-hp-stat__num">{p.matches}</span>
            <span className="fl-admin-hp-stat__label">互相心动 · Matches</span>
          </div>
          <div className="fl-admin-hp-stats__sep" />
          <div className="fl-admin-hp-stat">
            <span className="fl-admin-hp-stat__num">{genderLabel}</span>
            <span className="fl-admin-hp-stat__label">性别 · Gender</span>
          </div>
        </div>

        <FL_Section caption="About · 介绍" />
        <p className="fl-admin-hp-bio">{p.bio}</p>

        {/* Visibility control card — the only place this can be flipped */}
        <FL_Section caption="Visibility · 资料可见性" title="管理员开关" />
        <div className="fl-vis-card">
          <div className="fl-vis-card__head">
            <span className={`fl-vis-card__pip ${p.visible ? 'fl-vis-card__pip--on' : 'fl-vis-card__pip--off'}`} aria-hidden="true">
              {p.visible ? <Icon.Eye width="14" height="14" /> : <Icon.EyeOff width="14" height="14" />}
            </span>
            <div className="fl-vis-card__text">
              <strong>
                {p.visible ? '当前：可见 · Visible' : '当前：隐藏 · Hidden'}
              </strong>
              <small>
                {p.visible
                  ? '资料会出现在 Heart Lobby 的划卡牌组里。'
                  : '划卡牌组会跳过此资料，已配对的双方仍可见历史。'}
              </small>
            </div>
          </div>

          {p.flag && !p.visible && (
            <div className="fl-vis-card__flag">
              <span>⚑ 隐藏原因</span>
              {p.flag}
            </div>
          )}

          <button
            type="button"
            className={`fl-vis-card__toggle ${p.visible ? 'fl-vis-card__toggle--hide' : 'fl-vis-card__toggle--show'}`}
            onClick={() => flToggleProfileVisibility(p.id)}
          >
            {p.visible ? (
              <><Icon.EyeOff width="14" height="14" /> 隐藏此资料 · Hide profile</>
            ) : (
              <><Icon.Eye width="14" height="14" /> 重新公开 · Make visible</>
            )}
          </button>

          <p className="fl-vis-card__note">
            只有管理员可以切换可见性。每次切换都会记录在「操作日志」。
          </p>
        </div>

        <div style={{ height: 24 }} />
      </div>
      <FL_TabBar active="admin-heart" admin={true} />
    </div>
  );
}

Object.assign(window, {
  FL_AdminHeartScreen,
  FL_AdminHeartProfileScreen,
  FL_HEART_PROFILES,
  flToggleProfileVisibility,
});
