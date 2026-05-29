// Screen 10 — 我的心动 / My Heart
// Combined profile + results page with top tabs.
// `tab` prop: 'profile' (default, view mode) | 'results'

function FL_HeartProfileScreen({ tab = 'profile' }) {
  const me = window.FL_HEART_ME;
  const stats = window.FL_HEART_STATS;
  const matches = window.FL_HEART_MATCHES;
  const genderLabel = (window.FL_HEART_GENDERS.find((g) => g.value === me.gender) || {}).label || '—';
  const nav = window.useNav ? window.useNav() : null;
  const live = !!(nav && nav.isLive);
  const switchTab = (t) => live ? () => nav.replace(t === 'profile' ? 'my-heart-profile' : 'my-heart-results') : undefined;

  return (
    <div className="screen">
      <FL_TopBar back={true} logo={true} caption="Funky Lobby" title="我的心动" />

      {/* Tabs */}
      <div className="fl-heart-tabs">
        <button type="button" className={`fl-heart-tab ${tab === 'profile' ? 'fl-heart-tab--active' : ''}`} onClick={switchTab('profile')}>
          <span className="fl-heart-tab__en">Profile</span>
          <span className="fl-heart-tab__zh">我的资料</span>
        </button>
        <button type="button" className={`fl-heart-tab ${tab === 'results' ? 'fl-heart-tab--active' : ''}`} onClick={switchTab('results')}>
          <span className="fl-heart-tab__en">MUTUAL LIKES</span>
          <span className="fl-heart-tab__zh">互相心动· {stats.matchCount}</span>
        </button>
      </div>

      <div className="screen-scroll">
        {tab === 'profile' ? <ProfileTab me={me} genderLabel={genderLabel} /> : <ResultsTab stats={stats} matches={matches} />}
      </div>
      <FL_TabBar active="heart" />
    </div>);

}

// ────────────────────────────────────────────
// Profile tab — view mode (per spec, default when profile exists)
// ────────────────────────────────────────────
function ProfileTab({ me, genderLabel }) {
  return (
    <React.Fragment>
      {/* Photo carousel — 3 photos in a horizontal scroll-like strip */}
      <div className="fl-heart-me-photos">
        {me.photos.map((src, i) =>
        <div key={i} className={`fl-heart-me-photo ${i === 0 ? 'fl-heart-me-photo--primary' : ''}`}>
            <img src={src} alt="" />
            {i === 0 && <div className="fl-heart-me-photo__primary-tag">PRIMARY · 主图</div>}
          </div>
        )}
      </div>

      <div className="fl-heart-me-head">
        <div>
          <h1 className="fl-heart-me-name">
            {me.displayName}
            <FL_GenderMark gender={me.gender} />
          </h1>
          <p className="fl-heart-me-age">{me.ageRange} · {me.city}</p>
        </div>
        <span className="fl-heart-status-tag">
          <span className="dot" />
          PUBLISHED · 已发布
        </span>
      </div>

      <p className="fl-heart-me-tagline">「{me.tagline}」</p>

      <div className="fl-heart-cand-facts">
        <div className="fl-heart-fact">
          <span className="fl-heart-fact__label">职业 · Job</span>
          <span className="fl-heart-fact__value">{me.occupation}</span>
        </div>
        <div className="fl-heart-fact">
          <span className="fl-heart-fact__label">本人性别 · Gender</span>
          <span className="fl-heart-fact__value">{genderLabel}</span>
        </div>
        <div className="fl-heart-fact">
          <span className="fl-heart-fact__label">想认识 · Seeking</span>
          <span className="fl-heart-fact__value">{me.seekingLabel}</span>
        </div>
        <div className="fl-heart-fact">
          <span className="fl-heart-fact__label">收入 · Income</span>
          <span className="fl-heart-fact__value">¥ {me.incomeRange}</span>
        </div>
      </div>

      <FL_Section caption="About · 自我介绍">
        <p className="fl-heart-cand-bio">{me.bio}</p>
      </FL_Section>

      <div className="fl-heart-me-actions">
        <button type="button" className="fl-cta fl-cta--outline">
          <Icon.Edit width="14" height="14" />
          编辑资料
        </button>
        <button type="button" className="fl-heart-me-delete">
          <Icon.Trash width="13" height="13" />
          删除资料 · 会清空心动结果
        </button>
      </div>
    </React.Fragment>);

}

