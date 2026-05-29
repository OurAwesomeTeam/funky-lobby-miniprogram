// Screen 10b — Admin · Filtered Event List / 按状态筛选的活动列表
// Reached by tapping one of the 3 stat tiles on the Admin Workbench
// (Published / Drafts / Completed).

const FILTER_META = {
  published: { en: 'Published',  zh: '已发布',  desc: '面向用户公开的活动' },
  draft:     { en: 'Drafts',     zh: '草稿',    desc: '仅工作台可见，未发布' },
  completed: { en: 'Completed',  zh: '已结束',  desc: '已经举办过的活动' },
};

function FL_AdminEventListScreen({ filter = 'published' }) {
  const meta = FILTER_META[filter] || FILTER_META.published;
  const all = window.FL_EVENTS;
  const statusOf = (e) => e.status || (e.draft ? 'draft' : 'published');
  const events = all
    .filter((e) => statusOf(e) === filter)
    .slice()
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  const nav = window.useNav ? window.useNav() : null;
  const live = !!(nav && nav.isLive);
  const openEdit = live ? (idx) => () => nav.navigate('admin-edit', { eventIndex: idx }) : () => undefined;

  return (
    <div className="screen">
      <FL_TopBar back={true} caption={`Admin · ${meta.en}`} title={`${meta.zh}的活动`} />
      <div className="screen-scroll">
        <div className="fl-hero fl-hero--admin">
          <div className="fl-hero__eyebrow">
            <span className="dot" />
            <span>{meta.en} · {meta.desc}</span>
          </div>
        </div>

        {/* Tiny summary strip */}
        <div className="fl-admin-list-summary">
          <span className="fl-admin-list-summary__num">{events.length}</span>
          <span className="fl-admin-list-summary__label">
            {meta.zh}的活动 ·
            <strong> {events.reduce((s, e) => s + (e.going || 0), 0)} </strong>
            人累计报名
          </span>
        </div>

        {events.length === 0 ?
        <div className="fl-admin-list-empty">
            ✻ 还没有{meta.zh}的活动
          </div> :
        <div>
            {events.map((ev) => {
              const st = statusOf(ev);
              const tagLabel = { published: 'Published', draft: 'Draft', completed: 'Completed' }[st];
              return (
                <div
                  key={ev.id}
                  className="fl-admin-row"
                  onClick={openEdit(window.FL_EVENTS.indexOf(ev))}
                  style={live ? { cursor: 'pointer' } : undefined}>
                  <div className="fl-admin-row__date">
                    <span className="fl-admin-row__date-month">{ev.shortDate.split('月')[0]}月</span>
                    <span className="fl-admin-row__date-day">{ev.shortDate.split('月')[1].replace('日','')}</span>
                  </div>
                  <div className="fl-admin-row__main">
                    <h4 className="fl-admin-row__title">{ev.title}</h4>
                    <span className="fl-admin-row__meta">{ev.weekday} · {ev.startTime} · 1680</span>
                    <div className="fl-admin-row__sub">
                      {ev.going || 0}/{ev.capacity || '∞'} 已报名 · {ev.category} · {ev.price}
                    </div>
                  </div>
                  <div className="fl-admin-row__side">
                    <span className={`fl-tag fl-tag--${st}`}>{tagLabel}</span>
                  </div>
                </div>);
            })}
          </div>
        }
        <div style={{ height: 16 }} />
      </div>
      <FL_TabBar active="admin" admin={true} />
    </div>
  );
}

Object.assign(window, { FL_AdminEventListScreen });
