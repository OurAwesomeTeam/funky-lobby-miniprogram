// Screen 3 — Register / 报名

function FL_RegisterScreen({ event }) {
  const ev = event || window.FL_EVENTS[3]; // DJ Night by default
  const user = window.FL_USER;
  const nav = window.useNav ? window.useNav() : null;
  const live = !!(nav && nav.isLive);
  const eventIndex = window.FL_EVENTS.indexOf(ev);
  const onConfirm = live ? () => nav.replace('register-success', { eventIndex }) : undefined;
  return (
    <div className="screen">
      <FL_TopBar back={true} logo={true} caption="Sign Up" title="活动报名" />
      <div className="screen-scroll">
        <div style={{ padding: '22px var(--fl-pad-x) 12px' }}>
          <div className="fl-hero__eyebrow">
            <span className="dot" />
            <span>Step 2 of 2 · 最后一步</span>
          </div>
          <h1 className="fl-hero__display fl-display-font" style={{ fontSize: 40 }}>
            SIGN UP
          </h1>
          <p className="fl-hero__zh">完成报名，锁定你的Funky Time</p>
        </div>

        {/* Event mini card */}
        <div className="fl-checkin-card">
          <div className="fl-checkin-card__row">
            <div className="fl-checkin-card__cover">
              <img src={ev.cover} alt="" />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{
                fontFamily: 'var(--fl-font-body)',
                fontWeight: 700,
                fontSize: 13, color: 'var(--fl-screen-fg)',
                letterSpacing: '0.18em',
                textTransform: 'uppercase',
                marginBottom: 4
              }} data-comment-anchor="bd0dd19d4f-div-28-15">{ev.shortDate} · {ev.weekday}</div>
              <div style={{
                fontFamily: 'var(--fl-font-body)',
                fontWeight: 600, fontSize: 14,
                color: 'var(--fl-screen-fg)',
                marginBottom: 4
              }}>{ev.title}</div>
              <div style={{
                fontFamily: 'var(--fl-font-body)',
                fontSize: 10, letterSpacing: '0.12em',
                textTransform: 'uppercase',
                color: 'var(--fl-screen-mute)'
              }}>{ev.startTime} · 淮海中路 1680</div>
            </div>
          </div>

          {/* perforation */}
          <div style={{
            position: 'relative',
            height: 1, margin: '14px -16px',
            borderTop: '1px dashed var(--fl-screen-rule)'
          }}>
            <span style={{
              position: 'absolute', left: -6, top: -6,
              width: 12, height: 12, borderRadius: '50%',
              background: 'var(--fl-screen-bg)',
              border: '1px solid var(--fl-screen-rule)'
            }} />
            <span style={{
              position: 'absolute', right: -6, top: -6,
              width: 12, height: 12, borderRadius: '50%',
              background: 'var(--fl-screen-bg)',
              border: '1px solid var(--fl-screen-rule)'
            }} />
          </div>

          <div style={{
            display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12,
            fontFamily: 'var(--fl-font-body)',
            fontSize: 10, letterSpacing: '0.16em',
            textTransform: 'uppercase',
            color: 'var(--fl-screen-soft)'
          }}>
            <div>
              <small style={{ color: 'var(--fl-screen-mute)', display: 'block', marginBottom: 4 }}>姓名</small>
              <span style={{
                fontFamily: 'var(--fl-font-zh-body)',
                fontSize: 13, letterSpacing: 0, textTransform: 'none',
                color: 'var(--fl-screen-fg)'
              }}>{user.nickName}</span>
            </div>
            <div>
              <small style={{ color: 'var(--fl-screen-mute)', display: 'block', marginBottom: 4 }}>序号</small>
              <span style={{
                fontFamily: 'var(--fl-font-body)',
                fontWeight: 700,
                fontSize: 15, color: 'var(--fl-screen-fg)'
              }}>#{14}</span>
            </div>
          </div>
        </div>

        {/* WeChat profile */}
        <div className="fl-wechat-card">
          <div className="fl-wechat-card__avatar">{user.initial}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="fl-wechat-card__name">{user.nickName}</div>
            <div className="fl-wechat-card__desc">将使用当前微信信息完成报名 · WeChat profile</div>
          </div>
          <FL_Flower size={14} color="var(--fl-screen-mute)" />
        </div>

        <div className="fl-notice">
          <strong>报名须知 · Notice</strong>
          点击下方按钮即代表您同意使用当前微信信息完成报名。Funky Lobby 会在活动开始前 24 小时再次提醒您。
        </div>

        <div style={{ padding: '8px var(--fl-pad-x) 0', display: 'flex', alignItems: 'center', gap: 10 }}>
          <FL_FlowerGlyph size={10} />
          <span style={{
            fontFamily: 'var(--fl-font-body)',
            fontSize: 10, letterSpacing: '0.18em',
            textTransform: 'uppercase',
            color: 'var(--fl-screen-mute)'
          }}>Stay free & stay funky</span>
        </div>

        <div style={{ height: 14 }} />
      </div>

      <div className="fl-cta-bar">
        <button type="button" className="fl-cta" style={{ height: 62, fontSize: 16, letterSpacing: '0.22em' }} onClick={onConfirm}>
          确认报名 · Confirm <FL_FlowerGlyph size={14} />
        </button>
      </div>
      <FL_TabBar active="discover" />
    </div>);

}

Object.assign(window, { FL_RegisterScreen });