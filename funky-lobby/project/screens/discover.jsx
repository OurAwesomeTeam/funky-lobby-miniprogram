// Screen 1 — Discover / 发现
// The home of the app: hero, filters, list of event cards.

// Context for which card variant to render. App provides the current tweak value;
// FL_EventCard reads it via useContext so updates re-render synchronously
// (a data-attr on documentElement wouldn't — the value would always be one step behind).
const CardStyleContext = React.createContext('overlay');
window.CardStyleContext = CardStyleContext;

function FL_DiscoverScreen({ coverDate }) {
  const { favs } = useFavorites();
  // Bucket each event into one of 3 priority groups, then sort by date asc within each.
  //   0 = registered, 1 = favorited (but not registered), 2 = everything else
  const bucket = (e) => e.registered ? 0 : (favs.has(e.id) ? 1 : 2);
  const events = window.FL_EVENTS
    .filter((e) => !e.draft)
    .slice()
    .sort((a, b) => {
      const ab = bucket(a), bb = bucket(b);
      if (ab !== bb) return ab - bb;
      return (a.date || '').localeCompare(b.date || '');
    });
  const [filter, setFilter] = React.useState('全部');
  const filters = window.FL_FILTERS;

  const visible = filter === '全部' ?
  events :
  events.filter((e) => (e.tags || []).includes(filter) || e.category === filter);

  return (
    <div className="screen">
      <FL_TopBar
        logo={true}
        action={
        <button type="button" className="fl-topbar__icon-btn">
            <Icon.Search width="15" height="15" />
          </button>
        } />
      
      <div className="screen-scroll">
        <div className="fl-hero">
          <div className="fl-hero__eyebrow">
            <span className="dot" />
            <span>Events · 活动</span>
          </div>
          <h1 className="fl-hero__display fl-display-font">EVENTS</h1>
          <p className="fl-hero__sub">精彩活动，在Funky Lobby等你

          </p>
        </div>

        <div className="fl-pills">
          {filters.map((f) =>
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`fl-pill-btn ${filter === f ? 'fl-pill-btn--active' : ''}`}>
            
              {f}
            </button>
          )}
        </div>

        {visible.map((ev) =>
        <FL_EventCard key={ev.id} event={ev} coverDate={coverDate} />
        )}

        <div style={{ padding: '16px 22px 28px', textAlign: 'center' }}>
          <span style={{
            fontFamily: 'var(--fl-font-body)',
            fontSize: 10,
            letterSpacing: '0.22em',
            textTransform: 'uppercase',
            color: 'var(--fl-screen-mute)'
          }}>
            ✻ 没有更多活动了 ✻
          </span>
        </div>
      </div>
      <FL_TabBar active="discover" />
    </div>);

}

