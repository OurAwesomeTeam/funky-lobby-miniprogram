// Screen 7 — Admin Edit / 活动编辑

function FL_AdminEditScreen({ event }) {
  const ev = event || window.FL_EVENTS[3]; // DJ Night by default
  return (
    <div className="screen">
      <FL_TopBar back={true} caption="Edit Event" title={ev.title} />
      <div className="screen-scroll">
        <div className="fl-status-strip">
          <span className={`fl-status-strip__pip ${ev.draft ? 'fl-status-strip__pip--draft' : ''}`} />
          <div className="fl-status-strip__text">
            {ev.draft ? '草稿 · 仅工作台可见' : '已发布 · 用户端可见'}
            <small>{ev.draft ? 'Draft · Admin Only' : 'Live · Public'}</small>
          </div>
        </div>

        <FL_Section caption="Cover · 活动封面" />
        <div className="fl-cover-picker" style={{ overflow: 'hidden', padding: 0 }}>
          <img src={ev.cover} alt="" style={{
            width: '100%', height: '100%', objectFit: 'cover', position: 'absolute', inset: 0,
            filter: 'brightness(0.65) saturate(0.95)',
          }} />
          <div style={{ position: 'relative', textAlign: 'center' }}>
            <Icon.Camera width="22" height="22" style={{ color: 'var(--fl-screen-fg)' }} />
            <div className="fl-cover-picker__title" style={{ fontSize: 16, marginTop: 6 }}>更换封面</div>
            <div className="fl-cover-picker__sub">Tap to replace</div>
          </div>
        </div>

        <FL_Section caption="Basics · 基础信息" />
        <div style={{ padding: '0 var(--fl-pad-x)' }}>
          <div className="fl-field">
            <span className="fl-field__label">Title · 活动名称</span>
            <span className="fl-field__value">{ev.title}</span>
          </div>
          <div className="fl-field">
            <span className="fl-field__label">Subtitle · 副标题</span>
            <span className="fl-field__value">{ev.subtitle}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 0 }}>
            <div className="fl-field">
              <span className="fl-field__label">Time · 时间</span>
              <span className="fl-field__value">{ev.startTime}–{ev.endTime}</span>
            </div>
            <div className="fl-field">
              <span className="fl-field__label">Date · 日期</span>
              <span className="fl-field__value">{ev.shortDate}</span>
            </div>
          </div>

          {/* Schedule — inline under Time / Date */}
          <div className="fl-field fl-field--block">
            <span className="fl-field__label">Schedule · 日程</span>
            <div className="fl-edit-schedule">
              {ev.schedule.map((s) =>
              <div key={s.time} className="fl-edit-schedule__row">
                  <div className="fl-edit-schedule__time">{s.time}</div>
                  <div className="fl-edit-schedule__title">{s.title}</div>
                  <button type="button" className="fl-edit-schedule__remove" aria-label="删除该项日程">
                    <Icon.Trash width="12" height="12" />
                  </button>
                </div>
              )}
              <button type="button" className="fl-edit-schedule__add">
                <Icon.Plus width="11" height="11" /> 添加一项日程
              </button>
            </div>
          </div>

          <div className="fl-field">
            <span className="fl-field__label">Capacity · 最大人数</span>
            <div className="fl-capacity-stepper">
              <button type="button" className="fl-capacity-stepper__btn" aria-label="减少">−</button>
              <div className="fl-capacity-stepper__value">
                <span className="fl-capacity-stepper__num">{ev.capacity || 0}</span>
                <span className="fl-capacity-stepper__unit">人</span>
              </div>
              <button type="button" className="fl-capacity-stepper__btn" aria-label="增加">+</button>
              <span className="fl-capacity-stepper__current">当前 {ev.going || 0} 人已报名</span>
            </div>
          </div>

          {/* Price field — segmented + amount input */}
          <div className="fl-field">
            <span className="fl-field__label">Price · 价格</span>
            <FL_PriceField price={ev.price} />
          </div>
          <div className="fl-field">
            <span className="fl-field__label">Tags · 标签</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {ev.tags.map((t) => (
                <span key={t} className="fl-detail-tags__chip">{t} ×</span>
              ))}
              <span className="fl-detail-tags__chip" style={{ color: 'var(--fl-screen-mute)' }}>+ 添加</span>
            </div>
          </div>
        </div>

        <FL_Section caption="Location · 活动地点" />
        <div className="fl-map" style={{ margin: '0 var(--fl-pad-x)' }}>
          <div style={{
            position: 'absolute', left: 14, top: 12,
            fontFamily: 'var(--fl-font-body)',
            fontSize: 9, letterSpacing: '0.22em', textTransform: 'uppercase',
            color: 'var(--fl-screen-mute)',
          }}>HUAIHAI MIDDLE RD</div>
          <div className="fl-map__pin">
            <svg width="22" height="30" viewBox="0 0 22 30">
              <path d="M11 1c5.5 0 10 4 10 9.5 0 7.5-10 18.5-10 18.5S1 18 1 10.5C1 5 5.5 1 11 1z"
                fill="var(--fl-screen-fg)" />
              <circle cx="11" cy="10" r="3.5" fill="var(--fl-screen-bg)" />
            </svg>
          </div>
          <div className="fl-map__addr">
            <small>Tap to change</small>
            上海市徐汇区淮海中路 1680 号
          </div>
        </div>

        <FL_Section caption="About · 活动介绍" />
        <div style={{ padding: '0 var(--fl-pad-x) 16px' }}>
          <div className="fl-field" style={{ borderBottom: 0, padding: 0 }}>
            <p style={{
              fontFamily: 'var(--fl-font-zh-body)',
              fontSize: 13,
              color: 'var(--fl-screen-fg)',
              lineHeight: 1.65,
              margin: 0,
            }}>{ev.blurb}</p>
          </div>
        </div>
      </div>

      <div className="fl-admin-actions">
        <div className="fl-admin-actions__row">
          <button type="button" className="fl-cta fl-cta--outline" style={{ height: 44, fontSize: 12 }}>
            保存草稿
          </button>
          <button type="button" className="fl-cta" style={{ height: 44, fontSize: 12 }}>
            {ev.draft ? '发布' : '保存发布'}
          </button>
        </div>
        <span className="fl-admin-actions__danger">Delete Event · 删除活动</span>
      </div>
      <FL_TabBar active="admin" admin={true} />
    </div>
  );
}

