// App — Funky Lobby × event app redesign
// Lays out all 7 phone screens on a dark canvas, with Tweaks panel.

const PHONE_W = 402;
const PHONE_H = 874;

function PhoneSlot({ num, title, zh, children, dark = true }) {
  return (
    <div className="phone-slot">
      <div className="phone-slot__label">
        <span className="phone-slot__num">{num}</span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span className="phone-slot__title">{title}</span>
          <span className="phone-slot__zh">{zh}</span>
        </div>
      </div>
      <div className="phone-slot__device-wrap">
        <IOSDevice width={PHONE_W} height={PHONE_H} dark={dark}>
          {children}
        </IOSDevice>
      </div>
    </div>
  );
}

const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "palette": "black",
  "displayFont": "monoton",
  "density": "regular",
  "coverSize": "fullbleed",
  "cardStyle": "overlay",
  "gradientStart": 60,
  "gradientStrength": 100,
  "textShadow": true,
  "heartIndex": 0,
  "candidateMatched": false,
  "liveAdmin": false,
  "liveOnboarded": false
}/*EDITMODE-END*/;

function App() {
  const [tweaks, setTweak] = useTweaks(TWEAK_DEFAULTS);

  // density var override on body
  React.useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-density', tweaks.density);
    root.setAttribute('data-palette', tweaks.palette);
    root.setAttribute('data-display-font', tweaks.displayFont);
    root.setAttribute('data-cover-size', tweaks.coverSize);
    root.setAttribute('data-card-style', tweaks.cardStyle);
    root.setAttribute('data-text-shadow', tweaks.textShadow ? 'on' : 'off');
    root.style.setProperty('--fl-fullbleed-grad-start', `${tweaks.gradientStart}%`);
    root.style.setProperty('--fl-fullbleed-grad-strength', String(tweaks.gradientStrength / 100));
  }, [tweaks]);

  // Use a light iOS status bar (white text/icons) for dark palettes
  const dark = tweaks.palette !== 'cream';

  return (
    <CardStyleContext.Provider value={tweaks.cardStyle || 'overlay'}>
    <div className="canvas">
      {/* Canvas header — the lobby plaque */}
      <header className="canvas__head">
        <div className="canvas__plaque">
          <FL_Flower size={36} color="var(--fl-yellow)" />
          <div>
            <span className="canvas__plaque-label">饭趣酒堂 · Funky Lobby</span>
            <span className="canvas__plaque-title fl-display-font">EVENT&nbsp;APP</span>
          </div>
        </div>
        <div className="canvas__finerprint">
          *现文件为活动小程序的视觉重设计<br />
          based on chengdagong/xiaochengxu
        </div>
      </header>

      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 32 }}>
        <div>
          <h1 className="canvas__hero-title fl-display-font">FIND TONIGHT'S PLAN</h1>
          <p className="canvas__hero-zh">活动报名小程序 · 重设计</p>
          <p className="canvas__hero-sub">
            17 screens · <span style={{ color: 'var(--fl-yellow)' }}>Entry ×2 + User ×11</span> + Admin ×4
          </p>
        </div>
      </div>

      <hr className="canvas__rule" />

      {/* ─────────── Live interactive prototype ─────────── */}
      <div className="canvas__sub-divider">
        <span className="canvas__sub-divider__num">★</span>
        <div>
          <span className="canvas__plaque-label">Live · 可交互原型</span>
          <h2 className="fl-display-font">TRY&nbsp;IT</h2>
        </div>
        <p className="canvas__sub-divider__sub">
          点击底部 tab、活动卡片、心动卡片等可以在屏幕间真实切换。下方各台手机仍保留作为单屏设计稿。
        </p>
      </div>

      <div className="phones phones--live">
        <PhoneSlot num="◉" title="Live Prototype" zh="可交互原型" dark={dark}>
          <LivePrototype
            isAdmin={tweaks.liveAdmin}
            onAdminChange={(v) => setTweak('liveAdmin', v)}
            onboarded={tweaks.liveOnboarded}
            onOnboardedChange={(v) => setTweak('liveOnboarded', v)}
          />
        </PhoneSlot>
      </div>

      <hr className="canvas__rule" />

      {/* ─────────── Section 0 · Entry ─────────── */}
      <div className="canvas__sub-divider">
        <span className="canvas__sub-divider__num">◇</span>
        <div>
          <span className="canvas__plaque-label">Entry · 入场 · 静态设计稿</span>
          <h2 className="fl-display-font">CHECK&nbsp;IN</h2>
        </div>
        <p className="canvas__sub-divider__sub">
          初始、登录两个静态页面。可以独立修改文案、颜色、摄照。
        </p>
      </div>

      <div className="phones">
        <PhoneSlot num="00" title="Welcome" zh="初始页面" dark={dark}>
          <WelcomeScreen />
        </PhoneSlot>

        <PhoneSlot num="00b" title="Sign In" zh="登录 · 微信一键入场" dark={dark}>
          <SignupScreen />
        </PhoneSlot>
      </div>

      <hr className="canvas__rule" />

      {/* ─────────── Section 1 · User · Events (Tab 1: Discover) ─────────── */}
      <div className="canvas__sub-divider">
        <span className="canvas__sub-divider__num">A</span>
        <div>
          <span className="canvas__plaque-label">User · 普通用户 · Tab 1 → 发现</span>
          <h2 className="fl-display-font">EVENTS</h2>
        </div>
      </div>

      <div className="phones">
        <PhoneSlot num="01" title="Discover" zh="发现活动" dark={dark}>
          <FL_DiscoverScreen coverDate="bar" />
        </PhoneSlot>

        <PhoneSlot num="02" title="Event Detail" zh="活动详情" dark={dark}>
          <FL_DetailScreen event={window.FL_EVENTS[0]} />
        </PhoneSlot>

        <PhoneSlot num="03" title="Sign Up" zh="活动报名" dark={dark}>
          <FL_RegisterScreen event={window.FL_EVENTS[3]} />
        </PhoneSlot>

        <PhoneSlot num="03b" title="Sign Up Success" zh="报名成功" dark={dark}>
          <RegisterSuccessScreen event={window.FL_EVENTS[3]} />
        </PhoneSlot>

        <PhoneSlot num="04" title="Incoming Events" zh="报名和收藏的活动" dark={dark}>
          <FL_MyEventsScreen coverDate="bar" />
        </PhoneSlot>
      </div>

      {/* ─────────── Section 2 · User · Heart Lobby (Tab 2: Heart) ─────────── */}
      <div className="canvas__sub-divider">
        <span className="canvas__sub-divider__num">B</span>
        <div>
          <span className="canvas__plaque-label">User · 普通用户 · Tab 2 → ♥ 心动 · NEW</span>
          <h2 className="fl-display-font">HEART LOBBY</h2>
        </div>
        <p className="canvas__sub-divider__sub">
          划卡找下一个有意思的人。资料 + 心动结果合并在「我的心动」。
        </p>
      </div>

      <div className="phones">
        <PhoneSlot num="05" title="Heart Lobby" zh="心动主入口 · 划卡" dark={dark}>
          <FL_HeartLobbyScreen candidateIndex={tweaks.heartIndex} />
        </PhoneSlot>

        <PhoneSlot num="06" title="Candidate" zh="他人资料" dark={dark}>
          <FL_HeartCandidateScreen candidate={window.FL_HEART_CANDIDATES[tweaks.heartIndex] || window.FL_HEART_CANDIDATES[0]} matched={tweaks.candidateMatched} stampStyle="yellow" />
        </PhoneSlot>

        <PhoneSlot num="06b" title="Matched Candidate" zh="已配对 · 互相心动" dark={dark}>
          <FL_HeartCandidateScreen candidate={window.FL_HEART_CANDIDATES[0]} matched={true} stampStyle="yellow" />
        </PhoneSlot>

        <PhoneSlot num="07" title="My Heart · Profile" zh="我的心动 · 资料" dark={dark}>
          <FL_HeartProfileScreen tab="profile" />
        </PhoneSlot>

        <PhoneSlot num="08" title="My Heart · Results" zh="我的心动 · 心动结果" dark={dark}>
          <FL_HeartProfileScreen tab="results" />
        </PhoneSlot>
      </div>

      {/* ─────────── Section 3 · User · Profile (Tab 3) ─────────── */}
      <div className="canvas__sub-divider">
        <span className="canvas__sub-divider__num">C</span>
        <div>
          <span className="canvas__plaque-label">User · 普通用户 · Tab 3 → 个人中心</span>
          <h2 className="fl-display-font">PROFILE</h2>
        </div>
      </div>

      <div className="phones">
        <PhoneSlot num="09" title="Profile" zh="个人中心" dark={dark}>
          <FL_ProfileScreen />
        </PhoneSlot>
      </div>

      {/* ─────────── Section 4 · Admin ─────────── */}
      <div className="canvas__section-divider">
        <div className="canvas__section-divider__rule" />
        <div className="canvas__section-divider__title">
          <FL_Flower size={32} color="var(--fl-yellow)" />
          <div>
            <span className="canvas__plaque-label">Admin · 管理员视图</span>
            <h2 className="fl-display-font">BACK&nbsp;OF&nbsp;HOUSE</h2>
          </div>
        </div>
        <p className="canvas__section-divider__sub">
          管理员底部三个 Tab 替换成：活动管理 / 心动 Lobby 管理 / 个人中心。<br />
          普通用户看到的「发现」和「心动」变成管理员的「活动管理」和「心动管理」。
        </p>
        <div className="canvas__section-divider__rule" />
      </div>

      <div className="phones">
        <PhoneSlot num="10" title="Admin · Events" zh="活动管理工作台" dark={dark}>
          <FL_AdminScreen />
        </PhoneSlot>

        <PhoneSlot num="10b" title="Event List" zh="按状态筛选 · 已发布" dark={dark}>
          <FL_AdminEventListScreen filter="published" />
        </PhoneSlot>

        <PhoneSlot num="11" title="Edit Event" zh="活动编辑" dark={dark}>
          <FL_AdminEditScreen event={window.FL_EVENTS[3]} />
        </PhoneSlot>

        <PhoneSlot num="12" title="Admin · Heart" zh="心动 Lobby 管理" dark={dark}>
          <FL_AdminHeartScreen />
        </PhoneSlot>

        <PhoneSlot num="12b" title="Admin · Profile" zh="资料详情 · 切换可见性" dark={dark}>
          <FL_AdminHeartProfileScreen profileId={'h-kai'} />
        </PhoneSlot>
      </div>

      {/* Tweaks panel */}
      <TweaksPanel title="Tweaks">
        <TweakSection label="Palette · 配色" />
        <PaletteSwatchRow
          value={tweaks.palette}
          onChange={(v) => setTweak('palette', v)}
          options={[
            { id: 'black', label: 'Black + Yellow', chips: ['#000', '#F2C12E', '#0A0604'] },
            { id: 'wine', label: 'Wine + Yellow', chips: ['#2E0E16', '#F2C12E', '#4A1622'] },
            { id: 'cream', label: 'Cream + Wine', chips: ['#F1EDE2', '#4A1622', '#E8E1CE'] },
          ]}
        />

        <TweakSection label="Type · 字体" />
        <TweakRadio
          label="Display"
          value={tweaks.displayFont}
          onChange={(v) => setTweak('displayFont', v)}
          options={[
            { value: 'monoton', label: 'Monoton' },
            { value: 'zcool', label: 'ZCOOL' },
            { value: 'bowlby', label: 'Bowlby' },
          ]}
        />

        <TweakSection label="Density · 密度" />
        <TweakRadio
          label="信息密度"
          value={tweaks.density}
          onChange={(v) => setTweak('density', v)}
          options={[
            { value: 'compact', label: '紧凑' },
            { value: 'regular', label: '常规' },
            { value: 'spacious', label: '宽松' },
          ]}
        />

        <TweakSection label="Card Style · 卡片设计" />
        <TweakRadio
          label="样式"
          value={tweaks.cardStyle}
          onChange={(v) => setTweak('cardStyle', v)}
          options={[
            { value: 'overlay', label: 'Overlay · 覆盖' },
            { value: 'stack',   label: 'Stack · 上下' },
            { value: 'roomkey', label: 'Room Key · 房卡' },
            { value: 'marquee', label: 'Marquee · 招牌' },
          ]}
        />

        <TweakSection label="Cover Size · 封面占比" />
        <TweakSelect
          label="图片大小"
          value={tweaks.coverSize}
          onChange={(v) => setTweak('coverSize', v)}
          options={[
            { value: 'regular', label: '常规（默认）' },
            { value: 'tall', label: '加高（4:3 大图）' },
            { value: 'hero', label: '海报（3:4 竖图）' },
            { value: 'split', label: '横版分栏（图+文左右）' },
            { value: 'fullbleed', label: '满图（信息覆盖封面）' },
          ]}
        />

        <TweakSection label="Photo Gradient · 照片底部蒙版" />
        <TweakSlider
          label="渐变起点"
          value={tweaks.gradientStart}
          onChange={(v) => setTweak('gradientStart', v)}
          min={0} max={70} step={5} unit="%"
        />
        <TweakSlider
          label="底部深度"
          value={tweaks.gradientStrength}
          onChange={(v) => setTweak('gradientStrength', v)}
          min={50} max={100} step={2} unit="%"
        />
        <TweakToggle
          label="文字描边阴影"
          value={tweaks.textShadow}
          onChange={(v) => setTweak('textShadow', v)}
        />

        <TweakSection label="Heart Lobby · 心动" />
        <TweakRadio
          label="候选人"
          value={String(tweaks.heartIndex)}
          onChange={(v) => setTweak('heartIndex', Number(v))}
          options={[
            { value: '0', label: '小柚' },
            { value: '1', label: 'Kai 凯' },
            { value: '2', label: 'Mu 木子' },
          ]}
        />
        <TweakToggle
          label="该候选人已互相心动"
          value={tweaks.candidateMatched}
          onChange={(v) => setTweak('candidateMatched', v)}
        />
      </TweaksPanel>
    </div>
    </CardStyleContext.Provider>
  );
}

// Custom palette swatch row — visual palette picker
function PaletteSwatchRow({ value, onChange, options }) {
  return (
    <div className="tweak-palette-row">
      {options.map((opt) => (
        <button
          key={opt.id}
          type="button"
          className={`tweak-palette-swatch ${value === opt.id ? 'tweak-palette-swatch--active' : ''}`}
          onClick={() => onChange(opt.id)}
        >
          <div className="tweak-palette-swatch__chips">
            {opt.chips.map((c, i) => (
              <span key={i} style={{ background: c }} />
            ))}
          </div>
          {opt.label}
        </button>
      ))}
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
