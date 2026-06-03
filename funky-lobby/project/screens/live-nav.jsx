// Live Prototype navigation — wraps screens in a NavContext so the design becomes interactive.
// One "live" phone runs at the top of the canvas; the rest stay static design specimens.

const NavContext = React.createContext(null);

function useNav() {
  return React.useContext(NavContext);
}

// Maps any screen id back to which bottom-tab it belongs to (for active-tab highlighting).
const SCREEN_TAB = {
  // user mode
  discover: 'discover',
  detail: 'discover',
  register: 'discover',
  'my-events': 'discover',
  heart: 'heart',
  candidate: 'heart',
  'my-heart-profile': 'heart',
  'my-heart-results': 'heart',
  profile: 'profile',
  // admin mode
  admin: 'admin',
  'admin-events': 'admin',
  'admin-edit': 'admin',
  'admin-heart': 'admin-heart',
  'admin-heart-profile': 'admin-heart'
};

// Which screen each bottom-tab takes you to when tapped.
const TAB_HOME = {
  discover: 'discover',
  heart: 'heart',
  profile: 'profile',
  admin: 'admin',
  'admin-heart': 'admin-heart'
};

function LivePrototype({ isAdmin, onAdminChange, onboarded, onOnboardedChange }) {
  const initial = onboarded ? isAdmin ? 'admin' : 'discover' : 'welcome';
  const [stack, setStack] = React.useState([{ screen: initial }]);

  // If the parent flips the admin/onboarded flag from outside (tweaks panel),
  // jump to the right home screen.
  React.useEffect(() => {
    if (!onboarded) {
      setStack([{ screen: 'welcome' }]);
    } else {
      setStack([{ screen: isAdmin ? 'admin' : 'discover' }]);
    }
    // eslint-disable-next-line
  }, [isAdmin, onboarded]);

  const current = stack[stack.length - 1];

  const nav = React.useMemo(() => ({
    current,
    stack,
    isAdmin,
    isLive: true,
    setIsAdmin: onAdminChange,
    setOnboarded: onOnboardedChange,
    navigate: (screen, params = {}) => setStack((s) => [...s, { screen, ...params }]),
    replace: (screen, params = {}) => setStack((s) => [...s.slice(0, -1), { screen, ...params }]),
    goBack: () => setStack((s) => s.length > 1 ? s.slice(0, -1) : s),
    reset: (screen, params = {}) => setStack([{ screen, ...params }]),
    tabFor: (s) => SCREEN_TAB[s] || s,
    tabHome: (t) => TAB_HOME[t] || t
  }), [stack, isAdmin, onAdminChange, onOnboardedChange, current]);

  return (
    <NavContext.Provider value={nav}>
      <LiveScreen />
    </NavContext.Provider>);

}

function LiveScreen() {
  const nav = useNav();
  const params = nav.current;
  const eventIndex = params.eventIndex ?? 0;
  const candidateIndex = params.candidateIndex ?? 0;
  const ev = window.FL_EVENTS[eventIndex] || window.FL_EVENTS[0];
  const candidate = window.FL_HEART_CANDIDATES[candidateIndex] || window.FL_HEART_CANDIDATES[0];

  switch (params.screen) {
    case 'welcome':return <WelcomeScreen />;
    case 'signup':return <SignupScreen />;
    case 'discover':return <FL_DiscoverScreen coverDate="bar" />;
    case 'detail':return <FL_DetailScreen event={ev} />;
    case 'register':return <FL_RegisterScreen event={ev} />;
    case 'register-success':return <RegisterSuccessScreen event={ev} />;
    case 'my-events':return <FL_MyEventsScreen coverDate="bar" />;
    case 'heart':return <FL_HeartLobbyScreen candidateIndex={candidateIndex} />;
    case 'candidate':return <FL_HeartCandidateScreen candidate={candidate} matched={params.matched ?? false} stampStyle={params.stampStyle || 'yellow'} />;
    case 'my-heart-profile':return <FL_HeartProfileScreen tab="profile" />;
    case 'my-heart-results':return <FL_HeartProfileScreen tab="results" />;
    case 'profile':return <FL_ProfileScreen />;
    case 'admin':return <FL_AdminScreen />;
    case 'admin-events':return <FL_AdminEventListScreen filter={params.filter || 'published'} />;
    case 'admin-edit':return <FL_AdminEditScreen event={ev} />;
    case 'admin-heart':return <FL_AdminHeartScreen />;
    case 'admin-heart-profile':return <FL_AdminHeartProfileScreen profileId={params.profileId} />;
    default:return <WelcomeScreen />;
  }
}

