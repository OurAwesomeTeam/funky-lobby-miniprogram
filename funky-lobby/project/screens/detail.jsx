// Screen 2 — Detail / 活动详情

function FL_DetailScreen({ event }) {
  const ev = event || window.FL_EVENTS[0];
  const nav = window.useNav ? window.useNav() : null;
  const live = !!(nav && nav.isLive);
  const eventIndex = window.FL_EVENTS.indexOf(ev);
  const onRegister = live ? () => nav.navigate('register', { eventIndex }) : undefined;
  return (
    <div className="screen">
      <FL_TopBar
        back={true}
        logo={true}
        action={
        <span style={{
          fontFamily: 'var(--fl-font-body)',
          fontSize: 10,
          letterSpacing: '0.22em',
          textTransform: 'uppercase',
          color: 'var(--fl-screen-mute)'
        }}>{ev.shortDate}</span>
        } />
      
      <div className="screen-scroll">
        {/* Big cover */}
        <div style={{
          position: 'relative',
          height: 280,
          overflow: 'hidden',
          background: '#1a1410'
        }}>
          <img
            src={ev.cover}
            alt=""
            style={{
              width: '100%', height: '100%', objectFit: 'cover'
            }} />

          {/* Date chip pinned to corner */}
          <div style={{
            position: 'absolute', top: 18, right: 22,
            display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end'
          }}>
            <div className="fl-date-tag">
              <small>{ev.weekday}</small>
              {ev.shortDate.replace('月', '.').replace('日', '')}
            </div>
          </div>

          <FL_FavoriteBtn eventId={ev.id} size="lg" onCover />
          {ev.registered && <div className="fl-stamp fl-stamp--lg">已报名<br />✻</div>}
        </div>

        {/* Title block */}
        <div style={{ padding: '20px var(--fl-pad-x) 16px' }}>
          <div className="fl-hero__eyebrow">
            <span className="dot" />
            <span>{ev.shortDate} · {ev.weekday} · {ev.startTime}</span>
          </div>
          <h1 style={{
            fontFamily: 'var(--fl-font-body)',
            fontWeight: 700,
            fontSize: 26, lineHeight: 1.1,
            color: 'var(--fl-screen-fg)',
            margin: '0 0 12px',
            letterSpacing: '-0.01em'
          }}>
            {ev.title}
          </h1>
          <p style={{
            fontFamily: 'var(--fl-font-zh-body)',
            fontSize: 13,
            color: 'var(--fl-screen-soft)',
            lineHeight: 1.55,
            margin: 0
          }}>{ev.subtitle}</p>
        </div>

        <div className="fl-detail-tags">
          {(ev.tags || []).map((t) =>
          <span key={t} className="fl-detail-tags__chip">{t}</span>
          )}
          <span className="fl-detail-tags__chip">{ev.going} / {ev.capacity} going</span>
        </div>

        {/* About */}
        <FL_Section caption="About · 关于" title="关于活动">
          <p style={{
            fontFamily: 'var(--fl-font-zh-body)',
            fontSize: 13,
            lineHeight: 1.65,
            color: 'var(--fl-screen-soft)',
            margin: 0
          }}>{ev.blurb}</p>
        </FL_Section>

        {/* Schedule */}
        <FL_Section caption="Schedule · 日程" title="当天安排">
          <div className="fl-schedule">
            {ev.schedule.map((s) =>
            <div key={s.time} className="fl-schedule__item">
                <div className="fl-schedule__time">{s.time}</div>
                <div className="fl-schedule__body">
                  <span className="fl-schedule__title">{s.title}</span>
                  <span className="fl-schedule__place">{s.place}</span>
                </div>
              </div>
            )}
          </div>
        </FL_Section>

        {/* Location */}
        <FL_Section caption="Location · 地点" title="怎么去" />
        <div className="fl-map">
          <div style={{
            position: 'absolute', left: 14, top: 12,
            fontFamily: 'var(--fl-font-body)',
            fontSize: 9, letterSpacing: '0.22em', textTransform: 'uppercase',
            color: 'var(--fl-screen-mute)'
          }}>HUAIHAI MIDDLE RD</div>
          <div className="fl-map__pin">
            <svg width="22" height="30" viewBox="0 0 22 30">
              <path d="M11 1c5.5 0 10 4 10 9.5 0 7.5-10 18.5-10 18.5S1 18 1 10.5C1 5 5.5 1 11 1z"
              fill="var(--fl-screen-fg)" stroke="var(--fl-screen-fg)" strokeWidth="1" />
              <circle cx="11" cy="10" r="3.5" fill="var(--fl-screen-bg)" />
            </svg>
          </div>
          <div className="fl-map__addr">
            <small>1680 Huaihai Middle Rd</small>
            上海市徐汇区淮海中路 1680 号 · Funky Lobby
          </div>
        </div>

        <div style={{ height: 18 }} />
      </div>

      <div className="fl-cta-bar">
        <div className="fl-cta-bar__price">
          {ev.price}
          <small>{ev.price === 'FREE' ? '免费入场' : ev.price === 'PWYC' ? 'Pay What You Can' : '门票'}</small>
        </div>
        {ev.registered ?
        <span className="fl-cta-bar__registered">
          <Icon.Sparkle width="14" height="14" />
          已报名
          <small>See you there</small>
        </span> :
        <button type="button" className="fl-cta" style={{ width: 'auto', padding: '0 22px', height: 44 }} data-comment-anchor="e46884b980-button-146-9" onClick={onRegister}>
          立即报名 <Icon.ArrowRight width="14" height="14" />
        </button>
        }
      </div>
      <FL_TabBar active="discover" />
    </div>);

}

Object.assign(window, { FL_DetailScreen });