Object.assign(window, { FL_AdminEditScreen });

// Price field — segmented mode (Free / Paid / PWYC) + amount input when Paid
function FL_PriceField({ price }) {
  // Parse the initial price string into a mode + amount
  const parse = (p) => {
    if (!p || p === 'FREE' || /免费/.test(p)) return { mode: 'free',  amount: '' };
    if (p === 'PWYC' || /随心/.test(p))      return { mode: 'pwyc',  amount: '' };
    const m = String(p).match(/(\d+(?:\.\d+)?)/);
    return { mode: 'paid', amount: m ? m[1] : '' };
  };
  const initial = parse(price);
  const [mode, setMode]     = React.useState(initial.mode);
  const [amount, setAmount] = React.useState(initial.amount || '88');

  return (
    <div className="fl-price-field">
      <div className="fl-price-field__seg">
        {[
          { id: 'free', en: 'Free', zh: '免费' },
          { id: 'paid', en: 'Paid', zh: '付费' },
          { id: 'pwyc', en: 'PWYC', zh: '随心付' },
        ].map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`fl-price-field__seg-btn ${mode === opt.id ? 'fl-price-field__seg-btn--active' : ''}`}
            onClick={() => setMode(opt.id)}>
            <span className="fl-price-field__seg-en">{opt.en}</span>
            <span className="fl-price-field__seg-zh">{opt.zh}</span>
          </button>
        ))}
      </div>
      {mode === 'paid' &&
      <div className="fl-price-field__amount">
        <span className="fl-price-field__currency">¥</span>
        <input
          type="text"
          inputMode="decimal"
          className="fl-price-field__input"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <span className="fl-price-field__per">/ 人</span>
      </div>}
      {mode === 'pwyc' &&
      <p className="fl-price-field__hint">现场随心付（Pay What You Can）。常用于葡萄酒夜摊等开放价格活动。</p>}
      {mode === 'free' &&
      <p className="fl-price-field__hint">免费活动。仍需用户报名以预约名额。</p>}
    </div>
  );
}