// ─────────────────────────────────────────────
// Welcome / onboarding — first screen the prototype shows
// ─────────────────────────────────────────────
function WelcomeScreen() {
  const nav = useNav();
  const live = !!(nav && nav.isLive);
  const goSignup = live ? () => nav.navigate('signup') : undefined;
  const goStaff = live ? () => {nav.setIsAdmin(true);nav.setOnboarded(true);} : undefined;
  return (
    <div className="screen fl-welcome">
      <div className="fl-welcome__art">
        <FL_Flower size={132} color="var(--fl-yellow)" />
        <div className="fl-welcome__art-pulse" aria-hidden="true" />
      </div>
      <div className="fl-welcome__copy">
        <p className="fl-welcome__eyebrow">
          <span className="dot" />
          饭趣酒堂 · Multi-sensory Social Space
        </p>
        <h1 className="fl-display-font fl-welcome__title">FUNKY LOBBY</h1>
        <p className="fl-welcome__tag">Check in to the funky side.</p>
        <p className="fl-welcome__sub">上海 · 淮海中路 1680</p>
      </div>
      <div className="fl-welcome__cta">
        <button
          type="button"
          className="fl-cta fl-welcome__primary"
          onClick={goSignup}>
          Check In · 入场报到
          <Icon.ArrowRight width="13" height="13" />
        </button>
        <button
          type="button"
          className="fl-welcome__alt"
          onClick={goStaff}>
          Staff Entrance · 工作台入口
        </button>
      </div>
    </div>);

}

// Quick mock "sign in with wechat" before dropping into discover.
function SignupScreen() {
  const nav = useNav();
  const live = !!(nav && nav.isLive);
  const enter = live ? () => {nav.setOnboarded(true);nav.reset('discover');} : undefined;
  const user = window.FL_USER;
  return (
    <div className="screen">
      <FL_TopBar back={true} logo={true} caption="Funky Lobby" title="check in" />
      <div className="screen-scroll" style={{ display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '22px var(--fl-pad-x) 12px' }}>
          <div className="fl-hero__eyebrow">
            <span className="dot" />
            <span>Sign in · 用微信登录</span>
          </div>
          <h1 className="fl-hero__display fl-display-font" style={{ fontSize: 44 }}>HELLO </h1>
          <p className="fl-hero__zh">两步完成登录，开始探索 Funky Lobby</p>
        </div>

        <div className="fl-wechat-card" style={{ margin: '8px var(--fl-pad-x) 14px' }}>
          <div className="fl-wechat-card__avatar">{user.initial}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="fl-wechat-card__name">{user.nickName}</div>
            <div className="fl-wechat-card__desc">将以此微信资料作为本次入场身份</div>
          </div>
          <FL_Flower size={14} color="var(--fl-screen-mute)" />
        </div>

        <div className="fl-notice" style={{ margin: '0 var(--fl-pad-x) 14px' }}>
          <strong>入场须知 · Notice</strong>
          点击下方按钮即代表您允许 Funky Lobby 使用当前微信资料完成登录。日后可在「个人中心」退出。
        </div>

        <div style={{ padding: '4px var(--fl-pad-x) 0', display: 'flex', alignItems: 'center', gap: 10 }}>
          <FL_FlowerGlyph size={10} />
          <span style={{
            fontFamily: 'var(--fl-font-body)',
            fontSize: 10, letterSpacing: '0.22em',
            textTransform: 'uppercase',
            color: 'var(--fl-screen-mute)'
          }}>One tap. No password. Stay funky.</span>
        </div>
      </div>
      <div className="fl-cta-bar">
        <button
          type="button"
          className="fl-cta"
          style={{ height: 62, fontSize: 16, letterSpacing: '0.22em' }}
          onClick={enter}>
          微信一键登录 <FL_FlowerGlyph size={14} />
        </button>
      </div>
    </div>);

}

// Post-register confirmation, drops back to my-events after a tap.
function RegisterSuccessScreen({ event }) {
  const nav = useNav();
  const live = !!(nav && nav.isLive);
  const ev = event || window.FL_EVENTS[0];
  const goMy = live ? () => {window.FL_MARK_REGISTERED?.(ev.id);nav.reset('my-events');} : undefined;
  const goDiscover = live ? () => {window.FL_MARK_REGISTERED?.(ev.id);nav.reset('discover');} : undefined;
  return (
    <div className="screen fl-confirm">
      <div className="fl-confirm__art">
        <FL_Flower size={104} color="var(--fl-yellow)" />
        <div className="fl-confirm__stamp">报名成功<br />SIGNED UP</div>
      </div>
      <div className="fl-confirm__copy">
        <p className="fl-welcome__eyebrow">
          <span className="dot" />
          Room 1680 · Confirmed
        </p>
        <h1 className="fl-display-font fl-confirm__title">FUNKY TIME<br />AWAITS</h1>
        <p className="fl-confirm__sub">
          {ev.shortDate} · {ev.weekday} · {ev.startTime}<br />
          淮海中路 1680 · Funky Lobby
        </p>
      </div>
      <div className="fl-confirm__cta">
        <button
          type="button"
          className="fl-cta fl-cta--stacked"
          onClick={goMy}>
          <span className="fl-cta__copy">
            <span>报名和收藏的活动</span>
            <span>Incoming Events</span>
          </span>
          <Icon.ArrowRight width="13" height="13" />
        </button>
        <button
          type="button"
          className="fl-welcome__alt"
          onClick={goDiscover}>
          回到发现 · Back to Discover
        </button>
      </div>
    </div>);

}

Object.assign(window, {
  NavContext, useNav, LivePrototype, LiveScreen,
  WelcomeScreen, SignupScreen, RegisterSuccessScreen,
  SCREEN_TAB, TAB_HOME
});
