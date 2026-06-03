// Screen 4 — Incoming Events / 报名和收藏的活动
// List of registered events.

function FL_MyEventsScreen({ coverDate }) {
  const events = window.FL_EVENTS.filter((e) => e.registered);
  const nav = window.useNav ? window.useNav() : null;
  const live = !!(nav && nav.isLive);
  const onGoDiscover = live ? () => nav.reset('discover') : undefined;
  return (
    <div className="screen">
      <FL_TopBar back={true} logo={true} caption="Incoming Events" title="报名和收藏的活动" />
      <div className="screen-scroll">
        <div className="fl-hero">
          <div className="fl-hero__eyebrow">
            <span className="dot" />
            <span>Incoming Events · 已报名</span>
          </div>
          <h1 className="fl-hero__display fl-display-font" style={{ fontSize: 40 }}>
            INCOMING EVENTS
          </h1>
          <p className="fl-hero__zh">{events.length} 个活动等你</p>
        </div>

        {events.length === 0 ? (
          <div className="fl-empty">
            <h3 className="fl-empty__title">还没报名</h3>
            <p className="fl-empty__text">去发现页挑一个感兴趣的活动。</p>
            <button type="button" className="fl-cta" style={{ width: 'auto', display: 'inline-flex', padding: '0 24px', height: 44 }} onClick={onGoDiscover}>
              去发现 <Icon.ArrowRight width="13" height="13" />
            </button>
          </div>
        ) : (
          events.map((ev) => (
            <FL_EventCard key={ev.id} event={ev} showCheckedIn coverDate={coverDate} />
          ))
        )}

        <div style={{ padding: '12px var(--fl-pad-x) 20px', textAlign: 'center' }}>
          <span style={{
            fontFamily: 'var(--fl-font-body)',
            fontSize: 10, letterSpacing: '0.22em',
            textTransform: 'uppercase',
            color: 'var(--fl-screen-mute)',
          }}>✻ Stay free & stay funky ✻</span>
        </div>
      </div>
      <FL_TabBar active="profile" />
    </div>
  );
}

Object.assign(window, { FL_MyEventsScreen });
