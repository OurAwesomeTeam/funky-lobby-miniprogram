// Common — icons, flower mark, topbar, tabbar, shared bits

const FL_Flower = ({ size = 16, color = 'currentColor' }) => (
  <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
    {Array.from({ length: 8 }).map((_, i) => (
      <path
        key={i}
        d="M 50 50 C 49 42, 46.2 27, 45.2 17 C 44.6 12, 47 9.5, 50 9.5 C 53 9.5, 55.4 12, 54.8 17 C 53.8 27, 51 42, 50 50 Z"
        fill={color}
        transform={`rotate(${i * 45} 50 50)`}
      />
    ))}
  </svg>
);

const FL_FlowerGlyph = ({ size = 12, color = 'currentColor' }) => (
  <span aria-hidden="true" style={{
    display: 'inline-block', width: size, height: size,
    color, lineHeight: 1,
  }}>
    <FL_Flower size={size} color={color} />
  </span>
);

const Icon = {
  Compass: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="M15.5 8.5l-2 5-5 2 2-5z" fill="currentColor" />
    </svg>
  ),
  Calendar: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}>
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      <path d="M8 3v4M16 3v4M3.5 10h17" />
    </svg>
  ),
  User: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 20.5c1.2-3.6 4-5.5 7-5.5s5.8 1.9 7 5.5" />
    </svg>
  ),
  Tool: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}>
      <rect x="3.5" y="4.5" width="17" height="13" rx="1.5" />
      <path d="M8 17.5v3M16 17.5v3M3.5 8h17M7.5 12h2M11.5 12h6M7.5 14.5h6" />
    </svg>
  ),
  Pin: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}>
      <path d="M12 21c4-4.5 7-8 7-11a7 7 0 10-14 0c0 3 3 6.5 7 11z" />
      <circle cx="12" cy="10" r="2.5" />
    </svg>
  ),
  Clock: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  ),
  Users: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}>
      <circle cx="9" cy="9" r="3" />
      <path d="M3 19c.8-3 3.2-4.5 6-4.5s5.2 1.5 6 4.5" />
      <circle cx="17" cy="8" r="2.5" />
      <path d="M15 14.5c2 0 4 1.2 5 4" />
    </svg>
  ),
  Info: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v6M12 8v.5" />
    </svg>
  ),
  Chev: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}>
      <path d="M9 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  Plus: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}>
      <path d="M12 5v14M5 12h14" strokeLinecap="round" />
    </svg>
  ),
  Search: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4 4" strokeLinecap="round" />
    </svg>
  ),
  ArrowRight: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" {...p}>
      <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  Back: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}>
      <path d="M11 6l-6 6 6 6M5 12h14" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  Camera: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" {...p}>
      <path d="M3 8a2 2 0 012-2h2l2-2h6l2 2h2a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V8z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  ),
  Heart: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" {...p}>
      <path d="M12 20.5s-7.5-4.6-7.5-10.1A4.4 4.4 0 0112 7.3a4.4 4.4 0 017.5 3.1c0 5.5-7.5 10.1-7.5 10.1z" />
    </svg>
  ),
  HeartFilled: (p) => (
    <svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" {...p}>
      <path d="M12 20.5s-7.5-4.6-7.5-10.1A4.4 4.4 0 0112 7.3a4.4 4.4 0 017.5 3.1c0 5.5-7.5 10.1-7.5 10.1z" />
    </svg>
  ),
  X: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" {...p}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  ),
  Edit: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" {...p}>
      <path d="M4 20h4l10-10-4-4L4 16v4z" />
      <path d="M13.5 6.5l4 4" />
    </svg>
  ),
  Sparkle: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" {...p}>
      <path d="M12 3l1.8 6.2L20 11l-6.2 1.8L12 19l-1.8-6.2L4 11l6.2-1.8L12 3z" />
    </svg>
  ),
  Trash: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" {...p}>
      <path d="M4.5 7h15M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5" />
    </svg>
  ),
  Bookmark: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" {...p}>
      <path d="M6 4h12v17l-6-4-6 4V4z" />
    </svg>
  ),
  BookmarkFilled: (p) => (
    <svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" {...p}>
      <path d="M6 4h12v17l-6-4-6 4V4z" />
    </svg>
  ),
  Eye: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" {...p}>
      <path d="M2.5 12s3.5-7 9.5-7 9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ),
  EyeOff: (p) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" {...p}>
      <path d="M4 4l16 16" />
      <path d="M9.5 6.2A10.6 10.6 0 0112 6c6 0 9.5 7 9.5 7a17 17 0 01-3.2 3.9" />
      <path d="M6.4 7.6A17 17 0 002.5 12s3.5 7 9.5 7c1.7 0 3.2-.4 4.5-1" />
      <path d="M10 10.2a2.7 2.7 0 003.8 3.8" />
    </svg>
  ),
};

// Tiny gender symbols — used after names in card view (low-key, per spec)
const FL_GenderMark = ({ gender }) => {
  if (gender === 'male') return <span className="fl-gender-mark" aria-label="男">♂</span>;
  if (gender === 'female') return <span className="fl-gender-mark" aria-label="女">♀</span>;
  if (gender === 'non_binary_or_other') return <span className="fl-gender-mark" aria-label="非二元/其他">⚥</span>;
  return null;
};

