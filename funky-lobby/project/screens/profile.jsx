// Screen 5 — Profile / 个人中心

function FL_ProfileScreen() {
  const user = window.FL_USER;
  const events = window.FL_EVENTS || [];
  const incomingCount = events.filter((e) => e.registered && e.status !== 'completed').length;
  const pastCount = events.filter((e) => e.status === 'completed').length;
  const nav = window.useNav ? window.useNav() : null;
  const live = !!(nav && nav.isLive);
  const go = (s) => live ? () => nav.navigate(s) : undefined;
  const signOut = live ? () => {
    nav.setIsAdmin(false);
    nav.setOnboarded(false);
  } : undefined;
  return (
    <div className="screen">
      <FL_TopBar logo={true} caption="Funky Lobby" title="个人中心" />
      <div className="screen-scroll">
        <div className="fl-hero">
          <div className="fl-hero__eyebrow">
            <span className="dot" />
            <span>Profile · 个人中心</span>
          </div>
          <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 14 }}>
            <div className="fl-avatar">{user.initial}</div>
            <div>
              <h1 style={{
                fontFamily: 'var(--fl-font-body)',
                fontWeight: 700, fontSize: 22,
                color: 'var(--fl-screen-fg)',
                margin: '0 0 4px',
                letterSpacing: '-0.005em',
              }}>{user.nickName}</h1>
              <div style={{
                fontFamily: 'var(--fl-font-body)',
                fontSize: 10, letterSpacing: '0.22em',
                textTransform: 'uppercase',
                color: 'var(--fl-screen-mute)',
              }}>会员 No. 0247</div>
              <div style={{
                fontFamily: 'var(--fl-font-zh-body)',
                fontSize: 12,
                color: 'var(--fl-screen-soft)',
                marginTop: 4,
              }}>已登录 · 可直接报名</div>
            </div>
          </div>
        </div>

        {/* Stats */}
        <div className="fl-profile-metric-groups">
          <div className="fl-profile-metric-group fl-profile-metric-group--events">
            <div className="fl-profile-metric-group__title">EVENTS · 活动</div>
            <div className="fl-profile-metric-group__body fl-profile-metric-group__body--events">
              <div className="fl-metric">
                <span className="fl-metric__num">{incomingCount}</span>
                <span className="fl-metric__label">Incoming</span>
                <span className="fl-metric__sub">即将到来</span>
              </div>
              <div className="fl-metric">
                <span className="fl-metric__num">{pastCount}</span>
                <span className="fl-metric__label">Past</span>
                <span className="fl-metric__sub">过往活动</span>
              </div>
            </div>
          </div>
          <div className="fl-profile-metric-group fl-profile-metric-group--heart">
            <div className="fl-profile-metric-group__title">心动的 Lobby</div>
            <div className="fl-profile-metric-group__body">
              <div className="fl-metric fl-metric--heart">
                <span className="fl-metric__num">{window.FL_HEART_STATS.matchCount}</span>
                <span className="fl-metric__label">Mutual ♥</span>
                <span className="fl-metric__sub">互相心动</span>
              </div>
            </div>
          </div>
        </div>

        <FL_Section caption="Account · 账户" />
        <div style={{ paddingBottom: 12 }}>
          <div className="fl-list-row fl-list-row--accent" onClick={go('my-heart-profile')} style={live ? { cursor: 'pointer' } : undefined}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <Icon.HeartFilled width="18" height="18" />
              <div>
                <div>心动的 Lobby</div>
                <div style={{
                  fontFamily: 'var(--fl-font-body)',
                  fontSize: 10, letterSpacing: '0.18em', textTransform: 'uppercase',
                  color: 'var(--fl-screen-mute)',
                  marginTop: 2,
                }}>Heart Lobby · 我的资料 + 心动结果</div>
              </div>
            </div>
            <span className="fl-list-row__badge">{window.FL_HEART_STATS.matchCount} 互相</span>
          </div>

          <div className="fl-list-row" onClick={go('my-events')} style={live ? { cursor: 'pointer' } : undefined}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <Icon.Calendar width="18" height="18" />
              <div>
                <div>即将到来</div>
                <div style={{
                  fontFamily: 'var(--fl-font-body)',
                  fontSize: 10, letterSpacing: '0.18em', textTransform: 'uppercase',
                  color: 'var(--fl-screen-mute)',
                  marginTop: 2,
                }}>Incoming</div>
              </div>
            </div>
            <span className="fl-list-row__chev"><Icon.Chev width="14" height="14" /></span>
          </div>

          <div className="fl-list-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <Icon.Info width="18" height="18" />
              <div>
                <div>关于 Funky Lobby</div>
                <div style={{
                  fontFamily: 'var(--fl-font-body)',
                  fontSize: 10, letterSpacing: '0.18em', textTransform: 'uppercase',
                  color: 'var(--fl-screen-mute)',
                  marginTop: 2,
                }}>About</div>
              </div>
            </div>
            <span className="fl-list-row__chev"><Icon.Chev width="14" height="14" /></span>
          </div>

          <div className="fl-list-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <Icon.Pin width="18" height="18" />
              <div>
                <div>怎么去</div>
                <div style={{
                  fontFamily: 'var(--fl-font-body)',
                  fontSize: 10, letterSpacing: '0.18em', textTransform: 'uppercase',
                  color: 'var(--fl-screen-mute)',
                  marginTop: 2,
                }}>Location</div>
              </div>
            </div>
            <span className="fl-list-row__chev"><Icon.Chev width="14" height="14" /></span>
          </div>
        </div>

        <div style={{
          padding: '8px var(--fl-pad-x) 24px',
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8,
        }}>
          <FL_Flower size={32} color="var(--fl-screen-faint)" />
          <span style={{
            fontFamily: 'var(--fl-font-body)',
            fontSize: 10, letterSpacing: '0.22em',
            textTransform: 'uppercase',
            color: 'var(--fl-screen-mute)',
          }}>Check in to the Funky Side</span>
          {live && (
            <button
              type="button"
              onClick={signOut}
              style={{
                marginTop: 8,
                background: 'transparent',
                border: '1px solid var(--fl-screen-rule)',
                color: 'var(--fl-screen-soft)',
                fontFamily: 'var(--fl-font-body)',
                fontSize: 10,
                letterSpacing: '0.22em',
                textTransform: 'uppercase',
                padding: '8px 14px',
                borderRadius: 999,
                cursor: 'pointer',
              }}>
              Sign Out · 退出登录
            </button>
          )}
        </div>
      </div>
      <FL_TabBar active="profile" />
    </div>
  );
}

Object.assign(window, { FL_ProfileScreen });
