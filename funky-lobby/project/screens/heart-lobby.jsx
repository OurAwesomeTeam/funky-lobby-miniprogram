// Screen 8 — 心动的 Lobby / Heart Lobby (swipe deck)
// Card-first entry. A guest-card / room-key style swipe deck.
// Per product doc:
//   - top: title + edit button + received-like meter (no identity revealed)
//   - card: photo + name + gender symbol + city · occupation · seeking + tagline
//   - in-card action buttons: heart (like), X (pass)
//   - tapping the card opens the full candidate profile

function FL_HeartLobbyScreen({ candidateIndex = 0 }) {
  const candidates = window.FL_HEART_CANDIDATES;
  const stats = window.FL_HEART_STATS;
  const nav = window.useNav ? window.useNav() : null;
  const live = !!(nav && nav.isLive);
  const [idx, setIdx] = React.useState(candidateIndex);
  const current = candidates[idx] || candidates[0];
  const next = candidates[(idx + 1) % candidates.length];
  const [matchDismissed, setMatchDismissed] = React.useState(false);
  const hasMatch = stats.matchCount > 0 && !matchDismissed;
  const openCandidate = live ? () => nav.navigate('candidate', { candidateIndex: idx }) : undefined;
  const openMatched = live ? (e) => {
    e.stopPropagation?.();
    // jump to a known matched candidate (idx 0) with the yellow heart stamp showing
    nav.navigate('candidate', { candidateIndex: 0, matched: true, stampStyle: 'yellow' });
  } : undefined;
  const cycle = () => setIdx((i) => (i + 1) % candidates.length);
  const onPass = live ? (e) => { e.stopPropagation(); cycle(); } : undefined;
  const onLike = live ? (e) => { e.stopPropagation(); cycle(); } : undefined;

  return (
    <div className="screen">
      <FL_TopBar
        logo={true}
        action={
        <button type="button" className="fl-heart-edit-btn">
            <Icon.Edit width="13" height="13" />
            编辑资料
          </button>
        } />
      
      <div className="screen-scroll fl-heart-scroll">
        <div className="fl-hero fl-heart-hero">
          <div className="fl-hero__eyebrow">
            <span className="dot" />
            <span>Heart Lobby · 心动的 Lobby</span>
          </div>
          <h1 className="fl-heart-hero__title">心动的 Lobby</h1>
          <p className="fl-hero__sub fl-heart-hero__sub">在Funky Lobby 遇见心动的TA</p>
        </div>

        {hasMatch &&
        <div
          className="fl-heart-meter fl-heart-meter--match"
          role="button"
          tabIndex={0}
          onClick={openMatched}
          style={live ? { cursor: 'pointer' } : undefined}>
          
            <Icon.HeartFilled width="12" height="12" />
            <span className="fl-heart-meter__text">
              <strong>You got a match!</strong>
              <span className="fl-heart-meter__sep">·</span>
              点击查看
            </span>
            <button
              type="button"
              className="fl-heart-meter__close"
              aria-label="关闭"
              onClick={(e) => { e.stopPropagation(); setMatchDismissed(true); }}>
              <Icon.X width="12" height="12" />
            </button>
          </div>
        }

        <div className="fl-heart-deck">
          {/* Back card peek */}
          <div className="fl-heart-card fl-heart-card--back">
            <div
              className="fl-heart-card__photo"
              style={{ backgroundImage: `url(${next.photo})` }}>
              
              <div className="fl-heart-card__photo-tint" data-tint={next.photoTint} />
            </div>
          </div>

          {/* Front card */}
          <article className="fl-heart-card fl-heart-card--front" onClick={openCandidate} style={live ? { cursor: 'pointer' } : undefined}>
            <div
              className="fl-heart-card__photo"
              style={{ backgroundImage: `url(${current.photo})` }}>
              
              <div className="fl-heart-card__photo-tint" data-tint={current.photoTint} />
            </div>

            <div className="fl-heart-card__overlay">
              <h2 className="fl-heart-card__name">
                {current.displayName}
                <FL_GenderMark gender={current.gender} />
              </h2>
              <div className="fl-heart-card__meta">
                <span>{current.city}</span>
                <span className="fl-heart-card__meta-dot">·</span>
                <span>{current.occupation}</span>
                <span className="fl-heart-card__meta-dot">·</span>
                <span className="fl-heart-card__seek">想认识 {labelSeeking(current.seekingGenders)}</span>
              </div>
              <p className="fl-heart-card__tagline">「{current.tagline}」</p>

              <div className="fl-heart-actions">
                <button type="button" className="fl-heart-act fl-heart-act--pass" aria-label="不喜欢" onClick={onPass}>
                  <Icon.X width="22" height="22" />
                </button>
                <span className="fl-heart-act-hint">
                  点照片看完整资料
                </span>
                <button type="button" className="fl-heart-act fl-heart-act--like" aria-label="喜欢" onClick={onLike}>
                  <Icon.HeartFilled width="22" height="22" />
                </button>
              </div>
            </div>
          </article>
        </div>

        <div className="fl-heart-deck-foot">
          ✻ 划完今天的人，明天再来一轮 ✻
        </div>
      </div>
      <FL_TabBar active="heart" />
    </div>);

}

function labelSeeking(values) {
  const map = { male: '男', female: '女', non_binary_or_other: '非二元', any: '不限' };
  return (values || []).map((v) => map[v] || v).join(' · ');
}

Object.assign(window, { FL_HeartLobbyScreen, labelSeeking });
