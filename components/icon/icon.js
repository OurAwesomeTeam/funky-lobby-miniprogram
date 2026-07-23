// Icon — renders a line/solid SVG as a colored data-URI <image>.
// WeChat WXML can't render inline <svg>, so we build a data URI per icon.

const STROKE = {
  compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z" fill="@C"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
  user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20.5c1.2-3.6 4-5.5 7-5.5s5.8 1.9 7 5.5"/>',
  tool: '<rect x="3.5" y="4.5" width="17" height="13" rx="1.5"/><path d="M8 17.5v3M16 17.5v3M3.5 8h17M7.5 12h2M11.5 12h6M7.5 14.5h6"/>',
  pin: '<path d="M12 21c4-4.5 7-8 7-11a7 7 0 10-14 0c0 3 3 6.5 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  users: '<circle cx="9" cy="9" r="3"/><path d="M3 19c.8-3 3.2-4.5 6-4.5s5.2 1.5 6 4.5"/><circle cx="17" cy="8" r="2.5"/><path d="M15 14.5c2 0 4 1.2 5 4"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v6M12 8v.5"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
  'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
  'arrow-up-right': '<path d="M7 17L17 7M8 7h9v9"/>',
  back: '<path d="M11 6l-6 6 6 6M5 12h14"/>',
  home: '<path d="M4 11l8-7 8 7"/><path d="M6.5 9.5V20h11V9.5"/><path d="M10 20v-5h4v5"/>',
  briefcase: '<rect x="3" y="7.5" width="18" height="12.5" rx="2"/><path d="M8.5 7.5V6a2 2 0 012-2h3a2 2 0 012 2v1.5M3 12.5h18"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.4 2.5 14.6 0 17M12 3.5c-2.5 2.4-2.5 14.6 0 17"/>',
  yuan: '<path d="M7 5l5 6 5-6M12 11v8M8.5 14h7M8.5 17h7"/>',
  'heart-swipe': '<rect x="8" y="4" width="12" height="15" rx="2.6"/><path d="M5 7.2v9.2A2.6 2.6 0 007.6 19H15"/>',
  'chev-down': '<path d="M6 10l6 6 6-6"/>',
  'chev-up': '<path d="M6 14l6-6 6 6"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  'heart-broken': '<path d="M12 20.5s-7.5-4.6-7.5-10.1A4.4 4.4 0 0112 7.3a4.4 4.4 0 017.5 3.1c0 5.5-7.5 10.1-7.5 10.1z"/><path d="M4 4l16 16"/>',
  camera: '<path d="M3 8a2 2 0 012-2h2l2-2h6l2 2h2a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V8z"/><circle cx="12" cy="13" r="3.5"/>',
  heart: '<path d="M12 20.5s-7.5-4.6-7.5-10.1A4.4 4.4 0 0112 7.3a4.4 4.4 0 017.5 3.1c0 5.5-7.5 10.1-7.5 10.1z"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  'gender-male': '<circle cx="10.2" cy="13.8" r="4.2"/><path d="M13.2 10.8l5.2-5.2M14.8 5.6h3.6v3.6"/>',
  'gender-female': '<circle cx="12" cy="8" r="4.2"/><path d="M12 12.2V20M8.6 16.3h6.8"/>',
  'gender-non-binary': '<circle cx="11" cy="11.2" r="3.6"/><path d="M13.5 8.7l4.3-4.3M15.5 4.4h2.3v2.3M11 14.8v5M8.4 17.3h5.2"/>',
  edit: '<path d="M4 20h4l10-10-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
  sparkle: '<path d="M12 3l1.8 6.2L20 11l-6.2 1.8L12 19l-1.8-6.2L4 11l6.2-1.8L12 3z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  trash: '<path d="M4.5 7h15M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5"/>',
  bookmark: '<path d="M6 4h12v17l-6-4-6 4V4z"/>',
  eye: '<path d="M2.5 12s3.5-7 9.5-7 9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z"/><circle cx="12" cy="12" r="3"/>',
  'eye-off': '<path d="M4 4l16 16"/><path d="M9.5 6.2A10.6 10.6 0 0112 6c6 0 9.5 7 9.5 7a17 17 0 01-3.2 3.9"/><path d="M6.4 7.6A17 17 0 002.5 12s3.5 7 9.5 7c1.7 0 3.2-.4 4.5-1"/><path d="M10 10.2a2.7 2.7 0 003.8 3.8"/>',
};
const FILL = {
  'heart-filled': '<path d="M12 20.5s-7.5-4.6-7.5-10.1A4.4 4.4 0 0112 7.3a4.4 4.4 0 017.5 3.1c0 5.5-7.5 10.1-7.5 10.1z"/>',
  'bookmark-filled': '<path d="M6 4h12v17l-6-4-6 4V4z"/>',
};

function flowerBody(color) {
  const petal = 'M 50 50 C 49 42, 46.2 27, 45.2 17 C 44.6 12, 47 9.5, 50 9.5 C 53 9.5, 55.4 12, 54.8 17 C 53.8 27, 51 42, 50 50 Z';
  let g = '';
  for (let i = 0; i < 8; i++) g += `<path d="${petal}" fill="${color}" transform="rotate(${i * 45} 50 50)"/>`;
  return g;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
// Base64-encode a UTF-8 string (no btoa in mini program). SVG bodies are ASCII,
// but encode UTF-8 bytes to be safe.
function b64encode(str) {
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) { bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f)); }
    else { bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f)); }
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2];
    out += B64[b0 >> 2];
    out += B64[((b0 & 3) << 4) | (b1 === undefined ? 0 : b1 >> 4)];
    out += b1 === undefined ? '=' : B64[((b1 & 15) << 2) | (b2 === undefined ? 0 : b2 >> 6)];
    out += b2 === undefined ? '=' : B64[b2 & 63];
  }
  return out;
}

function build(name, color, strokeWidth) {
  let vb = '0 0 24 24';
  let inner;
  if (name === 'flower') {
    vb = '0 0 100 100';
    inner = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${flowerBody(color)}</svg>`;
  } else if (name === 'heart-stamp') {
    vb = '0 0 120 110';
    const path = 'M60 100 C 18 76, 6 50, 14 30 C 22 12, 46 8, 60 30 C 74 8, 98 12, 106 30 C 114 50, 102 76, 60 100 Z';
    inner = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}"><path d="${path}" fill="none" stroke="${color}" stroke-width="5" stroke-linejoin="round"/></svg>`;
  } else if (FILL[name]) {
    inner = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" fill="${color}" stroke="${color}" stroke-width="1.5" stroke-linejoin="round">${FILL[name]}</svg>`;
  } else {
    const body = (STROKE[name] || STROKE.info).replace(/@C/g, color);
    inner = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  }
  return 'data:image/svg+xml;base64,' + b64encode(inner);
}

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    name: { type: String, value: 'info' },
    size: { type: Number, value: 24 },
    color: { type: String, value: '#F2C12E' },
    strokeWidth: { type: Number, value: 1.5 },
  },
  data: { src: '' },
  observers: {
    'name,color,strokeWidth': function (name, color, sw) {
      this.setData({ src: build(name, color, sw) });
    },
  },
  lifetimes: {
    attached() {
      this.setData({ src: build(this.data.name, this.data.color, this.data.strokeWidth) });
    },
  },
});