// ────────────────────────────────────────────
// TopBar: in-screen sticky bar — "lobby plaque" left, optional ZH right
// ────────────────────────────────────────────
function FL_TopBar({ caption = 'Funky Lobby', title, zh, back = false, action, logo = false }) {
  const nav = window.useNav ? window.useNav() : null;
  const onBack = nav && nav.isLive && nav.stack.length > 1 ? (() => nav.goBack()) : undefined;
  const backDisabled = !!back && !onBack && nav && nav.isLive;
  // When logo is on, show: [back pill or spacer] [centered logo] [action]
  if (logo) {
    return (
      <div className="fl-topbar">
        {back ? (
          <button
            className="fl-back-pill"
            type="button"
            onClick={onBack}
            disabled={backDisabled}
            style={backDisabled ? { opacity: 0.4 } : undefined}>
            <Icon.Back width="11" height="11" />
            Back
          </button>
        ) : (
          <span className="fl-topbar__spacer" aria-hidden="true" />
        )}
        <img className="fl-topbar__logo" src={__R('assets/funky_lobby_logo_card.jpg')} alt="Funky Lobby" />
        {action || <span className="fl-topbar__spacer" aria-hidden="true" />}
      </div>
    );
  }
  return (
    <div className="fl-topbar">
      {back ? (
        <button
          className="fl-back-pill"
          type="button"
          onClick={onBack}
          disabled={backDisabled}
          style={backDisabled ? { opacity: 0.4 } : undefined}>
          <Icon.Back width="11" height="11" />
          Back
        </button>
      ) : (
        <div className="fl-topbar__plaque">
          <FL_Flower size={16} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span className="fl-topbar__caption">{caption}</span>
            {title && <span className="fl-topbar__title">{title}</span>}
          </div>
        </div>
      )}
      {action || (zh && <span className="fl-topbar__zh">{zh}</span>)}
    </div>
  );
}

// ────────────────────────────────────────────
// Bottom tab bar — 3 items, bilingual labels
// ────────────────────────────────────────────
function FL_TabBar({ active = 'discover', admin = false }) {
  const nav = window.useNav ? window.useNav() : null;
  const live = !!(nav && nav.isLive);
  const isAdmin = live ? !!nav.isAdmin : admin;
  const currentActive = live ? nav.tabFor(nav.current.screen) : active;
  const items = isAdmin ? [
    { id: 'admin', en: 'Events', zh: '活动管理', Icon: Icon.Tool },
    { id: 'admin-heart', en: 'Heart Admin', zh: '心动管理', Icon: Icon.HeartFilled },
    { id: 'profile', en: 'Profile', zh: '个人中心', Icon: Icon.User },
  ] : [
    { id: 'discover', en: 'Discover', zh: '发现', Icon: Icon.Compass },
    { id: 'heart', en: 'Heart', zh: '心动', Icon: Icon.HeartFilled },
    { id: 'profile', en: 'Profile', zh: '个人中心', Icon: Icon.User },
  ];
  return (
    <nav className="fl-tabbar">
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          className={`fl-tabbar__item ${currentActive === it.id ? 'fl-tabbar__item--active' : ''}`}
          aria-label={`${it.en} · ${it.zh}`}
          title={`${it.en} · ${it.zh}`}
          onClick={live ? () => nav.reset(nav.tabHome(it.id)) : undefined}
        >
          <it.Icon />
        </button>
      ))}
    </nav>
  );
}

// ────────────────────────────────────────────
// Section header — yellow rule + caps label + ZH title
// ────────────────────────────────────────────
function FL_Section({ caption, title, children, action }) {
  return (
    <section className="fl-section">
      <div className="fl-section__rule" />
      <div className="fl-section__head">
        <FL_Flower size={12} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1 }}>
          <span className="fl-section__label">{caption}</span>
          {title && <h3 className="fl-section__title">{title}</h3>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

// ──────────────────────────────────────────────
// Favorite button — bookmark toggle persisted to localStorage.
// Used on event cards (discover, my-events) and event detail.
// Heart is reserved for 心动 / mutual matching, so favorites
// get their own visual language: a yellow bookmark.
// ──────────────────────────────────────────────
const FAV_KEY = 'fl:favorited-events';

function useFavorites() {
  const [favs, setFavs] = React.useState(() => {
    try {
      const raw = localStorage.getItem(FAV_KEY);
      return new Set(raw ? JSON.parse(raw) : []);
    } catch (e) { return new Set(); }
  });
  const toggle = React.useCallback((id) => {
    setFavs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      try { localStorage.setItem(FAV_KEY, JSON.stringify([...next])); } catch (e) {}
      return next;
    });
  }, []);
  return { favs, toggle, isFav: (id) => favs.has(id) };
}

function FL_FavoriteBtn({ eventId, size = 'sm', onCover = false, className = '', ariaLabel }) {
  const { isFav, toggle } = useFavorites();
  const active = isFav(eventId);
  const I = active ? Icon.BookmarkFilled : Icon.Bookmark;
  const w = size === 'lg' ? 18 : 14;
  return (
    <button
      type="button"
      className={`fl-fav-btn ${active ? 'fl-fav-btn--on' : ''} ${onCover ? 'fl-fav-btn--cover' : ''} ${size === 'lg' ? 'fl-fav-btn--lg' : ''} ${className}`}
      aria-label={ariaLabel || (active ? '取消收藏' : '收藏活动')}
      aria-pressed={active}
      onClick={(e) => { e.stopPropagation(); toggle(eventId); }}>
      <I width={w} height={w} />
    </button>
  );
}

Object.assign(window, {
  FL_Flower, FL_FlowerGlyph, FL_GenderMark, Icon, FL_TopBar, FL_TabBar, FL_Section,
  FL_FavoriteBtn, useFavorites,
});
