// Screen 9 — Heart Candidate / 他人资料
// Full public profile of a candidate. Reached by tapping the card on Heart Lobby.
// Closes back to deck after like/pass.

function FL_HeartCandidateScreen({ candidate, matched = false, stampStyle = 'yellow' }) {
  const c = candidate || window.FL_HEART_CANDIDATES[0];
  const photoClass = `fl-heart-cand-photo${matched && stampStyle === 'duotone' ? ' fl-heart-cand-photo--duotone' : ''}`;
  const nav = window.useNav ? window.useNav() : null;
  const live = !!(nav && nav.isLive);
  const onBack = live ? () => nav.goBack() : undefined;

  return (
    <div className="screen">
      <FL_TopBar back={true} logo={true} caption="Funky Lobby" title={c.displayName} />
      <div className="screen-scroll">
        <div className={photoClass}>
          <img src={c.photo} alt="" />
          {matched && <MatchStamp style={stampStyle} />}
          {/* Photo carousel dots */}
          <div className="fl-heart-cand-photo__dots">
            <span className="active" />
            <span />
            <span />
          </div>
        </div>

        <div className="fl-heart-cand-headline">
          <h1 className="fl-heart-cand-name">
            {c.displayName}
            <FL_GenderMark gender={c.gender} />
          </h1>
          <p className="fl-heart-cand-age">{c.ageRange} · {c.city}</p>
        </div>

        <p className="fl-heart-cand-tagline">「{c.tagline}」</p>

        <FL_HeartDetailFacts profile={c} />
        <FL_HeartDetailSections profile={c} />

        <div style={{ height: 24 }} />
      </div>

      {/* Floating action bar — Pass · Like, OR matched state */}
      {matched ?
      <div className="fl-heart-cand-bar fl-heart-cand-bar--matched">
          <div className="fl-heart-cand-bar__status">
            <Icon.HeartFilled width="16" height="16" />
            <span>你们已互相心动</span>
          </div>
          <button type="button" className="fl-heart-cand-bar__btn fl-heart-cand-bar__btn--undo" onClick={onBack}>
            撤回心动
          </button>
        </div> :

      <div className="fl-heart-cand-bar">
          <button type="button" className="fl-heart-cand-bar__btn fl-heart-cand-bar__btn--pass" onClick={onBack}>
            <Icon.X width="20" height="20" />
            不喜欢
          </button>
          <button type="button" className="fl-heart-cand-bar__btn fl-heart-cand-bar__btn--like" onClick={onBack}>
            <Icon.HeartFilled width="20" height="20" />
            喜欢
          </button>
        </div>
      }
      <FL_TabBar active="heart" />
    </div>
  );
}

function flCompact(values) {
  return (values || []).filter((value) => value !== undefined && value !== null && String(value).trim() !== '');
}

function flJoin(values) {
  return flCompact(values).join(' · ');
}

function flRow(key, label, value) {
  const text = flJoin(Array.isArray(value) ? value : [value]);
  return text ? { key, label, value: text } : null;
}

function flSection(title, rows) {
  const visibleRows = (rows || []).filter(Boolean);
  return visibleRows.length ? { title, rows: visibleRows } : null;
}

function flGenderLabel(gender) {
  return {
    male: '男',
    female: '女',
    non_binary_or_other: '非二元/其他',
    private: '暂不公开',
  }[gender] || '—';
}

function flBuildHeartDetail(profile) {
  const p = profile || {};
  const workLine = flJoin([p.education, p.occupation, p.mbti]);
  return {
    factRows: [
      flRow('gender', '本人性别 · Gender', flGenderLabel(p.gender)),
      flRow('seeking', '想认识 · Seeking', labelSeeking(p.seekingGenders)),
      flRow('goal', '交友目标 · Goal', p.datingGoal),
      flRow('work', '学历职业 · Work', workLine),
    ].filter(Boolean),
    profileSections: [
      flSection('More · 补充资料', [
        flRow('height', '身高', p.heightCm ? `${p.heightCm}cm` : ''),
        flRow('hometown', '户籍地', p.hometown),
        flRow('living', '居住', p.livingStyle),
        flRow('relationship', '状态', p.relationshipStatus),
        flRow('children', '子女', p.childrenStatus),
      ]),
      flSection('Income · 经济信息', [
        flRow('income', '收入', p.incomeRange),
        flRow('company', '公司', p.companyName),
        flRow('school', '院校', p.schoolName),
      ]),
      flSection('Funky Lobby · 门店', [
        flRow('visit', '到店', p.storeVisitFrequency),
        flRow('time', '时间', p.storeTimeSlots),
      ]),
      flSection('Habits · 生活习惯', [
        flRow('smoking', '抽烟', p.smoking),
        flRow('drinking', '饮酒', p.drinking),
        flRow('fitness', '健身', p.fitness),
        flRow('pets', '宠物', p.pets),
        flRow('languages', '语言', p.languages),
      ]),
      flSection('Relationship · 婚恋规划', [
        flRow('marriage', '规划', p.marriagePlan),
        flRow('qualities', '看重', p.partnerQualities),
      ]),
      flSection('Interests · 兴趣', [
        flRow('interests', '标签', p.interestTags),
        flRow('music', '音乐', p.favoriteSinger),
      ]),
      flSection('About · 自我介绍', [
        flRow('bio', '介绍', p.bio),
        flRow('openers', '开场白', p.openers),
      ]),
    ].filter(Boolean),
  };
}