// ────────────────────────────────────────────
// Reused event card — used by discover + my-events
// `coverDate` controls how date/time sit on the cover photo.
//   'pill'  → solid yellow date block + solid black time block (default)
//   'bar'   → dark bar across top of cover with date + time + tags
//   'below' → cover clean; date/time moves into card body
//   'stub'  → yellow ticket-stub strip on the left of the cover
// ────────────────────────────────────────────
function FL_EventCard({ event: ev, showCheckedIn = false, coverDate = 'pill' }) {
  // Dispatch to a fresh card variant if the user picked one in Tweaks.
  const style = React.useContext(CardStyleContext);
  if (style === 'stack')   return <FL_EventCard_Stack   event={ev} showCheckedIn={showCheckedIn} />;
  if (style === 'roomkey') return <FL_EventCard_RoomKey event={ev} showCheckedIn={showCheckedIn} />;
  if (style === 'marquee') return <FL_EventCard_Marquee event={ev} showCheckedIn={showCheckedIn} />;
  // overlay (default) — existing implementation
  const nav = window.useNav ? window.useNav() : null;
  const live = !!(nav && nav.isLive);
  const eventIndex = window.FL_EVENTS.indexOf(ev);
  const openDetail = live ? () => nav.navigate('detail', { eventIndex }) : undefined;
  const onRegister = live ? (e) => {
    e.stopPropagation();
    nav.navigate('register', { eventIndex });
  } : undefined;
  const dateLabel = ev.shortDate.replace('月', '.').replace('日', '');
  const timeLabel = `${ev.startTime}–${ev.endTime}`;

  return (
    <article
      className="fl-event-card"
      onClick={openDetail}
      style={live ? { cursor: 'pointer' } : undefined}>
      <div className="fl-event-cover">
        <img src={ev.cover} alt="" />

        {coverDate === 'pill' &&
        <React.Fragment>
            <div className="fl-cover-pill fl-cover-pill--yellow">
              <small>{ev.weekday}</small>
              {dateLabel}
            </div>
            <div className="fl-cover-pill fl-cover-pill--dark fl-cover-pill--top-right">
              <small>时间</small>
              {ev.startTime}
            </div>
          </React.Fragment>
        }

        {coverDate === 'bar' &&
        <div className="fl-cover-bar">
            <span className="fl-cover-bar__date">{dateLabel} · {ev.weekday}</span>
            <span className="fl-cover-bar__time">{timeLabel}</span>
          </div>
        }

        {coverDate === 'stub' &&
        <div className="fl-cover-stub">
            <span className="fl-cover-stub__date">{dateLabel}</span>
            <span className="fl-cover-stub__weekday">{ev.weekday}</span>
            <span className="fl-cover-stub__time">{ev.startTime}</span>
          </div>
        }

        {/* tags only show in pill/below modes — 'bar' replaces the bottom area visually */}
        {coverDate !== 'bar' &&
        <div className="fl-event-cover__tags">
            {(ev.tags || []).slice(0, 2).map((t) =>
          <span key={t}>{t}</span>
          )}
          </div>
        }

        {(showCheckedIn || ev.registered) &&
        <div className="fl-stamp">
            已报名<br />✻
          </div>
        }

        {!ev.registered && <FL_FavoriteBtn eventId={ev.id} onCover />}
      </div>
      <div className="fl-event-body">
        {coverDate === 'below' &&
        <div className="fl-event-belowdate">
            <span className="fl-event-belowdate__date">{dateLabel}</span>
            <span className="fl-event-belowdate__weekday">{ev.weekday}</span>
            <span className="fl-event-belowdate__time">{timeLabel}</span>
          </div>
        }
        <h3 className="fl-event-title">{ev.title}</h3>
        <p className="fl-event-zh">{ev.subtitle}</p>
        <div className="fl-event-meta">
          <span className="fl-event-meta__item">
            <Icon.Users /> {ev.going}/{ev.capacity || '∞'}
          </span>
          <span className="fl-event-meta__item">
            <Icon.Pin /> 淮海中路 1680
          </span>
        </div>
        <div className="fl-event-row">
          <span className="fl-event-row__price">{ev.price}</span>
          {(showCheckedIn || ev.registered) ?
          <span className="fl-checked-in"><span className="dot" />已报名</span> :

          <button type="button" className="fl-event-row__cta" onClick={onRegister}>
              立即报名 <Icon.ArrowRight width="12" height="12" />
            </button>
          }
        </div>
      </div>
    </article>);

}

Object.assign(window, { FL_DiscoverScreen, FL_EventCard });

// ────────────────────────────────────────────────────────────
// Card style variants — alternatives the user can pick via Tweaks.
// Each variant keeps text off the photo so legibility is solid.
// ────────────────────────────────────────────────────────────
function useCardActions(ev) {
  const nav = window.useNav ? window.useNav() : null;
  const live = !!(nav && nav.isLive);
  const eventIndex = window.FL_EVENTS.indexOf(ev);
  return {
    live,
    openDetail: live ? () => nav.navigate('detail', { eventIndex }) : undefined,
    onRegister: live ? (e) => { e.stopPropagation(); nav.navigate('register', { eventIndex }); } : undefined,
  };
}

// A. Stack — photo on top, dark body below. The clean, calm default.
function FL_EventCard_Stack({ event: ev, showCheckedIn = false }) {
  const { openDetail, onRegister, live } = useCardActions(ev);
  return (
    <article
      className="fl-card-v fl-card-v--stack"
      onClick={openDetail}
      style={live ? { cursor: 'pointer' } : undefined}>
      <div className="fl-card-v__cover">
        <img src={ev.cover} alt="" />
        <div className="fl-card-v--stack__bar">
          <span className="fl-card-v--stack__bar-date">{ev.shortDate} · {ev.weekday}</span>
          <span className="fl-card-v--stack__bar-time">{ev.startTime}–{ev.endTime}</span>
        </div>
        {(showCheckedIn || ev.registered) && <div className="fl-stamp">已报名<br />✻</div>}
        {!ev.registered && <FL_FavoriteBtn eventId={ev.id} onCover />}
      </div>
      <div className="fl-card-v__body">
        <h3 className="fl-card-v__title">{ev.title}</h3>
        <p className="fl-card-v__sub">{ev.subtitle}</p>
        <div className="fl-card-v__foot">
          <span className="fl-card-v__price">{ev.price}</span>
          <span className="fl-card-v__count">
            <Icon.Users width="11" height="11" /> {ev.going}/{ev.capacity || '∞'}
          </span>
          {(showCheckedIn || ev.registered) ?
          <span className="fl-checked-in"><span className="dot" />已报名</span> :
          <button type="button" className="fl-card-v__cta" onClick={onRegister}>
              报名 <Icon.ArrowRight width="11" height="11" />
            </button>
          }
        </div>
      </div>
    </article>);
}