// ────────────────────────────────────────────
// Results tab — received-like meter + mutual-match list
// Pre-match: only a number, no identity. Post-match: full guest card.
// ────────────────────────────────────────────
function ResultsTab({ stats, matches }) {
  return (
    <React.Fragment>
      {/* Anonymous likes — dismissable notice */}
      <AnonLikesNotice total={stats.receivedLikeCount} />

      <FL_Section caption={`Mutual · 互相心动 · ${stats.matchCount}`} />

      {matches.map((m) =>
      <article key={m.profileId} className="fl-match-card">
          <div
          className="fl-match-card__photo"
          style={{ backgroundImage: `url(${m.photo})` }}>
          
            <div className="fl-heart-card__photo-tint" data-tint={m.photoTint} />
          </div>
          <div className="fl-match-card__body">
            <div className="fl-match-card__head">
              <h3 className="fl-match-card__name">
                {m.displayName}
                <FL_GenderMark gender={m.gender} />
              </h3>
              <span className="fl-match-card__when">{m.matchedAt}</span>
            </div>
            <p className="fl-match-card__meta">{m.ageRange} · {m.city} · ¥ {m.incomeRange}</p>
            <p className="fl-match-card__bio">{m.bio}</p>
            <div className="fl-match-card__foot">
              <span className="fl-match-card__mutual">
                <Icon.HeartFilled width="11" height="11" /> 互相心动
              </span>
              <button type="button" className="fl-match-card__cta">
                看完整资料 <Icon.ArrowRight width="11" height="11" />
              </button>
            </div>
          </div>
        </article>
      )}

      <div className="fl-heart-disclaimer">
        ✻ 第一版还没接入聊天和联系方式。建议先在 Funky Lobby 的活动里见面 ✻
      </div>
    </React.Fragment>);

}

Object.assign(window, { FL_HeartProfileScreen });

// ────────────────────────────────────────────
// AnonLikesNotice — dismissable bar at the top of Results tab.
// Tracks how many new likes have arrived since the user last
// closed the bar. Persists "lastSeen" count in localStorage so
// the bar stays gone until a new heart actually comes in.
// ────────────────────────────────────────────
const ANON_LIKES_KEY = 'fl-anon-likes-seen';

function AnonLikesNotice({ total }) {
  const read = () => {
    try {
      const v = parseInt(localStorage.getItem(ANON_LIKES_KEY) || '', 10);
      return Number.isFinite(v) ? v : 0;
    } catch (e) { return 0; }
  };
  const [seen, setSeen] = React.useState(read);

  // Hide when there are no new likes since last dismissal,
  // OR when nobody has liked us yet.
  if (total <= 0) return null;
  const fresh = Math.max(0, total - seen);
  if (fresh === 0) return null;

  const dismiss = () => {
    try { localStorage.setItem(ANON_LIKES_KEY, String(total)); } catch (e) {}
    setSeen(total);
  };

  const isFirstTime = seen === 0;

  return (
    <div className="fl-heart-anon-strip" data-comment-anchor="a98426da0c-div-112-7" role="status">
      <Icon.HeartFilled width="13" height="13" />
      <span className="fl-heart-anon-strip__text">
        <span className="fl-heart-anon-strip__lede">
          <strong className="fl-heart-anon-strip__fresh">+{fresh}</strong>
          <span className="fl-heart-anon-strip__lede-zh">
            {isFirstTime ? '个人对你心动' : '新心动 · since last check'}
          </span>
        </span>
        <span className="fl-heart-anon-strip__total">
          共 <strong>{total}</strong> 人 · 互相后才能看到对方
        </span>
      </span>
      <button
        type="button"
        className="fl-heart-anon-strip__close"
        aria-label="收起提醒"
        onClick={dismiss}
      >
        <Icon.X width="11" height="11" />
      </button>
    </div>
  );
}

Object.assign(window, { AnonLikesNotice });