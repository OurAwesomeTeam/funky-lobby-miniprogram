// Screen 6 — Admin Workbench / 管理工作台

const KIND_GLYPH = {
  signup: '✓',
  full:   '!',
  draft:  '✎',
  cancel: '×',
  system: '✻',
};

function FL_AdminScreen() {
  const events = window.FL_EVENTS
    .slice()
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  // Compute status from explicit field, else fall back to draft flag
  const statusOf = (e) => e.status || (e.draft ? 'draft' : 'published');
  const published = events.filter((e) => statusOf(e) === 'published');
  const drafts = events.filter((e) => statusOf(e) === 'draft');
  const completed = events.filter((e) => statusOf(e) === 'completed');
  const nav = window.useNav ? window.useNav() : null;
  const live = !!(nav && nav.isLive);
  const openEdit = live ? (idx) => () => nav.navigate('admin-edit', { eventIndex: idx }) : () => undefined;
  const totalReg = events.reduce((sum, e) => sum + (e.going || 0), 0);

  const INITIAL_MESSAGES = [
    { id: 'm-1', unread: true,  kind: 'signup', title: '新报名 · 12 人',         desc: 'DJ Night · 1999 今天又来了 12 个客人。',                 time: '2 分钟前' },
    { id: 'm-2', unread: true,  kind: 'full',   title: 'Funky Open Night 即将满员', desc: '当前 21/32，临近上限。是否增加 8 个名额？',     time: '今天 12:08' },
    { id: 'm-3', unread: false, kind: 'draft',  title: '草稿待发布',             desc: 'Looby Goods 还在草稿，记得 7 月前发布。',       time: '昨天' },
    { id: 'm-4', unread: false, kind: 'cancel', title: '一个报名取消',       desc: 'Wine Night Stand · Daisy 取消了报名。',                       time: '昨天' },
    { id: 'm-5', unread: false, kind: 'system', title: '系统 · 7 月账单',    desc: '本月报名总额 ¥ 12,840。点击查看明细。', time: '上周' },
  ];
  const [messages, setMessages] = React.useState(INITIAL_MESSAGES);
  const removeMessage = (id) => (e) => {
    e.stopPropagation();
    setMessages((ms) => ms.filter((m) => m.id !== id));
  };

  return (
    <div className="screen">
      <FL_TopBar
        caption="Admin"
        title="活动管理工作台"
        action={
          <button type="button" className="fl-topbar__icon-btn">
            <Icon.Plus width="14" height="14" />
          </button>
        }
      />
      <div className="screen-scroll">
        <div className="fl-hero fl-hero--admin">
          <div className="fl-hero__eyebrow">
            <span className="dot" />
            <span>Admin · 管理员 · 今天状态</span>
          </div>
        </div>

        {/* Metrics */}
        <div className="fl-metric-grid fl-metric-grid--quad">
          <FL_StatusMetric
            count={published.length}
            label="Published"
            sub="已发布"
            filter="published"
          />
          <FL_StatusMetric
            count={drafts.length}
            label="Drafts"
            sub="草稿"
            filter="draft"
          />
          <FL_StatusMetric
            count={completed.length}
            label="Completed"
            sub="已结束"
            filter="completed"
          />
          <div className="fl-metric">
            <span className="fl-metric__num">{totalReg}</span>
            <span className="fl-metric__label">Sign Ups</span>
            <span className="fl-metric__sub">总报名</span>
          </div>
        </div>

        {/* Messages */}
        <FL_Section caption={`Messages · 消息 · ${messages.filter((m) => m.unread).length} 未读`} title="最近动态" action={
          <button type="button" style={{
            background: 'transparent', border: 0,
            fontFamily: 'var(--fl-font-body)',
            fontSize: 10, letterSpacing: '0.22em',
            textTransform: 'uppercase',
            color: 'var(--fl-screen-soft)',
            cursor: 'pointer',
          }}>全部已读</button>
        } />
        <div>
          {messages.length === 0 ?
          <div className="fl-msg-empty">✨ 所有消息都处理完了。</div> :
          messages.map((m) =>
          <div key={m.id} className={`fl-msg-row ${m.unread ? 'fl-msg-row--unread' : ''}`}>
              <span className={`fl-msg-row__kind fl-msg-row__kind--${m.kind}`} aria-hidden="true">
                {KIND_GLYPH[m.kind] || '✱'}
              </span>
              <div className="fl-msg-row__body">
                <div className="fl-msg-row__head">
                  <span className="fl-msg-row__title">{m.title}</span>
                  <span className="fl-msg-row__time">{m.time}</span>
                </div>
                <span className="fl-msg-row__desc">{m.desc}</span>
              </div>
              <button
                type="button"
                className="fl-msg-row__delete"
                aria-label="删除消息"
                onClick={removeMessage(m.id)}>
                <Icon.Trash width="13" height="13" />
              </button>
            </div>
          )}
        </div>

        {/* Events overview */}
        <FL_Section
          caption="All Events · 活动列表"
          title={`${events.length} 个活动`}
          action={
            <button type="button" style={{
              background: 'transparent', border: 0,
              fontFamily: 'var(--fl-font-body)',
              fontSize: 10, letterSpacing: '0.22em',
              textTransform: 'uppercase',
              color: 'var(--fl-screen-fg)',
              cursor: 'pointer',
            }}>+ 新建</button>
          }
        />
        <div>
          {events.map((ev, idx) => {
            const st = ev.status || (ev.draft ? 'draft' : 'published');
            const tagLabel = { published: 'Published', draft: 'Draft', completed: 'Completed' }[st];
            return (
            <div key={ev.id} className="fl-admin-row" onClick={openEdit(window.FL_EVENTS.indexOf(ev))} style={live ? { cursor: 'pointer' } : undefined}>
              <div style={{
                width: 44, height: 44, borderRadius: 8,
                background: 'var(--fl-screen-elev)',
                display: 'grid', placeItems: 'center',
                flexShrink: 0,
                color: 'var(--fl-screen-fg)',
                fontFamily: 'var(--fl-font-body)',
                fontWeight: 700,
                fontSize: 15, letterSpacing: '0.02em',
                border: '1px solid var(--fl-screen-rule)',
              }}>{String(idx + 1).padStart(2, '0')}</div>
              <div className="fl-admin-row__main">
                <h4 className="fl-admin-row__title">{ev.title}</h4>
                <span className="fl-admin-row__meta">{ev.shortDate} · {ev.startTime} · 1680</span>
                <div className="fl-admin-row__sub">{ev.going || 0} 人报名 · {ev.category}</div>
              </div>
              <div className="fl-admin-row__side">
                <span className={`fl-tag fl-tag--${st}`}>
                  {tagLabel}
                </span>
              </div>
            </div>);
          })}
        </div>

        <div style={{ height: 12 }} />
      </div>
      <FL_TabBar active="admin" admin={true} />
    </div>
  );
}

Object.assign(window, { FL_AdminScreen });

// Clickable stat tile — opens the filtered event list page when in live mode.
// Renders as a static metric otherwise (still shows a faint chev to communicate "tap me").
function FL_StatusMetric({ count, label, sub, filter }) {
  const nav = window.useNav ? window.useNav() : null;
  const live = !!(nav && nav.isLive);
  const onClick = live ? () => nav.navigate('admin-events', { filter }) : undefined;
  return (
    <button
      type="button"
      className="fl-metric fl-metric--tap"
      onClick={onClick}>
      <span className="fl-metric__num">{count}</span>
      <span className="fl-metric__label">{label}</span>
      <span className="fl-metric__sub">{sub} <span className="fl-metric__chev">›</span></span>
    </button>
  );
}