function FL_HeartDetailFacts({ profile }) {
  const detail = flBuildHeartDetail(profile);
  if (!detail.factRows.length) return null;
  return (
    <div className="fl-heart-profile-facts">
      {detail.factRows.map((row) => (
        <div key={row.key} className="fl-heart-fact">
          <span className="fl-heart-fact__label">{row.label}</span>
          <span className="fl-heart-fact__value">{row.value}</span>
        </div>
      ))}
    </div>
  );
}

function FL_HeartDetailSections({ profile }) {
  const detail = flBuildHeartDetail(profile);
  return (
    <React.Fragment>
      {detail.profileSections.map((section) => (
        <div key={section.title} className="fl-heart-profile-section">
          <div className="fl-heart-profile-section__title">{section.title}</div>
          {section.rows.map((row) => (
            <div key={row.key} className="fl-heart-profile-row">
              <span>{row.label}</span>
              <span>{row.value}</span>
            </div>
          ))}
        </div>
      ))}
    </React.Fragment>
  );
}

// — Match stamp variants ——————————————————————————————
const HEART_PATH = "M60 100 C 18 76, 6 50, 14 30 C 22 12, 46 8, 60 30 C 74 8, 98 12, 106 30 C 114 50, 102 76, 60 100 Z";
// 8-petal flower mark — teardrop petal (point at origin, fat round outer end). Drawn at -100..100 viewBox.
const FLOWER_PETAL = "M 0 0 C -2 -16, -7.6 -46, -9.6 -66 C -10.8 -76, -6 -81, 0 -81 C 6 -81, 10.8 -76, 9.6 -66 C 7.6 -46, 2 -16, 0 0 Z";

function MatchStamp({ style = 'yellow' }) {
  if (style === 'yellow' || style === 'wine') {
    return (
      <div className={`fl-heart-stamp fl-heart-stamp--${style}`} aria-hidden="true">
        <svg viewBox="0 0 120 110" className="fl-heart-stamp__svg">
          {/* Single thick heart outline — inked stamp impression */}
          <path d={HEART_PATH} fill="none" stroke="currentColor" strokeWidth="5" strokeLinejoin="round" />
        </svg>
        <span className="fl-heart-stamp__text">互相<br />心动</span>
        <span className="fl-heart-stamp__sub">MUTUAL ♥</span>
      </div>
    );
  }
  if (style === 'wax') {
    return (
      <div className="fl-heart-stamp fl-heart-stamp--wax" aria-hidden="true">
        <svg viewBox="0 0 120 120" className="fl-heart-stamp__svg">
          {/* Wax disk with irregular edge */}
          <path
            d="M60 6 C 78 4, 96 12, 108 28 C 116 42, 118 60, 112 76 C 114 92, 100 110, 82 114 C 66 118, 50 116, 36 108 C 18 102, 6 86, 6 66 C 4 50, 14 32, 30 18 C 42 8, 50 8, 60 6 Z"
            fill="currentColor"
            opacity="0.96"
          />
          {/* Inner ring */}
          <circle cx="60" cy="60" r="42" fill="none" stroke="var(--fl-yellow)" strokeWidth="1" opacity="0.55" />
          {/* Flower mark in center */}
          <g transform="translate(60 60) scale(0.18)" fill="var(--fl-yellow)" opacity="0.95">
            <path d={FLOWER_PETAL} />
            <path d={FLOWER_PETAL} transform="rotate(45)" />
            <path d={FLOWER_PETAL} transform="rotate(90)" />
            <path d={FLOWER_PETAL} transform="rotate(135)" />
            <path d={FLOWER_PETAL} transform="rotate(180)" />
            <path d={FLOWER_PETAL} transform="rotate(225)" />
            <path d={FLOWER_PETAL} transform="rotate(270)" />
            <path d={FLOWER_PETAL} transform="rotate(315)" />
          </g>
        </svg>
        <span className="fl-heart-stamp__wax-text">互相心动</span>
      </div>
    );
  }
  // flower or duotone — uses the 8-petal flower stamp
  return (
    <div className={`fl-heart-stamp fl-heart-stamp--flower fl-heart-stamp--${style}`} aria-hidden="true">
      <svg viewBox="-100 -100 200 200" className="fl-heart-stamp__svg">
        <defs>
          <mask id="fl-stamp-hole" maskUnits="userSpaceOnUse" x="-100" y="-100" width="200" height="200">
            <rect x="-100" y="-100" width="200" height="200" fill="white" />
            <circle cx="0" cy="0" r="36" fill="black" />
          </mask>
        </defs>
        <g fill="currentColor" mask="url(#fl-stamp-hole)">
          <path d={FLOWER_PETAL} />
          <path d={FLOWER_PETAL} transform="rotate(45)" />
          <path d={FLOWER_PETAL} transform="rotate(90)" />
          <path d={FLOWER_PETAL} transform="rotate(135)" />
          <path d={FLOWER_PETAL} transform="rotate(180)" />
          <path d={FLOWER_PETAL} transform="rotate(225)" />
          <path d={FLOWER_PETAL} transform="rotate(270)" />
          <path d={FLOWER_PETAL} transform="rotate(315)" />
        </g>
      </svg>
      <span className="fl-heart-stamp__flower-text">互相<br />心动</span>
    </div>
  );
}

Object.assign(window, {
  FL_HeartCandidateScreen,
  FL_HeartDetailFacts,
  FL_HeartDetailSections,
  MatchStamp,
  flBuildHeartDetail,
});