// B. Room Key — Funky Lobby's hotel-key motif. Yellow header band, photo, body.
function FL_EventCard_RoomKey({ event: ev, showCheckedIn = false }) {
  const { openDetail, onRegister, live } = useCardActions(ev);
  return (
    <article
      className="fl-card-v fl-card-v--key"
      onClick={openDetail}
      style={live ? { cursor: 'pointer' } : undefined}>
      <div className="fl-card-v--key__header">
        <span className="fl-card-v--key__label">ROOM</span>
        <span className="fl-card-v--key__num">{ev.room}</span>
        <FL_FlowerGlyph size={14} />
      </div>
      <div className="fl-card-v__cover fl-card-v--key__cover">
        <img src={ev.cover} alt="" />
        {(showCheckedIn || ev.registered) && <div className="fl-stamp">已报名<br />✻</div>}
        {!ev.registered && <FL_FavoriteBtn eventId={ev.id} onCover />}
      </div>
      <div className="fl-card-v__body fl-card-v--key__body">
        <h3 className="fl-card-v__title">{ev.title}</h3>
        <p className="fl-card-v--key__when">
          {ev.shortDate} · {ev.weekday} · {ev.startTime}–{ev.endTime}
        </p>
        <p className="fl-card-v__sub">{ev.subtitle}</p>
        <div className="fl-card-v__foot">
          <span className="fl-card-v__price">{ev.price}</span>
          <span className="fl-card-v__count">
            <Icon.Users width="11" height="11" /> {ev.going}/{ev.capacity || '∞'}
          </span>
          {(showCheckedIn || ev.registered) ?
          <span className="fl-checked-in"><span className="dot" />已报名</span> :
          <button type="button" className="fl-card-v__cta" onClick={onRegister}>
              立即报名 <Icon.ArrowRight width="11" height="11" />
            </button>
          }
        </div>
      </div>
    </article>);
}

// C. Marquee — photo, then a fat yellow display title band, then meta. 80s movie-poster.
function FL_EventCard_Marquee({ event: ev, showCheckedIn = false }) {
  const { openDetail, onRegister, live } = useCardActions(ev);
  const [month, day] = ev.shortDate.split('月');
  return (
    <article
      className="fl-card-v fl-card-v--marquee"
      onClick={openDetail}
      style={live ? { cursor: 'pointer' } : undefined}>
      <div className="fl-card-v__cover fl-card-v--marquee__cover">
        <img src={ev.cover} alt="" />
        <div className="fl-card-v--marquee__date">
          <small>{month}月</small>
          <strong>{day.replace('日', '')}</strong>
        </div>
        {(showCheckedIn || ev.registered) && <div className="fl-stamp">已报名<br />✻</div>}
        {!ev.registered && <FL_FavoriteBtn eventId={ev.id} onCover />}
      </div>
      <div className="fl-card-v--marquee__title-band">
        <h3 className="fl-display-font fl-card-v--marquee__title">{ev.title}</h3>
      </div>
      <div className="fl-card-v__body fl-card-v--marquee__body">
        <p className="fl-card-v__sub">「{ev.subtitle}」</p>
        <div className="fl-card-v__foot">
          <span className="fl-card-v--marquee__when">
            {ev.weekday} · {ev.startTime}–{ev.endTime} · {ev.going}/{ev.capacity || '∞'}
          </span>
          <span className="fl-card-v__price">{ev.price}</span>
          {(showCheckedIn || ev.registered) ?
          <span className="fl-checked-in"><span className="dot" />已报名</span> :
          <button type="button" className="fl-card-v__cta" onClick={onRegister}>
              报名 <Icon.ArrowRight width="11" height="11" />
            </button>
          }
        </div>
      </div>
    </article>);
}

Object.assign(window, { FL_EventCard_Stack, FL_EventCard_RoomKey, FL_EventCard_Marquee });