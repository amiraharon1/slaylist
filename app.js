/* Slaylist by STUDIO MIRI · © Amir Aharon */
(function () {
'use strict';

const APP_VERSION = '2.0.1';
// iOS 26 sometimes leaves the page shifted (visualViewport.offsetTop stays above 0), and the fixed
// tab bar then shows up in the middle of the screen. 2.0.0 made #app a full-screen fixed box, which
// on the iPhone left a gap under the tab bar, so 2.0.1 is back to page scrolling and nudges the page
// back into place instead, whenever the shift is seen with no keyboard open.
function toTop() { window.scrollTo(0, 0); }
function fixShift() {
  const vv = window.visualViewport; if (!vv) return;
  const typing = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
  if (!typing && vv.offsetTop > 0.5 && vv.scale <= 1.01) window.scrollTo(window.scrollX, window.scrollY);
}
if (window.visualViewport) { visualViewport.addEventListener('resize', () => setTimeout(fixShift, 80)); visualViewport.addEventListener('scroll', () => setTimeout(fixShift, 80)); }
document.addEventListener('focusout', () => setTimeout(fixShift, 120));
window.addEventListener('scrollend', fixShift);
const CONFIG = {
  appKey: '2rimehxmkocy6rd',
  redirect: 'https://amiraharon1.github.io/slaylist/',
  worker: 'https://slaylist.amiraharon.workers.dev'
};
const TYPES_HE = { sketch: 'סקיצה', rough: 'ראף', mix: 'מיקס', master: 'מאסטר' };
const TYPES_EN = { sketch: 'Demo', rough: 'Rough', mix: 'Mix', master: 'Master' };
// The artist's page in English (artists[].lang = 'en'): set from the manifest, only on pages outside the app.
let EN = false;
const tr = (he, en) => EN ? en : he;
let TYPES = TYPES_HE;
const TYPE_ORDER = ['sketch', 'rough', 'mix', 'master'];

/* ---------- helpers ---------- */
const $ = (s, r) => (r || document).querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};
const nowISO = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
function rid(n) { const a = new Uint8Array(n || 12); crypto.getRandomValues(a); return Array.from(a, b => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join(''); }
function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso), t = new Date();
  if (d.toDateString() === t.toDateString()) return tr('היום', 'Today');
  const y = new Date(t); y.setDate(t.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return tr('אתמול', 'Yesterday');
  return ddmmyy(iso);
}
// DD/MM/YY everywhere (except היום / אתמול).
function ddmmyy(iso) { const d = iso ? new Date(iso) : new Date(); return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getFullYear()).slice(2); }
// "5/12/26", "05.12.2026" → "2026-12-05" (null if not a real date).
function parseDMY(t) {
  const m = String(t || '').trim().match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})$/); if (!m) return null;
  const y = m[3].length === 2 ? 2000 + +m[3] : +m[3], mo = +m[2], d = +m[1];
  const dt = new Date(y, mo - 1, d); if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
}
const dateField = (attr, iso) => '<input class="in datein" type="text" inputmode="numeric" dir="ltr" ' + attr + ' value="' + ddmmyy(iso) + '" placeholder="DD/MM/YY" aria-label="תאריך הגרסה (DD/MM/YY)" autocomplete="off">';
// Checks a typed date; returns an ISO date, or null after telling the user what is wrong.
function readDateField(el, prevISO) {
  const day = parseDMY(el.value);
  if (!day) { toast('תאריך לא תקין. כתוב DD/MM/YY'); el.value = ddmmyy(prevISO); return null; }
  if (day > dayStr()) { toast('התאריך לא יכול להיות בעתיד'); el.value = ddmmyy(prevISO); return null; }
  const iso = dayToISO(day, prevISO); el.value = ddmmyy(iso); return iso;
}
function fmtTime(s) { if (!isFinite(s)) return '0:00'; s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
function initials(name) { const p = String(name || '').trim().split(/\s+/); return ((p[0] || '')[0] || '') + ((p[1] || '')[0] || ''); }
// "מיקס 2": type first, then its number within that type. tn comes from tnOf() (admin) or the manifest (artist page).
function verLabel(v) { if (v.private) return (TYPES[v.type] || '') + ' · פרטית'; if (v.priv) return TYPES[v.type] || ''; const t = v.tn != null ? v.tn : (L && v.id ? tnOf(v) : v.n); return (TYPES[v.type] || '') + ' ' + t; }
function fileName(title, v) { return (title + ' - ' + verLabel(v)).replace(/[\/\\:*?"<>|]/g, '').trim() + '.mp3'; }
function dayStr(iso) { const d = iso ? new Date(iso) : new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
// A date picked in a date field: keep the original time if the day did not change, otherwise noon that day.
function dayToISO(day, prevISO) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) return null;
  if (prevISO && dayStr(prevISO) === day) return prevISO;
  const p = day.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2], 12).toISOString().replace(/\.\d{3}Z$/, 'Z');
}
// Like Dropbox: 1 GB = 1024³ bytes, 1 TB = 1024⁴ (so a 2 TB plan shows as 2 TB).
// Round photo of the artist (from Instagram), or the initials when there is none.
function avatarHtml(a, cls) { return a.photo ? '<span class="av photo ' + (cls || '') + '"><img src="' + a.photo + '" alt=""></span>' : '<span class="av ' + (cls || '') + '">' + esc(initials(a.name)) + '</span>'; }
function fmtSize(b) {
  if (!isFinite(b) || b < 0) return '—';
  const T = 1024 ** 4, G = 1024 ** 3, M = 1024 ** 2, f = x => (Math.round(x * 10) / 10).toString();
  if (b >= T * 0.995) return f(b / T) + ' TB'; if (b >= G) return f(b / G) + ' GB'; return Math.max(1, Math.round(b / M)) + ' MB';
}
let toastTimer;
function toast(msg) {
  let t = $('.toast'); if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}
const IC = {
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  play: '<svg viewBox="0 0 16 16" aria-hidden="true"><polygon points="4,2.5 13.5,8 4,13.5" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  pause: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="2" width="3.5" height="12" rx="1" fill="currentColor"/><rect x="9.5" y="2" width="3.5" height="12" rx="1" fill="currentColor"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 13v7h14v-7"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v12M6 11l6 6 6-6M5 20h14"/></svg>',
  chev: '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
  note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6 7-6s7 2 7 6M17 11a3 3 0 1 0 0-6M22 21c0-3-2-5-5-5.5"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20V8M6 13l6-6 6 6M5 4h14"/></svg>',
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-label="פרטית" role="img"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  music: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>'
};

/* ---------- links: Dropbox shared link <-> code ---------- */
function linkToCode(url) {
  try {
    const u = new URL(url); const m = u.pathname.match(/\/scl\/fi\/([^/]+)\//); if (!m) return null;
    return [m[1], u.searchParams.get('rlkey'), u.searchParams.get('st')].filter(Boolean).join('~');
  } catch (e) { return null; }
}
function codeToUrl(code) {
  const p = code.split('~'); if (p.length < 2 || !/^[\w-]+$/.test(p.join(''))) return null;
  return 'https://dl.dropboxusercontent.com/scl/fi/' + p[0] + '/m.json?rlkey=' + p[1] + (p[2] ? '&st=' + p[2] : '');
}
function rawUrl(url) { const u = new URL(url); u.hostname = 'dl.dropboxusercontent.com'; u.searchParams.delete('dl'); return u.toString(); }
// Links go through the Cloudflare Worker, so WhatsApp shows the artist / song name. Old github.io/#code links keep working.
const pageLink = code => CONFIG.worker + '/a/' + code;
// Alternative link straight to GitHub, for people whose network blocks workers.dev (no song name in WhatsApp).
const altLink = code => CONFIG.redirect + '#' + code;
const ALT_MSG = 'הקישור החלופי הועתק';
const songPageLink = code => CONFIG.worker + '/s/' + code;
const verPageLink = code => CONFIG.worker + '/v/' + code;
const songLinkFor = (a, s) => a && a.code && !a.revoked ? pageLink(a.code) + '/' + s.id : null;

/* ---------- Mac app bridge ---------- */
const NATIVE = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.slaylist;
const post = m => { try { NATIVE.postMessage(m); } catch (e) {} };
let NATIVE_DATA = null;

/* ---------- sheets & share ---------- */
function openSheet(html, onClick) {
  const ov = $('#overlay');
  ov.innerHTML = '<div class="sheetbg" data-close="1"><div class="sheet" role="dialog" aria-modal="true">' + html + '</div></div>';
  const bg = ov.firstChild;
  bg.addEventListener('click', e => {
    if (e.target === bg) return closeSheet();
    const b = e.target.closest('[data-s]'); if (b && onClick) onClick(b.dataset.s, b, e);
  });
  const f = $('.sheet button, .sheet input, .sheet textarea', ov); if (f && f.tagName !== 'BUTTON') f.focus();
}
function closeSheet() { $('#overlay').innerHTML = ''; }
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
function menuHtml(items) {
  return '<div class="menu">' + items.map(i => '<button data-s="' + i[0] + '"' + (i[3] ? ' class="danger"' : '') + '>' + (i[2] || '') + esc(i[1]) + '</button>').join('') + '</div>';
}
async function copyText(t, msg) {
  if (NATIVE) { post({ action: 'copy', text: t }); toast(msg || tr('הקישור הועתק', 'Link copied')); return; }
  try { await navigator.clipboard.writeText(t); toast(msg || tr('הקישור הועתק', 'Link copied')); }
  catch (e) { openSheet('<h3>' + tr('העתק', 'Copy') + '</h3><input class="in" readonly value="' + esc(t) + '" onfocus="this.select()"><div style="height:10px"></div><button class="btn sec wide" data-s="x">' + tr('סגור', 'Close') + '</button>', () => closeSheet()); }
}
async function shareLink(url, text) {
  if (NATIVE) { post({ action: 'share', text: text ? text + '\n' + url : url }); return; }
  if (navigator.share) {
    try { await navigator.share(text ? { text: text + '\n' + url } : { url }); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  copyText(text ? text + '\n' + url : url);
}
const isTouch = () => /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
async function downloadMp3(url, name) {
  if (NATIVE) { post({ action: 'download', url, name }); toast(tr('יורד לתיקיית ההורדות', 'Downloading')); return; }
  toast(tr('מכין את הקובץ…', 'Preparing the file…'));
  let blob;
  try { const r = await fetch(url); if (!r.ok) throw 0; blob = await r.blob(); }
  catch (e) { toast(tr('ההורדה לא הצליחה', 'Download failed')); return; }
  const file = new File([blob], name, { type: 'audio/mpeg' });
  if (isTouch() && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; }
    catch (e) {
      if (e && e.name === 'AbortError') return;
      openSheet('<h3>' + esc(name) + '</h3><button class="btn pri wide" data-s="go">' + IC.share + tr('שתף את הקובץ', 'Share the file') + '</button>', async k => {
        if (k === 'go') { try { await navigator.share({ files: [file] }); } catch (x) {} closeSheet(); }
      });
      return;
    }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/* ---------- player ----------
   One <audio> per version that has started playing, kept loaded, so switching
   between versions of the same song is instant (A/B). Up to 4 per song. */
const POOL = new Map();           // key -> { el, group, used }
const POOL_MAX = 4;
let audio = new Audio();          // the element that is playing now
const P = { key: null, title: '', sub: '', group: null };
function poolEl(key, group) {
  let it = POOL.get(key);
  if (!it) {
    it = {};
    const el = new Audio(); el.preload = 'auto';
    el.addEventListener('timeupdate', () => { if (el === audio) tick(); });
    ['durationchange', 'loadedmetadata', 'progress', 'ended'].forEach(ev => el.addEventListener(ev, () => { noteDur(it.key, el); if (el === audio) tick(); }));
    ['play', 'pause', 'ended'].forEach(ev => el.addEventListener(ev, () => { if (el === audio) { renderPlayer(); rerenderPlaying(); } }));
    it.key = key; it.el = el; it.group = group; it.used = 0; it.src = null; POOL.set(key, it);
  }
  it.used = Date.now();
  return it;
}
function poolTrim(group, keep) {
  POOL.forEach((it, k) => { if (it.group !== group && k !== keep) { it.el.pause(); it.el.removeAttribute('src'); it.el.load(); POOL.delete(k); } });
  const same = Array.from(POOL.entries()).filter(e => e[1].group === group).sort((x, y) => y[1].used - x[1].used);
  same.slice(POOL_MAX).forEach(e => { if (e[0] === keep) return; e[1].el.pause(); e[1].el.removeAttribute('src'); e[1].el.load(); POOL.delete(e[0]); });
}
function seekWhenReady(el, t) {
  const go = () => { try { el.currentTime = Math.min(t, (el.duration || t + 1) - 0.25); } catch (e) {} };
  if (el.readyState >= 1) go(); else el.addEventListener('loadedmetadata', go, { once: true });
}
// prefetch: optional () => ({ key, getUrl }) for the version most likely to be compared next.
async function playItem(key, title, sub, getUrl, group, prefetch) {
  if (P.key === key) { audio.paused ? audio.play().catch(() => {}) : audio.pause(); return; }
  group = group || key;
  // Another version of the same song: continue from the same moment.
  const startAt = P.group === group && audio.currentTime > 0.5 ? audio.currentTime : 0;
  audio.pause();
  P.key = key; P.title = title; P.sub = sub; P.group = group;
  const it = poolEl(key, group); audio = it.el;
  poolTrim(group, key);
  renderPlayer(); rerenderPlaying();
  try {
    if (!it.src) { const url = await getUrl(); if (P.key !== key) return; it.src = url; it.el.src = url; }
    seekWhenReady(it.el, startAt);
    await it.el.play();
  } catch (e) { if (P.key === key && !(e && e.name === 'AbortError')) toast(tr('לא הצלחתי לנגן את הגרסה', "Couldn't play this version")); }
  if (prefetch) setTimeout(() => preload(prefetch(), group), 400);
}
async function preload(p, group) {
  if (!p || POOL.has(p.key)) return;
  try { const url = await p.getUrl(); if (P.group !== group || POOL.has(p.key)) return; const it = poolEl(p.key, group); it.used = 0; it.src = url; it.el.src = url; it.el.load(); poolTrim(group, P.key); } catch (e) {}
}
function renderPlayer() {
  const el = $('#player'); if (!P.key) { el.hidden = true; return; }
  el.hidden = false;
  // Like Demo God: title on top, a full-width bar with a big draggable knob underneath.
  el.innerHTML = '<div class="in2"><button class="ib fill pbig" id="pp" aria-label="' + (audio.paused ? tr('נגן', 'Play') : tr('השהה', 'Pause')) + '" style="color:var(--on)">' + (audio.paused ? IC.play : IC.pause) + '</button>' +
    '<div class="pcol"><div class="ptitle"><b>' + esc(P.title) + '</b><span class="small">' + esc(P.sub) + '</span></div>' +
    '<div class="prow"><div class="prog' + (wavePeaks() ? ' wave' : '') + '" id="prog" role="slider" aria-label="' + tr('מיקום בשיר', 'Position') + '" tabindex="0">' +
    (wavePeaks() ? '<canvas id="wcv"></canvas><span class="wline" id="wline"></span><span class="wtip" id="wtip"></span>' : '<i><b id="progb"></b></i><span class="knob" id="knob"></span>') +
    '</div><span class="time" id="ptime">0:00</span></div></div></div>';
  $('#pp').onclick = () => { audio.paused ? audio.play().catch(() => {}) : audio.pause(); };
  const prog = $('#prog');
  const frac = e => { const r = prog.getBoundingClientRect(); return Math.max(0, Math.min(1, (EN ? e.clientX - r.left : r.right - e.clientX) / r.width)); };
  prog.onpointerdown = e => {
    const d = curDur(); if (!d) return;
    e.preventDefault(); prog.setPointerCapture(e.pointerId); SCRUB = frac(e) * d; prog.classList.add('drag'); tick();
  };
  prog.onpointermove = e => { if (SCRUB == null) return; const d = curDur(); if (d) { SCRUB = frac(e) * d; tick(); } };
  const end = e => { if (SCRUB == null) return; const t = SCRUB; SCRUB = null; prog.classList.remove('drag'); try { audio.currentTime = t; } catch (x) {} tick(); };
  prog.onpointerup = end; prog.onpointercancel = end;
  prog.onkeydown = e => { const f = EN ? -5 : 5; if (e.key === 'ArrowLeft') audio.currentTime += f; if (e.key === 'ArrowRight') audio.currentTime -= f; };
  tick();
}
let SCRUB = null;
/* ---------- waveform (fix 41): Amir's player only ---------- */
const PEAK_N = 200, PEAK_CH = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
let ACTX = null;
function peaksFromBuffer(ab) {
  // An offline context does not touch the phone's audio session, so playback is never interrupted.
  const OC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  ACTX = ACTX || (OC ? new OC(1, 22050, 22050) : new (window.AudioContext || window.webkitAudioContext)());
  return new Promise((ok, no) => {
    const done = buf => {
      try {
        const chs = []; for (let c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
        // Like the iPhone: the average loudness (RMS) of each part, with the last 12 dB spread over the
        // full height, so quiet parts are clearly lower than the chorus even in a loud mix.
        const len = buf.length, step = len / PEAK_N, out = [];
        for (let i = 0; i < PEAK_N; i++) {
          const a = Math.floor(i * step), b = Math.min(len, Math.floor((i + 1) * step)); let sum = 0, cnt = 0;
          const stride = Math.max(1, Math.floor((b - a) / 4000));
          for (const ch of chs) for (let j = a; j < b; j += stride) { sum += ch[j] * ch[j]; cnt++; }
          out.push(Math.sqrt(sum / (cnt || 1)));
        }
        const mx = Math.max(...out) || 1;
        ok(out.map(x => { const db = 20 * Math.log10(Math.max(x / mx, 1e-4)); return PEAK_CH[Math.round(Math.max(0.04, Math.min(1, (db + 12) / 12)) * 63)]; }).join(''));
      } catch (e) { no(e); }
    };
    const pr = ACTX.decodeAudioData(ab, done, no); if (pr && pr.then) pr.then(() => {}, no);
  });
}
const peaksFromFile = async f => peaksFromBuffer(await f.arrayBuffer());
async function dbxDownloadBuf(path) {
  const r = await fetch('https://content.dropboxapi.com/2/files/download', { method: 'POST', headers: { Authorization: 'Bearer ' + await token(), 'Dropbox-API-Arg': argHeader({ path }) } });
  if (r.status === 401) { await token(true); return dbxDownloadBuf(path); }
  if (!r.ok) throw new Error('download ' + r.status);
  return r.arrayBuffer();
}
// The version behind the player, when it is Amir's player (artists don't see the waveform for now).
function playingVersion() { return P.key && P.key.startsWith('a:') && typeof L !== 'undefined' && L ? L.versions.find(x => x.id === P.key.slice(2)) : null; }
function wavePeaks() {
  const ok = x => typeof x === 'string' && x.length === PEAK_N && /^[\w-]+$/.test(x) ? x : null;
  if (document.body.classList.contains('viewer')) return ok(VWAVE[P.key]);   // artist's page: from the manifest (fix 44)
  const v = playingVersion(); return v ? ok(v.wave) : null;
}
const VWAVE = {};
function drawWave(cv, pk, frac) {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  const n = Math.max(40, Math.min(PEAK_N, Math.floor(w / 3))), bw = w / n;
  const cs = getComputedStyle(document.documentElement), on = cs.getPropertyValue('--acc').trim() || '#FF9A6B', off = '#6E4434';
  for (let i = 0; i < n; i++) {
    // bars are averaged from the stored peaks to fit the width; the start of the song is on the right
    const a = Math.floor(i * PEAK_N / n), b = Math.max(a + 1, Math.floor((i + 1) * PEAK_N / n)); let m = 0;
    for (let j = a; j < b; j++) m = Math.max(m, PEAK_CH.indexOf(pk[j]) / 63);
    const bh = Math.max(2, m * h), x = EN ? i * bw : w - (i + 1) * bw;
    g.fillStyle = (i + 0.5) / n <= frac ? on : off;
    const bwid = Math.max(1, bw * 0.62), r = Math.min(1.5, bwid / 2);
    const rx = x + (bw - bwid) / 2, ry = (h - bh) / 2;
    if (g.roundRect) { g.beginPath(); g.roundRect(rx, ry, bwid, bh, r); g.fill(); } else g.fillRect(rx, ry, bwid, bh);
  }
}
// Versions uploaded before 1.9.0 get their waveform the first time they play, or in the background on the Mac.
const PEAK_BUSY = new Set(); let PEAK_SAVE = null;
async function ensurePeaks(v) {
  if (!v || (typeof v.wave === 'string' && v.wave.length === PEAK_N) || PEAK_BUSY.has(v.id) || v.peaksFail >= 2) return false;
  PEAK_BUSY.add(v.id);
  try {
    const pk = await peaksFromBuffer(await dbxDownloadBuf(v.path));
    v.wave = pk; delete v.peaks; delete v.peaksFail; touch(v);
    queueWavePublish(v);
    if (!PEAK_SAVE) PEAK_SAVE = setTimeout(() => { PEAK_SAVE = null; save().catch(e => console.error(e)); }, 4000);
    if (P.key === 'a:' + v.id) renderPlayer();
    return true;
  } catch (e) { console.error(e); v.peaksFail = (v.peaksFail || 0) + 1; return false; }
  finally { PEAK_BUSY.delete(v.id); }
}
// A waveform worked out later goes onto the artists' pages too, in one publish after a quiet moment.
const WAVE_PUB = new Set(); let WAVE_PUB_T = null;
function queueWavePublish(v) {
  const s = songById(v.songId); if (!s || v.archived) return;
  artistIdsOf(s).forEach(id => WAVE_PUB.add(id));
  clearTimeout(WAVE_PUB_T); WAVE_PUB_T = setTimeout(flushWavePublish, 12000);
}
async function flushWavePublish() {
  if (PEAK_BUSY.size) { WAVE_PUB_T = setTimeout(flushWavePublish, 12000); return; }
  const ids = Array.from(WAVE_PUB); WAVE_PUB.clear();
  for (const id of ids) { try { await publishArtist(id); } catch (e) { console.error(e); WAVE_PUB.add(id); } }
}
async function fillMissingPeaks() {
  // One version at a time, newest first, with a pause between, so it never gets in the way.
  const list = L.versions.filter(v => !v.archived && !(typeof v.wave === 'string' && v.wave.length === PEAK_N)).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  for (const v of list) {
    if (document.visibilityState === 'hidden') { await sleep(20000); continue; }
    await ensurePeaks(v); await sleep(2500);
  }
}
// Real length of each version. iPhone Safari can report a too-short length right after a jump
// (it showed "0:18 / 0:18" on a 3:30 song), so we keep the longest length ever seen for it.
const DUR = (() => { try { return JSON.parse(localStorage.getItem('sl_dur') || '{}'); } catch (e) { return {}; } })();
function noteDur(key, el) {
  const d = el.duration; if (!key || !isFinite(d) || d <= 0) return;
  if (!(DUR[key] >= d - 0.5)) { DUR[key] = Math.round(d * 10) / 10; try { localStorage.setItem('sl_dur', JSON.stringify(DUR)); } catch (e) {} }
}
// The length to show, or 0 when it is not known yet (then only the elapsed time is shown).
function curDur() {
  const d = isFinite(audio.duration) ? audio.duration : 0, k = Math.max(d, DUR[P.key] || 0);
  if (!k) return 0;
  if (!audio.ended && k <= audio.currentTime + 0.75) return 0;   // the reported length is clearly wrong
  return k;
}
   // seconds under the finger while dragging the knob
function tick() {
  const t = $('#ptime'); if (!t) return;
  const d = curDur(), cur = SCRUB != null ? SCRUB : audio.currentTime;
  const pct = d ? Math.min(100, cur / d * 100) : 0;
  const cv = $('#wcv');
  if (cv) {
    drawWave(cv, wavePeaks(), pct / 100);
    const ln = $('#wline'), tip = $('#wtip');
    const side = EN ? 'left' : 'right';
    if (ln) ln.style[side] = pct + '%';
    if (tip) { tip.style[side] = pct + '%'; tip.textContent = fmtTime(cur); }
    t.textContent = fmtTime(cur) + (d ? ' / ' + fmtTime(d) : '');
    return;
  }
  const b = $('#progb'), k = $('#knob'); if (!b) return;
  b.style.width = pct + '%'; if (k) { k.style[EN ? 'left' : 'right'] = pct + '%'; k.hidden = !d; }
  t.textContent = fmtTime(cur) + (d ? ' / ' + fmtTime(d) : '');
}
function rerenderPlaying() {
  document.querySelectorAll('[data-pkey]').forEach(el => {
    const on = el.dataset.pkey === P.key;
    el.classList.toggle('playing', on);
    const b = $('[data-playbtn]', el);
    if (b) { const playing = on && !audio.paused; b.innerHTML = playing ? IC.pause : IC.play; b.setAttribute('aria-label', playing ? tr('השהה', 'Pause') : tr('נגן', 'Play')); }
  });
}

/* =====================================================================
   VIEWER (artist page, shared song, shared version)
   ===================================================================== */
let VM = null;
let FOCUS = null;
async function startViewer(hashText) {
  document.body.className = 'viewer';
  const parts = hashText.split('!'); const code = parts[0]; FOCUS = parts[1] || null;
  const url = codeToUrl(code);
  const app = $('#app');
  if (!url) return viewerGone();
  try {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw 0;
    VM = await r.json();
    if (!VM || !VM.kind) throw 0;
  } catch (e) { return viewerGone(); }
  document.title = (VM.kind === 'artist' ? VM.name : VM.title) + ' · Slaylist';
  if (VM.lang === 'en') { EN = true; TYPES = TYPES_EN; document.documentElement.lang = 'en'; document.documentElement.dir = 'ltr'; document.body.classList.add('en'); }
  renderViewer();
  app.addEventListener('click', viewerClick);
}
function viewerGone() {
  // The language isn't known here (the page is gone), so both.
  $('#app').innerHTML = '<div class="splash"><img src="icons/icon-192.png" alt=""><div style="font-size:20px;font-weight:700">הקישור הזה כבר לא פעיל</div><div class="sub">אפשר לבקש קישור חדש ממי ששלח לך</div>' +
    '<div dir="ltr" style="font-size:20px;font-weight:700;margin-top:18px">This link is no longer active</div><div class="sub" dir="ltr">Ask the sender for a new link</div></div>';
}
function vRow(v, title, opts) {
  const key = 'v:' + v.audio;
  if (v.wv) VWAVE[key] = v.wv;
  let h = '<div class="ver" data-pkey="' + esc(key) + '" data-v="' + esc(JSON.stringify({ a: v.audio, c: v.code || '', t: title, n: v.n, tn: v.tn, y: v.type })) + '">' +
    '<div class="row"><button class="ib round" data-playbtn aria-label="' + tr('נגן', 'Play') + '">' + IC.play + '</button>' +
    '<div class="grow"><div class="lbl">' + esc(verLabel(v)) + (opts.isNew ? ' <span class="chip gold newchip">' + tr('חדש', 'New') + '</span>' : '') + '</div><div class="meta">' + esc(fmtDate(v.date)) + '</div></div>' +
    (opts.menu ? '<button class="ib" data-vmenu aria-label="' + tr('שתף או הורד', 'Share or download') + '" style="border:1px solid var(--line)">' + IC.share + '</button>' : '') + '</div>';
  if (opts.notes && v.notes && v.notes.length) h += v.notes.map(n => '<div class="note"><b>' + esc(fmtDate(n.date)) + '</b>' + esc(n.text) + '</div>').join('');
  return h + '</div>';
}
function renderViewer() {
  const m = VM; let h = '<div class="wrap"><div class="head"><div class="top"><span class="brand" dir="ltr">Slaylist</span><span dir="ltr">' + esc(m.by || '') + '</span></div>';
  if (m.kind === 'artist') {
    const nv = m.songs.reduce((s, x) => s + x.versions.length, 0);
    const ph = m.photo && /^data:image\/jpeg;base64,[\w+/=]+$/.test(m.photo);
    // Photo and name on one row (photo on the right).
    h += '<div class="vhead">' + (ph ? '<div class="vav"><img src="' + m.photo + '" alt=""></div>' : '') + '<div class="grow"><h1>' + esc(m.name) + '</h1><div class="sub">' + m.songs.length + (m.songs.length === 1 ? tr(' שיר', ' song') : tr(' שירים', ' songs')) + ' · ' + nv + (nv === 1 ? tr(' גרסה', ' version') : tr(' גרסאות', ' versions')) + '</div></div></div></div>';
    if (!m.songs.length) h += '<div class="empty">' + tr('עוד אין כאן שירים', 'No songs here yet') + '</div>';
    let fi = FOCUS ? m.songs.findIndex(x => x.id === FOCUS) : -1;
    if (fi > 0) { const f = m.songs.splice(fi, 1)[0]; m.songs.unshift(f); fi = 0; }
    m.songs.forEach((s, i) => {
      const open = i === 0;
      h += '<section class="song' + (open ? ' open' : '') + '" data-song="' + i + '"><div class="row"><button class="songhead" data-toggle aria-expanded="' + open + '"><span class="t">' + esc(s.title) + IC.chev + '</span>' + (s.with && s.with.length ? '<span class="small">' + (EN ? 'with ' + esc(s.with.join(' & ')) : 'עם ' + esc(s.with.join(' ו'))) + '</span>' : '') + '</button>' +
        (s.code ? '<button class="ib" data-smenu="' + i + '" aria-label="' + tr('שתף שיר', 'Share song') + '">' + IC.share + '</button>' : '') + '</div><div class="versions">' +
        s.versions.map((v, j) => vRow(v, s.title, { menu: true, notes: true, isNew: fi === 0 && i === 0 && j === 0 })).join('') + '</div></section>';
    });
  } else {
    // Song page and single-version page: the artists' photos beside the title (fix 40).
    const phs = (Array.isArray(m.photos) ? m.photos : []).filter(x => typeof x === 'string' && /^data:image\/jpeg;base64,[\w+/=]+$/.test(x)).slice(0, 4);
    const av = phs.length ? '<div class="vavs' + (phs.length > 1 ? ' multi' : '') + '">' + phs.map(x => '<div class="vav"><img src="' + x + '" alt=""></div>').join('') + '</div>' : '';
    h += '<div class="vhead">' + av + '<div class="grow"><h1>' + esc(m.title) + '</h1>' + (m.artist ? '<div class="sub">' + esc(m.artist) + '</div>' : '') + '</div></div></div><div class="versions" style="display:flex">' +
      (m.kind === 'song' ? m.versions.map(v => vRow(v, m.title, {})).join('') : vRow(m, m.title, {})) + '</div>';
  }
  $('#app').innerHTML = h + '</div>';
  rerenderPlaying();
}
function viewerClick(e) {
  const t = e.target;
  const tog = t.closest('[data-toggle]');
  if (tog) { const s = tog.closest('.song'); s.classList.toggle('open'); tog.setAttribute('aria-expanded', s.classList.contains('open')); return; }
  const sm = t.closest('[data-smenu]');
  if (sm) {
    const s = VM.songs[+sm.dataset.smenu]; const link = songPageLink(s.code);
    openSheet('<h3>' + esc(s.title) + '</h3>' + menuHtml([['copy', tr('העתק קישור', 'Copy link'), IC.copy], ['send', tr('שלח קישור', 'Share link'), IC.share]]), k => {
      closeSheet(); if (k === 'copy') copyText(link); if (k === 'send') shareLink(link);
    });
    return;
  }
  const verEl = t.closest('.ver'); if (!verEl) return;
  const d = JSON.parse(verEl.dataset.v);
  const lbl = verLabel({ type: d.y, tn: d.tn, n: d.n });
  if (t.closest('[data-playbtn]')) {
    // Preload the neighbouring version of the same song, so the first A/B switch is instant too.
    const sib = Array.from(verEl.parentNode.querySelectorAll('.ver')); const i = sib.indexOf(verEl); const nb = sib[i + 1] || sib[i - 1];
    const nd = nb ? JSON.parse(nb.dataset.v) : null;
    playItem(verEl.dataset.pkey, d.t + ' · ' + lbl, VM.kind === 'artist' ? VM.name : (VM.artist || ''), async () => d.a, 'song:' + d.t, nd ? () => ({ key: nb.dataset.pkey, getUrl: async () => nd.a }) : null);
    return;
  }
  if (t.closest('[data-vmenu]')) {
    const items = []; const link = d.c ? verPageLink(d.c) : null;
    if (link) { items.push(['copy', tr('העתק קישור', 'Copy link'), IC.copy]); items.push(['send', tr('שלח קישור', 'Share link'), IC.share]); }
    items.push(['dl', tr('הורד MP3', 'Download MP3'), IC.down]);
    openSheet('<h3>' + esc(d.t + ' · ' + lbl) + '</h3>' + menuHtml(items), k => {
      closeSheet();
      if (k === 'copy') copyText(link); if (k === 'send') shareLink(link);
      if (k === 'dl') downloadMp3(d.a, fileName(d.t, { n: d.n, tn: d.tn, type: d.y }));
    });
  }
}

/* =====================================================================
   DROPBOX (admin)
   ===================================================================== */
const DBX = { token: null, exp: 0 };
function b64url(buf) { return btoa(String.fromCharCode.apply(null, new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
async function prepareLogin() {
  let v = store.get('sl_verifier'); if (!v) { v = rid(64); store.set('sl_verifier', v); }
  const ch = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
  return 'https://www.dropbox.com/oauth2/authorize?' + new URLSearchParams({ client_id: CONFIG.appKey, response_type: 'code', code_challenge: ch, code_challenge_method: 'S256', redirect_uri: CONFIG.redirect, token_access_type: 'offline' });
}
async function finishLogin(code) {
  const v = store.get('sl_verifier');
  const r = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams({ code, grant_type: 'authorization_code', client_id: CONFIG.appKey, redirect_uri: CONFIG.redirect, code_verifier: v || '' }) });
  const j = await r.json(); if (!r.ok || !j.access_token) throw new Error(j.error_description || 'login');
  store.set('sl_refresh', j.refresh_token); store.del('sl_verifier');
  DBX.token = j.access_token; DBX.exp = Date.now() + (j.expires_in - 120) * 1000;
}
async function token(force) {
  if (!force && DBX.token && Date.now() < DBX.exp) return DBX.token;
  const rt = store.get('sl_refresh'); if (!rt) throw new Error('nologin');
  const r = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: rt, client_id: CONFIG.appKey }) });
  const j = await r.json(); if (!r.ok) { if (r.status === 400) { store.del('sl_refresh'); } throw new Error('nologin'); }
  DBX.token = j.access_token; DBX.exp = Date.now() + (j.expires_in - 120) * 1000; return DBX.token;
}
/* ---------- second connections: Demo God and PROD BY (read-only) ----------
   Slaylist's own Dropbox app only sees Apps/Slaylist. To suggest songs and artists without the Mac,
   it connects once to each app's own Dropbox app and only reads its library.json. */
const LINKED_APPS = {
  demogod: { name: 'Demo God', key: 'bkn4oazyyjsfvdz' },
  prodby: { name: 'PROD BY', key: 'myf5a8dyvwchhz7' }
};
const LINK = { demogod: null, prodby: null, at: {} };   // mapped data per app, and when it was read
const LTOK = {};
async function prepareLink(app) {
  const v = rid(64); store.set('sl_lv_' + app, v);
  const ch = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
  return 'https://www.dropbox.com/oauth2/authorize?' + new URLSearchParams({ client_id: LINKED_APPS[app].key, response_type: 'code', code_challenge: ch, code_challenge_method: 'S256', redirect_uri: CONFIG.redirect, token_access_type: 'offline', state: 'link-' + app });
}
async function finishLink(app, code) {
  const r = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams({ code, grant_type: 'authorization_code', client_id: LINKED_APPS[app].key, redirect_uri: CONFIG.redirect, code_verifier: store.get('sl_lv_' + app) || '' }) });
  const j = await r.json(); if (!r.ok || !j.refresh_token) throw new Error(j.error_description || 'link');
  store.set('sl_rt_' + app, j.refresh_token); store.del('sl_lv_' + app);
  LTOK[app] = { t: j.access_token, exp: Date.now() + (j.expires_in - 120) * 1000 };
}
async function linkToken(app) {
  const c = LTOK[app]; if (c && Date.now() < c.exp) return c.t;
  const rt = store.get('sl_rt_' + app); if (!rt) return null;
  const r = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: rt, client_id: LINKED_APPS[app].key }) });
  const j = await r.json(); if (!r.ok) { if (r.status === 400) store.del('sl_rt_' + app); return null; }
  LTOK[app] = { t: j.access_token, exp: Date.now() + (j.expires_in - 120) * 1000 }; return j.access_token;
}
const baseName = p => String(p || '').split('/').pop();
const fileNamesOf = list => (list || []).map(v => v.filePath || v.syncPath || v.path || v.relativePath).filter(Boolean).map(baseName);
// Same shape the Mac app sends (see OtherApps.read in SlaylistApp.swift).
function mapLinked(app, lib) {
  if (app === 'demogod') return (lib.drafts || []).map(d => ({ id: d.id || '', title: d.title || '', artists: (d.sends || []).map(x => x.artist).filter(Boolean), files: fileNamesOf(d.versions), archived: !!d.isArchived }));
  return (lib.songs || []).map(x => ({ id: x.id || '', title: x.title || '', artists: (x.artists && x.artists.length ? x.artists : (x.artist ? [x.artist] : [])), status: x.status || 'inProduction', demoId: x.demoId || '', files: fileNamesOf(x.versions) }));
}
async function readLinked() {
  let changed = false;
  for (const app of Object.keys(LINKED_APPS)) {
    try {
      const t = await linkToken(app); if (!t) { if (LINK[app]) { LINK[app] = null; changed = true; } continue; }
      const r = await fetch('https://content.dropboxapi.com/2/files/download', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Dropbox-API-Arg': argHeader({ path: '/library.json' }) } });
      if (!r.ok) continue;
      LINK[app] = mapLinked(app, JSON.parse(await r.text())); LINK.at[app] = nowISO(); changed = true;
    } catch (e) { console.warn('link', app, e); }
  }
  if (changed) rebuildNative();
}
let NATIVE_LOCAL = null;   // what the Mac app read from its own disk
function rebuildNative() {
  const L1 = NATIVE_LOCAL || {};
  const demos = LINK.demogod || L1.demos, prodby = LINK.prodby || L1.prodby;
  NATIVE_DATA = demos || prodby ? { demos: demos || [], prodby: prodby || [] } : null;
  applyNative(); if (UI.tab === 'upload') refreshSuggest();
}
const argHeader = o => JSON.stringify(o).replace(/[\u007f-￿]/g, c => '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4));
// Dropbox sometimes refuses for a moment when many files are written quickly: wait and try again.
const isBusy = (status, j) => status === 429 || /too_many_(write_operations|requests)/.test((j && j.error_summary) || '');
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function api(ep, body, retry, tries = 0) {
  const r = await fetch('https://api.dropboxapi.com/2/' + ep, { method: 'POST', headers: { Authorization: 'Bearer ' + await token(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (r.status === 401 && !retry) { await token(true); return api(ep, body, true); }
  const txt = await r.text(); let j; try { j = JSON.parse(txt); } catch (e) { j = { error_summary: txt }; }
  if (!r.ok && isBusy(r.status, j) && tries < 5) { await sleep(1000 * (tries + 1)); return api(ep, body, retry, tries + 1); }
  if (!r.ok) { const e = new Error(j.error_summary || ('http ' + r.status)); e.dbx = j; e.status = r.status; throw e; }
  return j;
}
async function dbxDownload(path) {
  const r = await fetch('https://content.dropboxapi.com/2/files/download', { method: 'POST', headers: { Authorization: 'Bearer ' + await token(), 'Dropbox-API-Arg': argHeader({ path }) } });
  if (r.status === 409) return null;
  if (r.status === 401) { await token(true); return dbxDownload(path); }
  if (!r.ok) throw new Error('download ' + r.status);
  const meta = JSON.parse(r.headers.get('Dropbox-API-Result') || '{}');
  return { text: await r.text(), rev: meta.rev };
}
async function dbxUpload(path, data, mode, onProgress) {
  for (let tries = 0; ; tries++) {
    try { return await dbxUpload1(path, data, mode, onProgress); }
    catch (e) { if (tries < 5 && isBusy(e.status, e.dbx)) { await sleep(1000 * (tries + 1)); continue; } throw e; }
  }
}
function dbxUpload1(path, data, mode, onProgress) {
  return token().then(tk => new Promise((res, rej) => {
    const x = new XMLHttpRequest();
    x.open('POST', 'https://content.dropboxapi.com/2/files/upload');
    x.setRequestHeader('Authorization', 'Bearer ' + tk);
    x.setRequestHeader('Content-Type', 'application/octet-stream');
    x.setRequestHeader('Dropbox-API-Arg', argHeader({ path, mode: mode || 'overwrite', autorename: false, mute: true }));
    if (onProgress) x.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch (e) {} if (x.status === 200) res(j); else { const e = new Error(j.error_summary || ('upload ' + x.status)); e.status = x.status; e.dbx = j; rej(e); } };
    x.onerror = () => rej(new Error('network'));
    x.send(data);
  }));
}
async function makeLink(path) {
  try { return (await api('sharing/create_shared_link_with_settings', { path, settings: { audience: 'public', access: 'viewer' } })).url; }
  catch (e) {
    const err = e.dbx && e.dbx.error;
    if (err && err['.tag'] === 'shared_link_already_exists') {
      const md = err.shared_link_already_exists && err.shared_link_already_exists.metadata;
      if (md && md.url) return md.url;
      const l = await api('sharing/list_shared_links', { path, direct_only: true });
      if (l.links && l.links.length) return l.links[0].url;
    }
    if (err && err['.tag'] === 'settings_error') return (await api('sharing/create_shared_link_with_settings', { path })).url;
    throw e;
  }
}
async function revokeLink(url) { if (!url) return; try { await api('sharing/revoke_shared_link', { url }); } catch (e) { /* already gone */ } }
async function delPath(path) { try { await api('files/delete_v2', { path }); } catch (e) {} }
// Temporary links last 4 hours; reuse them so the browser can keep what it already loaded.
const TL = {};
async function tempLink(path) {
  const c = TL[path]; if (c && c.exp > Date.now()) return c.url;
  const url = (await api('files/get_temporary_link', { path })).link; TL[path] = { url, exp: Date.now() + 3.5 * 3600e3 }; return url;
}
// Dropbox is full: say so plainly instead of a generic failure.
const isSpaceErr = e => /insufficient_space/.test((e && (e.message || '')) + ' ' + JSON.stringify((e && e.dbx) || {}));
const SPACE_MSG = 'נגמר המקום ב-Dropbox. פנה מקום ונסה שוב';
let SPACE = null;   // { used, alloc }
async function fetchSpace() {
  try { const j = await api('users/get_space_usage', null); SPACE = { used: j.used, alloc: (j.allocation && j.allocation.allocated) || 0 }; }
  catch (e) { SPACE = null; }
  document.querySelectorAll('#space').forEach(m => { m.outerHTML = spaceLine(); });
}
function spaceLine() {
  const mine = L ? L.versions.reduce((t, v) => t + (v.size || 0), 0) : 0;
  const line = (k, v, of) => '<div>' + k + ': <bdi dir="ltr">' + v + '</bdi>' + (of ? ' מתוך <bdi dir="ltr">' + of + '</bdi>' : '') + '</div>';
  if (!SPACE || !SPACE.alloc) return '<div id="space" class="space">' + line('תיקיית Slaylist', fmtSize(mine)) + '</div>';
  const free = Math.max(0, SPACE.alloc - SPACE.used); const low = free / SPACE.alloc < 0.05;
  return '<div id="space" class="space' + (low ? ' low' : '') + '">' + line('תיקיית Slaylist', fmtSize(mine)) + line('נשאר ב-Dropbox', fmtSize(free), fmtSize(SPACE.alloc)) + (low ? '<div>כמעט נגמר המקום ב-Dropbox</div>' : '') + '</div>';
}

/* =====================================================================
   LIBRARY  (/library.json in Apps/Slaylist)
   ===================================================================== */
const LIB_PATH = '/library.json';
let L = null, REV = null;
const emptyLib = () => ({ format: 'slaylist', formatVersion: 1, artists: [], songs: [], versions: [], deleted: {} });
function cleanDeleted(lib) { const lim = Date.now() - 90 * 864e5; Object.keys(lib.deleted || {}).forEach(k => { if (Date.parse(lib.deleted[k]) < lim) delete lib.deleted[k]; }); }
function merge(mine, theirs) {
  const out = emptyLib(); out.deleted = Object.assign({}, theirs.deleted, mine.deleted);
  Object.keys(theirs).forEach(k => { if (!(k in out)) out[k] = theirs[k]; });
  ['artists', 'songs', 'versions'].forEach(c => {
    const map = {};
    (theirs[c] || []).forEach(r => { map[r.id] = r; });
    (mine[c] || []).forEach(r => { const o = map[r.id]; if (!o || (r.updatedAt || '') >= (o.updatedAt || '')) map[r.id] = r; });
    out[c] = Object.values(map).filter(r => !out.deleted[r.id]);
  });
  return out;
}
async function loadLib() {
  const d = await dbxDownload(LIB_PATH);
  if (!d) { L = emptyLib(); REV = null; return; }
  L = Object.assign(emptyLib(), JSON.parse(d.text)); REV = d.rev;
}
let saveChain = Promise.resolve();
function save() { saveChain = saveChain.then(doSave, doSave); return saveChain; }
async function doSave() {
  setSaving(true);
  try {
    cleanDeleted(L);
    for (let i = 0; i < 4; i++) {
      try {
        const res = await dbxUpload(LIB_PATH, JSON.stringify(L, null, 1), REV ? { '.tag': 'update', update: REV } : { '.tag': 'add' });
        REV = res.rev; return;
      } catch (e) {
        if (e.status === 409) { const d = await dbxDownload(LIB_PATH); if (d) { L = merge(L, Object.assign(emptyLib(), JSON.parse(d.text))); REV = d.rev; } continue; }
        throw e;
      }
    }
    throw new Error('conflict');
  } catch (e) { toast(isSpaceErr(e) ? SPACE_MSG : 'השמירה ב-Dropbox לא הצליחה'); throw e; }
  finally { setSaving(false); }
}
function setSaving(on) { let s = $('.saving'); if (!s) { s = document.createElement('div'); s.className = 'saving'; document.body.appendChild(s); } s.textContent = on ? 'שומר…' : ''; }
const touch = r => { r.updatedAt = nowISO(); return r; };
const artistById = id => L.artists.find(a => a.id === id);
const songById = id => L.songs.find(s => s.id === id);
const artistIdsOf = s => (s.artistIds && s.artistIds.length) ? s.artistIds : (s.artistId ? [s.artistId] : []);
const setArtists = (s, ids) => { s.artistIds = Array.from(new Set(ids)); s.artistId = s.artistIds[0]; };
const artistNamesOf = s => artistIdsOf(s).map(id => (artistById(id) || {}).name).filter(Boolean);
const joinNames = ns => ns.length < 2 ? (ns[0] || '') : ns.slice(0, -1).join(', ') + ' ו' + ns[ns.length - 1];
const songsOf = aid => L.songs.filter(s => artistIdsOf(s).includes(aid));
// Newest first, by the version's own date (the file's date), then by upload order.
const byDate = (a, b) => (b.date || '').localeCompare(a.date || '') || b.n - a.n;
const allVersionsOf = sid => L.versions.filter(v => v.songId === sid).sort(byDate);
const versionsOf = sid => allVersionsOf(sid).filter(v => !v.archived);
const archivedOf = sid => allVersionsOf(sid).filter(v => v.archived);
// Number within its type: סקיצה 1, סקיצה 2, מיקס 1… Archived versions keep their number.
function tnOf(v) {
  if (v.private) return null;   // private versions are not counted, so the artist sees no gaps
  let k = 0;
  for (const x of L.versions) if (x.songId === v.songId && x.type === v.type && !x.private && byDate(x, v) >= 0) k++;
  return k;
}
// What the next upload of this type, on this date, will be called.
function nextTn(songId, type, date) { return L.versions.filter(x => x.songId === songId && x.type === type && !x.private && (x.date || '') <= date).length + 1; }
const stageOf = s => s.stage === 'production' ? 'production' : 'sketch';
// A song's date = the date of its newest (non-archived) version, not when it was uploaded.
// Amir's own lists count private versions too (a new private sketch moves the artist up);
// the artist's page does not (withPrivate = false), so nothing jumps there for a version they can't see.
const songUpdated = (s, withPrivate = true) => versionsOf(s.id).filter(v => withPrivate || !v.private).reduce((m, v) => (v.date || '') > m ? v.date : m, '') || s.createdAt || '';
const sortedSongs = (aid, withPrivate = true) => songsOf(aid).sort((a, b) => songUpdated(b, withPrivate).localeCompare(songUpdated(a, withPrivate)));
const artistUpdated = a => songsOf(a.id).reduce((m, s) => { const u = songUpdated(s); return u > m ? u : m; }, a.createdAt || '');
function markDeleted(id) { L.deleted[id] = nowISO(); }

/* ---------- publishing manifests ---------- */
function hashStr(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) | 0; return String(h); }
async function writeManifest(rec, obj) {
  if (!rec.mpath) rec.mpath = '/public/' + rid(14) + '/m.json';
  const txt = JSON.stringify(obj); const h = hashStr(txt);
  if (rec.mhash !== h || !rec.mlink) { await dbxUpload(rec.mpath, txt, 'overwrite'); rec.mhash = h; }
  if (!rec.mlink) { rec.mlink = await makeLink(rec.mpath); rec.code = linkToCode(rec.mlink); touch(rec); }
}
async function publishArtist(aid) {
  const a = artistById(aid); if (!a || a.revoked) return;
  const songsOut = [];
  for (const s of sortedSongs(aid, false)) {
    const vs = versionsOf(s.id); const vOut = [];
    for (const v of vs) {
      if (v.private) continue;   // only Amir sees private versions
      if (!v.alink) { v.alink = await makeLink(v.path); v.audio = rawUrl(v.alink); touch(v); }
      const tn = tnOf(v);
      if (!s.noShare) await writeManifest(v, Object.assign({ kind: 'version', by: BY(), title: s.title, artist: joinNames(artistNamesOf(s)), n: v.n, tn, type: v.type, date: v.date, audio: audioOut(v) }, waveOf(v), photosOf(s), langOf(s)));
      vOut.push(Object.assign({ n: v.n, tn, type: v.type, date: v.date, audio: audioOut(v), code: s.noShare ? undefined : v.code, notes: (v.notes || []).map(n => ({ date: n.date, text: n.text })) }, waveOf(v)));
    }
    if (!vOut.length) continue;   // every version archived: the song is hidden from the artist
    if (!s.noShare) await writeManifest(s, Object.assign({ kind: 'song', by: BY(), title: s.title, artist: joinNames(artistNamesOf(s)), versions: vOut.map(x => Object.assign({ n: x.n, tn: x.tn, type: x.type, date: x.date, audio: x.audio }, x.wv ? { wv: x.wv } : {})) }, photosOf(s), langOf(s)));
    const others = artistNamesOf(s).filter(n => n !== a.name);
    songsOut.push(Object.assign({ id: s.id, title: s.title, code: s.noShare ? undefined : s.code, versions: vOut }, others.length ? { with: others } : {}));
  }
  await writeManifest(a, Object.assign({ kind: 'artist', by: BY(), name: a.name, songs: songsOut }, a.photo ? { photo: a.photo } : {}, a.lang === 'en' ? { lang: 'en' } : {}));
  await save();
}
const BY = () => (L && L.producer) || '';
// The photos of the song's artists, in their order, only those that have one.
// Page language (fix 43): an artist's own page in their language; a song or version page in English if any of its artists is.
const langOf = s => artistIdsOf(s).map(artistById).some(a => a && a.lang === 'en') ? { lang: 'en' } : {};
const waveOf = v => typeof v.wave === 'string' && v.wave.length === PEAK_N ? { wv: v.wave } : {};
function photosOf(s) { const ph = artistIdsOf(s).map(artistById).filter(a => a && a.photo).map(a => a.photo); return ph.length ? { photos: ph } : {}; }
async function publishWithStatus(aids, msg) {
  setSaving(true);
  const failed = []; let space = false;
  try {
    for (const id of [].concat(aids)) {
      try { await publishArtist(id); }
      catch (e) { console.error(e); if (isSpaceErr(e)) space = true; const a = artistById(id); failed.push(a ? a.name : id); }
    }
    // Keep the links that publishing created, so the same links are used next time.
    try { await save(); } catch (e) { console.error(e); }
    if (space) toast(SPACE_MSG);
    else if (failed.length) toast('לא הצלחתי לעדכן את העמוד של ' + joinNames(failed) + '. נסה שוב');
    else if (msg) toast(msg);
  } finally { setSaving(false); }
}
async function revokeRecord(rec) { await revokeLink(rec.mlink); rec.mlink = null; rec.code = null; rec.mhash = null; touch(rec); }
async function revokeAll(a) {
  await revokeRecord(a);
  const others = new Set();
  for (const s of songsOf(a.id)) {
    artistIdsOf(s).forEach(id => { if (id !== a.id) others.add(id); });
    await revokeRecord(s); for (const v of allVersionsOf(s.id)) { await revokeRecord(v); await revokeLink(v.alink); v.alink = null; v.audio = null; }
  }
  a.revoked = true; touch(a); await save();
  // Duets stay open for the other artist, with new links.
  for (const id of others) await publishArtist(id);
}

// A private version gets its own link only when Amir shares it. Its page shows the type without a number.
async function privateLink(v) {
  const s = songById(v.songId); setSaving(true);
  try {
    if (!v.alink) { v.alink = await makeLink(v.path); v.audio = rawUrl(v.alink); touch(v); }
    await writeManifest(v, Object.assign({ kind: 'version', by: BY(), title: s.title, artist: joinNames(artistNamesOf(s)), n: '', priv: true, type: v.type, date: v.date, audio: audioOut(v) }, waveOf(v), photosOf(s), langOf(s)));
    await save(); return v.code;
  } finally { setSaving(false); }
}
async function verCode(v) { return v.private ? await privateLink(v) : v.code; }

/* ---------- artist photo from Instagram (through the Worker) ---------- */
const igHandle = t => { const m = String(t || '').trim().match(/(?:instagram\.com\/)?@?([A-Za-z0-9._]{1,30})\/?(?:\?.*)?$/); return m ? m[1].toLowerCase() : ''; };
// Any image → a small round-ready square JPEG, kept in the library so it never breaks later.
async function squareJpeg(blob, size) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const s = Math.min(img.naturalWidth, img.naturalHeight); const c = document.createElement('canvas'); c.width = c.height = size;
    c.getContext('2d').drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
    return c.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}
// Instagram blocks servers (the Worker), but usually not a home connection, so the Mac app fetches the photo.
const IG_WAIT = {};
window.slaylistIgResult = (id, b64) => { const f = IG_WAIT[id]; if (f) { delete IG_WAIT[id]; f(b64); } };
function nativeIg(handle) {
  return new Promise(ok => { const id = rid(8); IG_WAIT[id] = ok; post({ action: 'igPhoto', handle, id }); setTimeout(() => { if (IG_WAIT[id]) { delete IG_WAIT[id]; ok(null); } }, 20000); });
}
async function igBlob(handle) {
  if (NATIVE) {
    const b64 = await nativeIg(handle); if (!b64) return null;
    const bin = atob(b64); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8]);
  }
  try { const r = await fetch(CONFIG.worker + '/ig/' + encodeURIComponent(handle)); return r.ok ? await r.blob() : null; } catch (e) { return null; }
}
async function fetchIgPhoto(a, handle, quiet) {
  if (!quiet) setSaving(true);
  let photo = null;
  try { const b = await igBlob(handle); if (b) photo = await squareJpeg(b, 192); } catch (e) {}
  if (!quiet) setSaving(false);
  a.ig = handle;
  if (photo) { a.photo = photo; touch(a); await save(); await publishWithStatus(a.id, quiet ? null : 'התמונה עודכנה'); render(); return true; }
  touch(a); await save();
  if (quiet) return false;
  if (!NATIVE) toast('נשמר. התמונה תיכנס בפעם הבאה שתפתח את Slaylist במק');
  else photoFailed(a);
  render(); return false;
}
// Search Instagram by the artist's name (Mac only: Instagram blocks servers) and pick the right account.
const IGS_WAIT = {};
window.slaylistIgSearchResult = (id, res) => { const f = IGS_WAIT[id]; if (f) { delete IGS_WAIT[id]; f(res || []); } };
function nativeIgSearch(q) {
  return new Promise(ok => { const id = rid(8); IGS_WAIT[id] = ok; post({ action: 'igSearch', query: q, id }); setTimeout(() => { if (IGS_WAIT[id]) { delete IGS_WAIT[id]; ok([]); } }, 25000); });
}
// One artist at a time: candidates with photo, username, full name and a ✓ for verified accounts.
async function igFinder(list, i) {
  i = i || 0;
  if (i >= list.length) { closeSheet(); toast('סיימנו'); render(); return; }
  const a = list[i];
  const head = '<h3>' + esc(a.name) + ' <span class="small">(' + (i + 1) + ' מתוך ' + list.length + ')</span></h3>';
  openSheet(head + '<div class="empty" style="padding:24px">מחפש באינסטגרם…</div>', () => {});
  const res = await nativeIgSearch(a.name);
  const rows = res.map((r, k) => '<button class="igc" data-s="pick:' + k + '">' + (r.p ? '<img src="data:image/jpeg;base64,' + r.p + '" alt="">' : '<span class="av">?</span>') +
    '<span class="grow"><b dir="ltr">@' + esc(r.u) + (r.v ? ' <span class="ver" title="מאומת">✓</span>' : '') + '</b><span class="small" style="display:block">' + esc(r.n) + '</span></span></button>').join('');
  openSheet(head + (rows ? '<p class="sub" style="margin:0 4px 10px">מי מאלה?</p>' + rows : '<div class="empty" style="padding:20px">לא נמצאו חשבונות. אפשר להקליד שם משתמש.</div>') +
    menuHtml([['type', 'הקלד שם משתמש'], ['skip', i + 1 < list.length ? 'דלג' : 'סיום']]), async k => {
      if (k.startsWith('pick:')) { const r = res[+k.slice(5)]; openSheet(head + '<div class="empty" style="padding:24px">מביא את התמונה…</div>', () => {}); if (!(await fetchIgPhoto(a, r.u.toLowerCase(), true)) && r.p) await setPhotoB64(a, r.u, r.p); return igFinder(list, i + 1); }
      if (k === 'type') { closeSheet(); askText('שם משתמש באינסטגרם', '', '@username', async t => { const h = igHandle(t); if (h) await fetchIgPhoto(a, h); igFinder(list, i + 1); }); return; }
      if (k === 'skip') igFinder(list, i + 1);
    });
}
// Fallback when the full photo can't be fetched: use the small search photo.
async function setPhotoB64(a, user, b64) {
  try { const bin = atob(b64); const u8 = new Uint8Array(bin.length); for (let j = 0; j < bin.length; j++) u8[j] = bin.charCodeAt(j);
    a.photo = await squareJpeg(new Blob([u8]), 192); a.ig = user.toLowerCase(); touch(a); await save(); await publishWithStatus(a.id); return true; } catch (e) { return false; }
}
function findIgPhotos(only) {
  if (!NATIVE) { toast('החיפוש באינסטגרם עובד באפליקציית המק'); return; }
  const list = only ? [only] : L.artists.filter(a => !a.photo && !a.archived);
  if (!list.length) { toast('לכל האמנים כבר יש תמונה'); return; }
  igFinder(list, 0);
}
// Refresh photos: fetch each artist's Instagram photo again and replace it only if it really changed.
// Compared on a tiny grey thumbnail, so a re-compressed copy of the same photo doesn't count as new.
async function imgSig(src) {
  const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  const c = document.createElement('canvas'); c.width = c.height = 16; const g = c.getContext('2d'); g.drawImage(img, 0, 0, 16, 16);
  const d = g.getImageData(0, 0, 16, 16).data, out = []; for (let i = 0; i < d.length; i += 4) out.push((d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10); return out;
}
async function samePhoto(a, b) {
  if (!a || !b) return false; if (a === b) return true;
  try { const x = await imgSig(a), y = await imgSig(b); let t = 0; for (let i = 0; i < x.length; i++) t += Math.abs(x[i] - y[i]); return t / x.length < 8; } catch (e) { return false; }
}
async function refreshPhotos() {
  if (!NATIVE) { toast('רענון התמונות עובד באפליקציית המק'); return; }
  const list = L.artists.filter(a => a.ig && !a.archived); if (!list.length) { toast('אין אמנים עם שם משתמש באינסטגרם'); return; }
  setSaving(true); let changed = [], failed = 0;
  for (const a of list) {
    try {
      const b = await igBlob(a.ig); if (!b) { failed++; continue; }
      const jpg = await squareJpeg(b, 192);
      if (!(await samePhoto(jpg, a.photo))) { a.photo = jpg; touch(a); changed.push(a.id); }
    } catch (e) { failed++; }
  }
  setSaving(false);
  if (changed.length) { await save(); await publishWithStatus(changed); render(); }
  toast((changed.length ? (changed.length === 1 ? 'עודכנה תמונה אחת' : 'עודכנו ' + changed.length + ' תמונות') : 'כל התמונות עדכניות') + (failed ? ' · לא הצלחתי לבדוק ' + failed + (failed === 1 ? ' אמן' : ' אמנים') : ''));
}
// On the Mac: bring in photos for artists that got a username on the iPhone.
async function fillMissingPhotos() {
  if (!NATIVE) return;
  for (const a of L.artists) if (a.ig && !a.photo) await fetchIgPhoto(a, a.ig, true);
}
function pickPhoto(a) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = async () => { const f = inp.files && inp.files[0]; if (!f) return; try { a.photo = await squareJpeg(f, 192); touch(a); await save(); await publishWithStatus(a.id, 'התמונה עודכנה'); render(); } catch (e) { toast('לא הצלחתי לקרוא את התמונה'); } };
  inp.click();
}
function askInstagram(a) {
  askText('שם משתמש באינסטגרם', a.ig ? '@' + a.ig : '', '@username', async t => { const h = igHandle(t); if (!h) { toast('שם המשתמש לא תקין'); return; } await fetchIgPhoto(a, h); }, 'התמונה של ' + a.name + ' תופיע אצלך ובעמוד שלו. אפשר גם להדביק קישור לפרופיל.');
}

/* ---------- replace a version's file ---------- */
// The audio link the artist gets. After a file is replaced, r=… makes browsers fetch the new file
// instead of a cached copy; the shared link itself stays the same.
const audioOut = v => v.audio && v.rv ? v.audio + (v.audio.includes('?') ? '&' : '?') + 'r=' + v.rv : v.audio;
function askReplace(v, file) {
  const s = songById(v.songId);
  const go = f => confirmSheet('להחליף את הקובץ של ' + s.title + ' · ' + verLabel(v) + '?', 'הקובץ החדש: ' + f.name + '. הקישורים, ההערות והתאריך נשארים. מי שיש לו קישור ישמע את הקובץ החדש.', 'החלף קובץ', () => replaceFile(v, f));
  if (file) return go(file);
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'audio/mpeg,.mp3';
  inp.onchange = () => { const f = inp.files && inp.files[0]; if (f) go(f); };
  inp.click();
}
async function replaceFile(v, file) {
  if (!/\.mp3$/i.test(file.name) && file.type !== 'audio/mpeg') { toast('רק קובץ MP3'); return; }
  const s = songById(v.songId);
  openSheet('<h3>מחליף את הקובץ…</h3><div class="progress"><b id="rbar" style="width:0%"></b></div><div class="small" id="rpct" style="text-align:center;margin-top:8px">0%</div>', () => {});
  try {
    // Same path, overwrite: the file keeps its Dropbox id, so every shared link keeps working.
    await dbxUpload(v.path, file, 'overwrite', p => { const b = $('#rbar'), t = $('#rpct'); if (b) b.style.width = Math.round(p * 100) + '%'; if (t) t.textContent = Math.round(p * 100) + '%'; });
  } catch (e) { closeSheet(); toast(isSpaceErr(e) ? SPACE_MSG : 'ההחלפה לא הצליחה. הקובץ הקודם נשאר'); return; }
  v.size = file.size; v.origName = file.name; v.replacedAt = nowISO(); v.rv = Date.now().toString(36);
  delete v.peaks; delete v.wave; delete v.peaksFail; try { v.wave = await peaksFromFile(file); } catch (e) { console.error(e); }
  touch(v);
  delete TL[v.path]; delete DUR['a:' + v.id];
  const it = POOL.get('a:' + v.id); if (it) { if (P.key === 'a:' + v.id) { audio.pause(); P.key = null; renderPlayer(); } it.el.removeAttribute('src'); POOL.delete('a:' + v.id); }
  closeSheet();
  await save();
  if (v.private) { if (v.code) try { await privateLink(v); } catch (e) {} }
  else await publishWithStatus(artistIdsOf(s));
  fetchSpace(); toast('הקובץ הוחלף. הקישורים לא השתנו'); render();
}

/* ---------- private versions ---------- */
// Private: only Amir sees it (not the artist, no links) and it is not counted in the numbering.
async function setPrivate(vs, on) {
  const aids = new Set();
  for (const v of vs) {
    if (!!v.private === on) continue;
    // A link already sent keeps working; the version just leaves the artist page and the numbering.
    if (on) v.private = true; else delete v.private;
    touch(v); const s = songById(v.songId); if (s) artistIdsOf(s).forEach(id => aids.add(id));
  }
  await save(); await publishWithStatus(Array.from(aids), on ? (vs.length > 1 ? vs.length + ' גרסאות הוסתרו מהאמן' : 'הגרסה פרטית עכשיו') : (vs.length > 1 ? vs.length + ' גרסאות גלויות לאמן' : 'הגרסה גלויה לאמן עכשיו'));
}

/* ---------- archive / delete versions ---------- */
// Archived: hidden from the artist and its links stop working; the file stays in Dropbox.
async function archiveVersions(vs, on) {
  const aids = new Set();
  for (const v of vs) {
    if (!!v.archived === on) continue;
    if (on) { await revokeRecord(v); await revokeLink(v.alink); v.alink = null; v.audio = null; }
    v.archived = on; touch(v); const s = songById(v.songId); if (s) artistIdsOf(s).forEach(id => aids.add(id));
  }
  await save(); await publishWithStatus(Array.from(aids), on ? (vs.length > 1 ? vs.length + ' גרסאות הועברו לארכיון' : 'הגרסה הועברה לארכיון') : 'הוחזר מהארכיון');
}
async function deleteVersions(vs) {
  const aids = new Set();
  setSaving(true);
  try {
    for (const v of vs) {
      await revokeLink(v.alink); await revokeLink(v.mlink); await delPath(v.path); if (v.mpath) await delPath(v.mpath.replace(/\/m\.json$/, ''));
      L.versions = L.versions.filter(x => x.id !== v.id); markDeleted(v.id);
      const s = songById(v.songId); if (s) { touch(s); artistIdsOf(s).forEach(id => aids.add(id)); }
    }
  } finally { setSaving(false); }
  await publishWithStatus(Array.from(aids), vs.length > 1 ? vs.length + ' גרסאות נמחקו' : 'הגרסה נמחקה');
}

/* =====================================================================
   ADMIN UI
   ===================================================================== */
const UI = { tab: 'artists', artist: null, q: '', open: {}, up: null, showArchive: false, dview: 'artist', song: null, ver: null, sel: [], varch: {} };
// Real file creation dates from the Mac app (name|size -> ms), for files chosen or dropped in the window.
const NATIVE_DATES = {};
function fileDateISO(f) {
  const ms = f.__created || NATIVE_DATES[f.name + '|' + f.size] || f.lastModified;
  const d = ms && ms > 0 && ms < Date.now() + 864e5 ? new Date(ms) : new Date();
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}
const IS_MAC = new URLSearchParams(location.search).get('mac') === '1';
// Mac app and any computer browser: always the desktop layout. iPhone/iPad: the phone layout.
const isDesk = () => IS_MAC || !isTouch();
async function startAdmin() {
  document.body.className = 'admin';
  const link = document.createElement('link'); link.rel = 'manifest'; link.href = 'manifest.webmanifest'; document.head.appendChild(link);
  const qs = new URLSearchParams(location.search);
  const app = $('#app');
  const st = qs.get('state') || '';
  if (st.startsWith('link-') && LINKED_APPS[st.slice(5)]) {
    const la = st.slice(5);
    history.replaceState(null, '', './?app');
    if (qs.get('code')) { try { await finishLink(la, qs.get('code')); setTimeout(() => toast('מחובר ל-' + LINKED_APPS[la].name), 600); } catch (e) { setTimeout(() => toast('החיבור ל-' + LINKED_APPS[la].name + ' לא הצליח'), 600); } }
  } else if (qs.get('code')) {
    app.innerHTML = '<div class="splash"><img src="icons/icon-192.png" alt=""><div class="sub">מתחבר ל-Dropbox…</div></div>';
    try { await finishLogin(qs.get('code')); }
    catch (e) { history.replaceState(null, '', './?app'); return showLogin('ההתחברות לא הצליחה. נסה שוב.'); }
    history.replaceState(null, '', './?app');
  } else if (qs.get('error')) { history.replaceState(null, '', './?app'); }
  if (!store.get('sl_refresh')) return showLogin();
  app.innerHTML = '<div class="splash"><img src="icons/icon-192.png" alt=""><div class="sub">טוען את הספרייה…</div></div>';
  try { await loadLib(); }
  catch (e) { if (!store.get('sl_refresh')) return showLogin('צריך להתחבר שוב ל-Dropbox.'); app.innerHTML = '<div class="splash"><div>לא הצלחתי לטעון מ-Dropbox</div><button class="btn sec" onclick="location.reload()">נסה שוב</button></div>'; return; }
  window.slaylistNative = d => { NATIVE_LOCAL = d; rebuildNative(); };
  // slaylist://song?prodby=<id> from PROD BY on the Mac: open that song.
  window.slaylistOpenProdby = id => {
    let s = L.songs.find(x => x.prodbyId === id);
    if (!s && NATIVE_DATA) { const pb = (NATIVE_DATA.prodby || []).find(p => p.id === id); if (pb) s = findSongFor(pb.artists || [], pb.title); }
    if (s && artistIdsOf(s).some(a => artistById(a))) openSong(s); else toast('השיר עוד לא ב-Slaylist');
  };
  window.slaylistReceiveFile = (name, b64, created) => {
    try { const bin = atob(b64); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const f = new File([u8], name, { type: 'audio/mpeg' }); if (created) f.__created = created;
      queueFiles([f]); return true; } catch (e) { return false; }
  };
  window.slaylistFileDates = map => {
    Object.assign(NATIVE_DATES, map || {});
    const u = UI.up; if (u && !u.busy && !u.dateEdited) { const d = fileDateISO(u.file); if (d !== u.date) { u.date = d; render(); } }
  };
  if (NATIVE) post({ action: 'ready' });
  app.addEventListener('click', adminClick);
  app.addEventListener('input', adminInput);
  app.addEventListener('keydown', e => {
    if (e.target.id === 'dnote' && e.key === 'Enter') { e.preventDefault(); const b = $('[data-a=dnoteAdd]'); if (b) b.click(); return; }
    if (e.target.dataset.i === 'artistName' && (e.key === 'Enter' || e.key === ',') && UI.up) {
      e.preventDefault(); const n = UI.up.artistName.trim(); if (!n) return;
      if (!UI.up.artists.some(x => norm(x) === norm(n))) UI.up.artists.push(findArtist(n) ? findArtist(n).name : n);
      UI.up.artistName = ''; render(); const i = $('[data-i=artistName]'); if (i) i.focus();
    }
  });
  app.addEventListener('change', adminChange);
  app.addEventListener('contextmenu', adminContext);
  setupDrop();
  // Back on the same screen after the refresh button.
  try { const k = sessionStorage.getItem('sl_ui'); if (k) { sessionStorage.removeItem('sl_ui'); const o = JSON.parse(k); if (o.tab) UI.tab = o.tab; if (o.artist && artistById(o.artist)) UI.artist = o.artist; if (o.open) UI.open = o.open; } } catch (e) {}
  renderTabs(); render();
  fetchSpace();
  readLinked();
  setTimeout(fillMissingPhotos, 1500);
  if (NATIVE) setTimeout(fillMissingPeaks, 25000);
  await producerSetup();
  // 1.5.0: artist pages get the new names (סקיצה 1, מיקס 2…) and the producer name once.
  // 1.6.0: songs ordered by version date.
  // 1.8.5: refresh every artist page once (some missed an update when Dropbox refused for a moment).
  // 1.9.0: song and version pages get the artists' photos.
  // 2.0.0: the waveforms worked out so far go onto the artists' pages.
  if (L.pub !== 200) {
    let ok = true;
    for (const a of L.artists) if (!a.revoked && a.code) { try { await publishArtist(a.id); } catch (e) { ok = false; console.error(e); } }
    if (ok) L.pub = 200;
    try { await save(); } catch (e) { console.error(e); }
  }
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    readLinked();
    try { const d = await dbxDownload(LIB_PATH); if (d && d.rev !== REV) { L = merge(Object.assign(emptyLib(), JSON.parse(d.text)), L); REV = d.rev; render(); } } catch (e) {}
  });
}
// Producer name shown on the artist pages. An existing library (Amir's) gets "Amir Aharon" without asking.
async function producerSetup() {
  if (L.producer) return;
  if (L.artists.length) { L.producer = 'Amir Aharon'; try { await save(); } catch (e) {} return; }
  askText('השם שלך כמפיק', '', 'כך הוא יופיע לאמנים', async name => { L.producer = name; await save(); render(); }, 'הוא יופיע בראש העמודים שהאמנים רואים. אפשר לשנות בהגדרות.');
}
function settingsSheet() {
  const sheetHtml = () => '<h3>הגדרות</h3><div class="field"><span>השם שלך כמפיק (מופיע לאמנים)</span><input class="in" id="askin" value="' + esc(L.producer || '') + '" dir="auto"></div>' +
    '<div class="field"><span>מקום ב-Dropbox</span>' + spaceLine() + '</div>' +
    '<div class="field"><span>תמונות אמנים</span><button class="btn sec wide" data-s="refreshPhotos">רענן תמונות מאינסטגרם</button></div>' +
    '<div class="field"><span>הצעות משירים ואמנים (קריאה בלבד)</span>' + Object.keys(LINKED_APPS).map(k => {
      const on = !!store.get('sl_rt_' + k);
      return '<div class="lnk"><span class="grow"><b dir="ltr">' + LINKED_APPS[k].name + '</b><div class="small">' + (on ? (LINK.at[k] ? 'מחובר · עודכן ' + fmtDate(LINK.at[k]) : 'מחובר') : (IS_MAC && NATIVE_LOCAL ? 'לא מחובר · עכשיו מהמק' : 'לא מחובר')) + '</div></span>' +
        '<button class="btn sec" style="height:38px" data-s="' + (on ? 'unlink:' : 'link:') + k + '">' + (on ? 'נתק' : 'חבר') + '</button></div>';
    }).join('') + '</div>' +
    '<div class="row"><button class="btn pri grow" data-s="ok">שמור</button><button class="btn sec" data-s="x">סגור</button></div><div class="small" style="text-align:center;margin-top:12px" dir="ltr">Slaylist v' + APP_VERSION + ' · by STUDIO MIRI</div>';
  const onKey = async k => {
    if (k === 'refreshPhotos') { closeSheet(); refreshPhotos(); return; }
    if (k.startsWith('link:')) { location.href = await prepareLink(k.slice(5)); return; }
    if (k.startsWith('unlink:')) { const app = k.slice(7); store.del('sl_rt_' + app); delete LTOK[app]; LINK[app] = null; delete LINK.at[app]; rebuildNative(); openSheet(sheetHtml(), onKey); return; }
    if (k !== 'ok') return closeSheet();
    const v = $('#askin').value.trim(); closeSheet();
    if (v && v !== L.producer) { L.producer = v; await save(); publishWithStatus(L.artists.filter(a => !a.revoked && a.code).map(a => a.id), 'השם עודכן'); }
  };
  openSheet(sheetHtml(), onKey);
  fetchSpace();
}
// iPhone home-screen app has no reload button: fresh library from Dropbox + newest app from GitHub, same screen.
function refreshApp() {
  if (!navigator.onLine) { toast('אין חיבור. נסה שוב'); return; }
  try { sessionStorage.setItem('sl_ui', JSON.stringify({ tab: UI.tab === 'upload' ? 'artists' : UI.tab, artist: UI.artist, open: UI.open })); } catch (e) {}
  const b = document.querySelector('[data-a=refresh]'); if (b) b.classList.add('spin');
  location.replace('./?app&r=' + Date.now());
}
const refreshBtn = () => '<button class="ib round" data-a="refresh" aria-label="רענן" style="color:var(--ink)">' + IC.refresh + '</button>';
async function showLogin(msg) {
  document.body.className = 'admin';
  const url = await prepareLogin();
  $('#app').innerHTML = '<div class="splash"><img src="icons/icon-192.png" alt=""><div style="font-size:26px;font-weight:800">Slaylist</div>' +
    (msg ? '<div style="color:var(--red)">' + esc(msg) + '</div>' : '<div class="sub">מתחברים פעם אחת, ומאז האפליקציה זוכרת</div>') +
    '<a class="btn pri" href="' + esc(url) + '" style="text-decoration:none">התחבר ל-Dropbox</a><div class="small" dir="ltr">v' + APP_VERSION + '</div></div>';
}
function renderTabs() {
  const t = $('#tabs'); t.hidden = isDesk(); document.body.classList.toggle('desk', isDesk()); if (isDesk()) return;
  const b = (id, label, ic) => '<button data-tab="' + id + '" class="' + (UI.tab === id || (id === 'artists' && UI.tab === 'artist') ? 'on' : '') + '">' + ic + label + '</button>';
  t.innerHTML = b('artists', 'אמנים', IC.users) + b('upload', 'העלאה', IC.up) + b('recent', 'אחרונים', IC.clock);
  t.onclick = e => { const x = e.target.closest('[data-tab]'); if (!x) return; UI.tab = x.dataset.tab; if (UI.tab === 'artists') UI.artist = null; renderTabs(); render(); toTop(); };
}
function render() {
  const app = $('#app');
  document.body.classList.toggle('desk', isDesk()); $('#tabs').hidden = isDesk();
  if (isDesk()) { app.innerHTML = viewDesktop(); rerenderPlaying(); return; }
  if (UI.tab === 'artist' && artistById(UI.artist)) app.innerHTML = viewArtist();
  else if (UI.tab === 'upload') app.innerHTML = viewUpload();
  else if (UI.tab === 'recent') app.innerHTML = viewRecent();
  else { UI.tab = 'artists'; app.innerHTML = viewArtists(); }
  rerenderPlaying();
}
function go(tab, artist) {
  UI.tab = tab; if (artist !== undefined) UI.artist = artist;
  if (isDesk()) { if (tab === 'artist' && artist) { UI.dview = 'artist'; } if (tab === 'recent') UI.dview = 'recent'; if (tab === 'artists' && !artist) UI.artist = UI.artist && artistById(UI.artist) ? UI.artist : null; }
  renderTabs(); render(); toTop();
}
window.addEventListener('resize', () => { if (L) { clearTimeout(window.__rz); window.__rz = setTimeout(() => { renderTabs(); render(); }, 120); } });

/* ---- desktop (Mac) layout ---- */
function viewDesktop() {
  const q = norm(UI.q);
  if (!UI.artist && UI.dview === 'artist') { const first = L.artists.filter(a => !a.archived).sort((a, b) => artistUpdated(b).localeCompare(artistUpdated(a)))[0]; if (first) UI.artist = first.id; }
  const art = artistById(UI.artist);
  // sidebar
  let arts = L.artists.filter(a => !!a.archived === UI.showArchive);
  if (q) arts = arts.filter(a => norm(a.name).includes(q) || songsOf(a.id).some(x => norm(x.title).includes(q)));
  arts.sort((a, b) => artistUpdated(b).localeCompare(artistUpdated(a)));
  const prodCount = L.songs.filter(x => stageOf(x) === 'production').length;
  const sideItem = (act, id, label, count, on, dot, av) => '<button class="sb' + (on ? ' on' : '') + '" data-a="' + act + '" data-id="' + esc(id) + '">' + (av || '') + '<span class="grow">' + esc(label) + '</span>' + (dot ? '<span class="dot"></span>' : '') + (count !== '' ? '<span class="cnt">' + count + '</span>' : '') + '</button>';
  let side = '<nav class="side"><div class="sh">שירים</div>' + sideItem('dview', 'recent', 'אחרונים', '', UI.dview === 'recent') + sideItem('dview', 'all', 'כל השירים', L.songs.length, UI.dview === 'all') + sideItem('dview', 'prod', 'בהפקה', prodCount, UI.dview === 'prod') +
    '<div class="sh">' + (UI.showArchive ? 'ארכיון' : 'אמנים') + '</div>' +
    arts.map(a => sideItem('dartist', a.id, a.name, songsOf(a.id).length, UI.dview === 'artist' && UI.artist === a.id, songsOf(a.id).some(x => stageOf(x) === 'production'), a.photo ? avatarHtml(a, 'mini') : '')).join('') +
    (UI.showArchive ? '' : '<button class="sb" data-a="newArtist" style="color:var(--acc2)">+ אמן חדש</button>') +
    '<div class="sh">עוד</div>' + sideItem('toggleArchive', '', UI.showArchive ? 'חזרה לאמנים' : 'ארכיון', '', false) + (NATIVE && L.artists.some(a => !a.photo && !a.archived) ? sideItem('igfind', '', 'מצא תמונות באינסטגרם', '', false) : '') + (NATIVE && L.artists.some(a => a.ig && !a.archived) ? sideItem('refreshPhotos', '', 'רענן תמונות', '', false) : '') + sideItem('settings', '', 'הגדרות', '', false) +
    '<div style="margin-top:auto;padding:8px">' + spaceLine() + '<div class="small" dir="ltr">Slaylist v' + APP_VERSION + '</div></div></nav>';
  // toolbar
  const title = UI.dview === 'all' ? 'כל השירים' : UI.dview === 'prod' ? 'בהפקה' : UI.dview === 'recent' ? 'אחרונים' : art ? art.name : 'Slaylist';
  let bar = '<header class="tb"><div style="width:236px"></div><b>' + esc(title) + '</b>' + (UI.dview === 'artist' && art ? '<button class="mbtn" data-a="artistMenu" aria-label="אפשרויות אמן">' + IC.more + '</button>' : '') +
    '<span class="grow"></span><label class="mbtn pri" for="dfile">+ העלאה</label><input id="dfile" type="file" accept=".mp3,audio/mpeg" multiple data-i="file" style="position:absolute;opacity:0;width:1px;height:1px;pointer-events:none">' +
    '<input class="msearch" type="search" placeholder="חיפוש שירים ואמנים" value="' + esc(UI.q) + '" data-i="q" aria-label="חיפוש"></header>';
  let main;
  if (UI.dview === 'recent') main = '<section class="detail" style="padding:6px 10px">' + viewRecent() + '</section>';
  else {
    let songs = UI.dview === 'all' ? L.songs.slice() : UI.dview === 'prod' ? L.songs.filter(x => stageOf(x) === 'production') : art ? songsOf(art.id) : [];
    if (q) songs = songs.filter(x => norm(x.title).includes(q) || artistNamesOf(x).some(n => norm(n).includes(q)));
    songs.sort((a, b) => songUpdated(b).localeCompare(songUpdated(a)));
    if (!songs.some(x => x.id === UI.song)) UI.song = songs[0] ? songs[0].id : null;
    const list = '<section class="mid">' + (songs.length ? songs.map(x => {
      const vs = versionsOf(x.id); const prod = stageOf(x) === 'production';
      const sub = (UI.dview !== 'artist' ? joinNames(artistNamesOf(x)) + ' · ' : (artIdsOther(x, art).length ? 'עם ' + joinNames(artIdsOther(x, art)) + ' · ' : '')) + vs.length + (vs.length === 1 ? ' גרסה' : ' גרסאות') + ' · ' + fmtDate(songUpdated(x));
      return '<button class="srow' + (x.id === UI.song ? ' on' : '') + '" data-a="dsong" data-id="' + x.id + '"><span class="row"><span class="grow" style="font-size:14px;font-weight:600">' + esc(x.title) + '</span><span class="chip' + (prod ? ' gold' : '') + '">' + (prod ? 'בהפקה' : 'סקיצה') + '</span></span><span class="small">' + esc(sub) + '</span></button>';
    }).join('') : '<div class="empty">' + (art || UI.dview !== 'artist' ? 'אין שירים' : 'אין עדיין אמנים') + '<br><label class="mbtn pri" for="dfile" style="margin-top:10px;display:inline-flex">העלה גרסה</label></div>') + '</section>';
    main = list + '<section class="detail">' + (UI.song ? viewSongDetail(songById(UI.song), art) : '<div class="empty">בחר שיר</div>') + '</section>';
  }
  let html = bar + '<div class="dwrap">' + side + main + '</div>';
  if (UI.tab === 'upload') html += '<div class="dmodal"><div class="dpanel">' + viewUpload().replace('<div class="wrap">', '<div>') + '<button class="mbtn" data-a="dcancel" style="margin-top:8px">ביטול</button></div></div>';
  return html;
}
function artIdsOther(s, art) { return artistNamesOf(s).filter(n => !art || n !== art.name); }
function viewSongDetail(s, art) {
  const vs = versionsOf(s.id), arch = archivedOf(s.id), shown = vs.concat(UI.varch[s.id] ? arch : []);
  if (!shown.some(v => v.id === UI.ver)) UI.ver = vs[0] ? vs[0].id : null;
  UI.sel = UI.sel.filter(id => shown.some(v => v.id === id)); if (!UI.sel.length && UI.ver) UI.sel = [UI.ver];
  let h = '<div class="dhead"><div class="row"><span style="font-size:24px;font-weight:700">' + esc(s.title) + '</span>' + (stageOf(s) === 'production' ? '<span class="chip gold">בהפקה</span>' : '<span class="chip">סקיצה</span>') +
    '<span class="grow"></span><button class="mbtn" data-a="songMenu" data-id="' + s.id + '" aria-label="אפשרויות שיר">' + IC.more + '</button></div>' +
    '<div class="small" style="font-size:13px">' + esc(joinNames(artistNamesOf(s))) + ' · ' + vs.length + (vs.length === 1 ? ' גרסה' : ' גרסאות') + ' · עודכן ' + esc(fmtDate(songUpdated(s))) + ' · ' + (s.noShare ? 'שיתוף כבוי' : 'שיתוף מותר') + '</div></div>';
  h += '<div class="vtable"><div class="vth"><span style="width:26px"></span><span style="width:118px">גרסה</span><span style="width:56px">תאריך</span><span class="grow">הערות</span><span style="width:52px"></span><span style="width:28px"></span></div>';
  const row = v => {
    const nn = (v.notes || []).length; const last = nn ? v.notes[nn - 1].text : '';
    return '<div class="vtr' + (UI.sel.includes(v.id) ? ' sel' : '') + (v.archived ? ' arch' : '') + (v.private ? ' priv' : '') + '" data-pkey="a:' + v.id + '" data-a="dver" data-id="' + v.id + '">' +
      '<button class="pbtn" data-playbtn data-a="play" data-id="' + v.id + '" aria-label="נגן">' + IC.play + '</button>' +
      '<span style="width:118px;font-weight:600;color:' + (v.type === 'mix' || v.type === 'master' ? 'var(--acc2)' : 'var(--ink)') + '">' + (v.private ? '<span class="lock">' + IC.lock + '</span>' : '') + esc(verLabel(v)) + '</span>' +
      '<span style="width:56px;color:var(--mut)">' + esc(fmtDate(v.date)) + '</span><span class="grow" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#B8B8B8">' + esc(last) + '</span>' +
      '<button style="width:52px;color:var(--mut);text-align:right" data-a="verEdit" data-id="' + v.id + '" aria-label="עריכה והערות">' + (nn || '') + ' ✎</button>' +
      (v.archived ? '<span style="width:28px"></span>' : '<button class="pbtn sq" data-a="verMenu" data-id="' + v.id + '" aria-label="שתף או הורד">' + IC.share + '</button>') + '</div>';
  };
  h += vs.map(row).join('');
  if (arch.length) {
    h += '<button class="vtr archrow" data-a="toggleVArch" data-id="' + s.id + '">' + (arch.length === 1 ? 'גרסה אחת בארכיון' : arch.length + ' גרסאות בארכיון') + IC.chev + '</button>';
    if (UI.varch[s.id]) h += arch.map(row).join('');
  }
  h += '</div>';
  if (UI.sel.length > 1) h += '<div class="small" style="margin:8px 26px 0">' + UI.sel.length + ' גרסאות נבחרו · לחיצה ימנית לארכיון או מחיקה</div>';
  const v = shown.find(x => x.id === UI.ver);
  if (v) {
    h += '<div class="notes"><div class="sh" style="padding:0 0 6px">הערות ל' + esc(verLabel(v)) + ' · ציבורי</div>' +
      (v.notes || []).map(n => '<div class="nrow"><span style="color:var(--mut)">' + esc(fmtDate(n.date)) + '</span><span class="grow" style="white-space:pre-wrap">' + esc(n.text) + '</span><button data-a="dnoteDel" data-id="' + n.id + '" aria-label="מחק הערה" style="color:var(--red);font-size:16px;width:24px">×</button></div>').join('') +
      '<div class="row" style="margin-top:6px"><input class="min grow" id="dnote" placeholder="הוסף הערה…" aria-label="הערה חדשה"><button class="mbtn" data-a="dnoteAdd">הוסף</button></div></div>';
  }
  h += '<div class="dhint">גרור MP3 לכל מקום בחלון' + (IS_MAC ? ' או לאייקון ב-Dock' : '') + '</div>';
  return h;
}
// Finder-style selection in the versions table: click, ⇧ range, ⌘ toggle.
function selectVersion(id, e) {
  const s = songById(UI.song); if (!s) return;
  const order = versionsOf(s.id).concat(UI.varch[s.id] ? archivedOf(s.id) : []).map(v => v.id);
  if (e && e.shiftKey && UI.ver && order.includes(UI.ver)) {
    const i = order.indexOf(UI.ver), j = order.indexOf(id);
    UI.sel = order.slice(Math.min(i, j), Math.max(i, j) + 1);
  } else if (e && (e.metaKey || e.ctrlKey)) {
    UI.sel = UI.sel.includes(id) ? UI.sel.filter(x => x !== id) : UI.sel.concat(id);
    UI.ver = id;
  } else { UI.sel = [id]; UI.ver = id; }
  render();
}
function adminContext(e) {
  const r = e.target.closest('.vtr[data-a="dver"]'); if (!r || !isDesk()) return;
  e.preventDefault();
  const id = r.dataset.id;
  if (!UI.sel.includes(id)) { UI.sel = [id]; UI.ver = id; render(); }
  const vs = UI.sel.map(x => L.versions.find(v => v.id === x)).filter(Boolean); if (!vs.length) return;
  const items = [];
  if (vs.length === 1) {
    const v = vs[0];
    items.push(['play', 'נגן']);
    if ((v.code || v.private) && !v.archived) { items.push(['copy', 'העתק קישור']); items.push(['send', 'שלח קישור']); items.push(['alt', 'העתק קישור חלופי']); }
    items.push(['dl', 'הורד MP3']); items.push(['replace', 'החלף קובץ…']); items.push(['edit', 'ערוך…']); items.push('-');
  }
  const act = vs.filter(v => !v.archived), arc = vs.filter(v => v.archived);
  if (act.length) items.push(['arch', act.length > 1 ? 'העבר ' + act.length + ' גרסאות לארכיון' : 'העבר לארכיון']);
  const pub = vs.filter(v => !v.private), prv = vs.filter(v => v.private);
  if (pub.length) items.push(['priv', pub.length > 1 ? 'הפוך ' + pub.length + ' גרסאות לפרטיות' : 'הפוך לפרטית']);
  if (prv.length) items.push(['unpriv', prv.length > 1 ? 'הפוך ' + prv.length + ' גרסאות לגלויות' : 'הפוך לגלויה לאמן']);
  if (arc.length) items.push(['unarch', arc.length > 1 ? 'החזר ' + arc.length + ' מהארכיון' : 'החזר מהארכיון']);
  items.push(['del', vs.length > 1 ? 'מחק ' + vs.length + ' גרסאות' : 'מחק', true]);
  openCtx(e.clientX, e.clientY, items, async k => {
    const v = vs[0], s = songById(v.songId);
    if (k === 'play') playVersion(v);
    if (k === 'copy' || k === 'send' || k === 'alt') {
      let c; try { c = await verCode(v); } catch (x) { toast('לא הצלחתי ליצור קישור'); return; }
      if (k === 'copy') copyText(verPageLink(c)); if (k === 'send') shareLink(verPageLink(c)); if (k === 'alt') copyText(altLink(c), ALT_MSG);
    }
    if (k === 'priv') { await setPrivate(pub, true); render(); }
    if (k === 'unpriv') { await setPrivate(prv, false); render(); }
    if (k === 'dl') { try { downloadMp3(await tempLink(v.path), fileName(s.title, v)); } catch (x) { toast(tr('ההורדה לא הצליחה', 'Download failed')); } }
    if (k === 'edit') versionSheet(v);
    if (k === 'replace') askReplace(v);
    if (k === 'arch') { await archiveVersions(act, true); render(); }
    if (k === 'unarch') { await archiveVersions(arc, false); render(); }
    if (k === 'del') confirmSheet(vs.length > 1 ? 'למחוק ' + vs.length + ' גרסאות?' : 'למחוק את ' + verLabel(v) + '?', 'הקבצים יימחקו מ-Dropbox והגרסאות ייעלמו גם אצל האמן. אפשר במקום זה להעביר לארכיון.', 'מחק', async () => { await deleteVersions(vs); UI.sel = []; render(); });
  });
}
function openCtx(x, y, items, cb) {
  closeCtx();
  const m = document.createElement('div'); m.className = 'ctx'; m.setAttribute('role', 'menu');
  m.innerHTML = items.map(i => i === '-' ? '<hr>' : '<button role="menuitem" data-k="' + i[0] + '"' + (i[2] ? ' class="danger"' : '') + '>' + esc(i[1]) + '</button>').join('');
  document.body.appendChild(m);
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(4, Math.min(x - w, window.innerWidth - w - 4)) + 'px';
  m.style.top = Math.max(4, Math.min(y, window.innerHeight - h - 4)) + 'px';
  m.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (!b) return; closeCtx(); cb(b.dataset.k); });
  setTimeout(() => { document.addEventListener('mousedown', ctxOutside, true); }, 0);
  const f = m.querySelector('button'); if (f) f.focus();
}
function ctxOutside(e) { if (!e.target.closest('.ctx')) closeCtx(); }
function closeCtx() { document.querySelectorAll('.ctx').forEach(m => m.remove()); document.removeEventListener('mousedown', ctxOutside, true); }
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeCtx(); });
function playVersion(v) {
  ensurePeaks(v);
  const s = songById(v.songId); const list = versionsOf(s.id).concat(UI.varch[s.id] ? archivedOf(s.id) : []);
  const i = list.findIndex(x => x.id === v.id); const nb = list[i + 1] || list[i - 1];
  playItem('a:' + v.id, s.title + ' · ' + verLabel(v), joinNames(artistNamesOf(s)), () => tempLink(v.path), 'song:' + s.id,
    nb ? () => ({ key: 'a:' + nb.id, getUrl: () => tempLink(nb.path) }) : null);
}

/* ---- artists list ---- */
function viewArtists() {
  const q = UI.q.trim().toLowerCase();
  let list = L.artists.filter(a => !!a.archived === UI.showArchive);
  if (q) list = list.filter(a => a.name.toLowerCase().includes(q) || songsOf(a.id).some(s => s.title.toLowerCase().includes(q) || (s.aliases || []).some(x => x.includes(q))));
  const abc = store.get('sl_artistSort') === 'abc';
  list.sort(abc ? (a, b) => a.name.localeCompare(b.name, 'he') : (a, b) => artistUpdated(b).localeCompare(artistUpdated(a)));
  let h = '<div class="wrap"><div class="row" style="margin-bottom:12px"><h1 class="grow" style="margin:0">' + (UI.showArchive ? 'ארכיון' : 'אמנים') + '</h1>' +
    '<button class="ib round" data-a="settings" aria-label="הגדרות" style="color:var(--ink)">' + IC.gear + '</button>' + refreshBtn() + '<button class="ib fill" data-a="newArtist" aria-label="אמן חדש" style="color:var(--on);font-size:26px">+</button></div>' +
    '<input class="in" type="search" placeholder="חיפוש אמן או שיר" value="' + esc(UI.q) + '" data-i="q" aria-label="חיפוש">' +
    '<div class="seg sortseg" role="group" aria-label="מיון"><button class="' + (abc ? '' : 'on') + '" data-a="artistSort" data-id="recent">אחרונים</button><button class="' + (abc ? 'on' : '') + '" data-a="artistSort" data-id="abc">א-ב</button></div>' +
    '<div class="list" style="margin-top:6px">';
  if (!list.length) h += '<div class="empty">' + (UI.showArchive ? 'הארכיון ריק' : (L.artists.length ? 'לא נמצא' : 'עוד אין אמנים. לחץ + או העלה גרסה ראשונה.')) + '</div>';
  list.forEach(a => {
    const ss = songsOf(a.id); const prod = ss.some(s => stageOf(s) === 'production');
    h += '<button class="item" data-a="openArtist" data-id="' + a.id + '">' + avatarHtml(a) + '<span class="grow"><span style="display:block;font-size:17px;font-weight:700">' + esc(a.name) + '</span><span class="small">' + ss.length + (ss.length === 1 ? ' שיר' : ' שירים') + ' · ' + esc(fmtDate(artistUpdated(a)) || '—') + (a.revoked ? ' · אין קישור פעיל' : '') + '</span></span>' + (prod ? '<span class="chip gold">בהפקה</span>' : '') + '</button>';
  });
  h += '</div><div class="row" style="justify-content:center;margin-top:18px"><button class="btn sec" data-a="toggleArchive">' + (UI.showArchive ? 'חזרה לאמנים' : 'ארכיון') + '</button></div><div style="text-align:center;margin-top:14px">' + spaceLine() + '</div><div class="small" style="text-align:center;margin-top:6px" dir="ltr">Slaylist v' + APP_VERSION + ' · by STUDIO MIRI</div></div>';
  return h;
}

/* ---- artist page ---- */
function viewArtist() {
  const a = artistById(UI.artist); const songs = sortedSongs(a.id);
  if (UI.open[a.id] === undefined && songs[0]) UI.open = Object.assign(UI.open, { [songs[0].id]: true, [a.id]: true });
  let h = '<div class="wrap"><div class="head"><button data-a="back" style="color:var(--acc);font-size:15px;height:36px">‹ אמנים</button><div class="row">' + (a.photo ? avatarHtml(a, 'big') : '') + '<h1 class="grow" style="margin:4px 0">' + esc(a.name) + '</h1>' + refreshBtn() + '<button class="ib round" data-a="artistMenu" aria-label="אפשרויות אמן" style="color:var(--ink)">' + IC.more + '</button></div>' +
    '<div class="sub">' + (a.revoked ? 'אין קישור פעיל · אפשר ליצור חדש מהתפריט' : songs.length + (songs.length === 1 ? ' שיר' : ' שירים')) + '</div></div>';
  if (!songs.length) h += '<div class="empty">עוד אין שירים.<br><button class="btn pri" data-a="uploadFor" style="margin-top:12px">העלה גרסה ראשונה</button></div>';
  songs.forEach(s => {
    const open = !!UI.open[s.id];
    h += '<section class="song' + (open ? ' open' : '') + '"><div class="row"><button class="songhead" data-a="toggleSong" data-id="' + s.id + '" aria-expanded="' + open + '"><span class="t">' + esc(s.title) + IC.chev + '</span>' +
      (s.noShare ? '<span class="small">לא לשיתוף</span>' : '') +
      (artistIdsOf(s).length > 1 ? '<span class="small">עם ' + esc(joinNames(artistNamesOf(s).filter(n => n !== a.name))) + '</span>' : '') +
      (stageOf(s) === 'production' ? '<span class="chip gold">בהפקה</span>' : '<span class="chip">סקיצה</span>') + '</button>' +
      '<button class="ib" data-a="songMenu" data-id="' + s.id + '" aria-label="אפשרויות שיר">' + IC.more + '</button></div><div class="versions">';
    const arch = archivedOf(s.id);
    versionsOf(s.id).concat(UI.varch[s.id] ? arch : []).forEach(v => {
      const nn = (v.notes || []).length; const last = nn ? v.notes[nn - 1] : null;
      h += '<div class="ver' + (v.archived ? ' arch' : '') + (v.private ? ' priv' : '') + '" data-pkey="a:' + v.id + '"><div class="row"><button class="ib round" data-playbtn data-a="play" data-id="' + v.id + '" aria-label="נגן">' + IC.play + '</button>' +
        '<div class="grow"><div class="lbl">' + (v.private ? '<span class="lock">' + IC.lock + '</span>' : '') + esc(verLabel(v)) + '</div><div class="meta">' + esc(fmtDate(v.date)) + (last ? ' · ' + esc(last.text.slice(0, 60)) : '') + '</div></div>' +
        '<button class="ib" data-a="verEdit" data-id="' + v.id + '" aria-label="הערות ועריכה" style="color:var(--mut);gap:3px;width:auto;padding:0 8px">' + IC.note + (nn ? '<span style="font-size:13px">' + nn + '</span>' : '') + '</button>' +
        (v.archived ? '' : '<button class="ib" data-a="verMenu" data-id="' + v.id + '" aria-label="שתף או הורד" style="border:1px solid var(--line)">' + IC.share + '</button>') + '</div></div>';
    });
    if (arch.length) h += '<button class="small archtog" data-a="toggleVArch" data-id="' + s.id + '">' + (UI.varch[s.id] ? 'הסתר ארכיון' : (arch.length === 1 ? 'גרסה אחת בארכיון' : arch.length + ' גרסאות בארכיון')) + '</button>';
    h += '</div></section>';
  });
  return h + '</div>';
}

/* ---- recent: the newest versions of all artists together, by version date ---- */
function viewRecent() {
  const max = UI.recentMax || 30;
  const all = L.versions.filter(v => !v.archived && songById(v.songId)).sort(byDate);
  const list = all.slice(0, max);
  let h = '<div class="wrap"><div class="row" style="margin-bottom:12px"><h1 class="grow" style="margin:0">אחרונים</h1>' + (isDesk() ? '' : refreshBtn()) + '</div>';
  if (!list.length) h += '<div class="empty">עוד אין גרסאות</div>';
  h += '<div class="list">' + list.map(v => {
    const s = songById(v.songId);
    return '<div class="ver recent' + (v.private ? ' priv' : '') + '" data-pkey="a:' + v.id + '"><div class="row"><button class="ib round" data-playbtn data-a="play" data-id="' + v.id + '" aria-label="נגן">' + IC.play + '</button>' +
      '<button class="grow" data-a="openSong" data-id="' + s.id + '" style="text-align:right"><div class="lbl">' + (v.private ? '<span class="lock">' + IC.lock + '</span>' : '') + esc(s.title) + ' · ' + esc(verLabel(v)) + '</div><div class="meta">' + esc(joinNames(artistNamesOf(s))) + ' · ' + esc(fmtDate(v.date)) + '</div></button>' +
      (v.private || artistShareItems(s).length ? '<button class="ib" data-a="recentSend" data-id="' + v.id + '" aria-label="שלח לאמן" style="border:1px solid var(--line)">' + IC.share + '</button>' : '') + '</div></div>';
  }).join('') + '</div>';
  if (all.length > max) h += '<div style="text-align:center;margin-top:14px"><button class="btn sec" data-a="recentMore">הצג עוד</button></div>';
  return h + '</div>';
}
function openSong(s) {
  const aid = artistIdsOf(s).find(id => artistById(id)); if (!aid) return;
  UI.open[s.id] = true; UI.song = s.id; UI.ver = null; UI.sel = [];
  if (isDesk()) { UI.dview = 'artist'; UI.artist = aid; UI.tab = 'artist'; render(); } else go('artist', aid);
}
/* ---- one artist's active links (from the artist ⋯ menu) ---- */
function artistLinksSheet(a) {
  const rows = [];
  if (a.code && !a.revoked) rows.push('<div class="lnk"><span class="tag a">אמן</span><span class="grow" style="font-weight:700">' + esc(a.name) + '</span><button class="btn sec" style="height:38px" data-s="ra">החלף</button></div>');
  sortedSongs(a.id).forEach(s => {
    if (s.code) rows.push('<div class="lnk"><span class="tag">שיר</span><span class="grow">' + esc(s.title) + '</span><button class="btn sec" style="height:38px" data-s="rs:' + s.id + '">בטל</button></div>');
    versionsOf(s.id).forEach(v => { if (v.code) rows.push('<div class="lnk"><span class="tag">גרסה</span><span class="grow">' + esc(s.title + ' · ' + verLabel(v)) + '</span><button class="btn sec" style="height:38px" data-s="rv:' + v.id + '">בטל</button></div>'); });
  });
  openSheet('<h3>הקישורים של ' + esc(a.name) + '</h3><p class="sub" style="margin:0 4px 12px">ביטול של קישור יוצר מיד קישור חדש במקומו.</p>' + (rows.join('') || '<div class="empty" style="padding:20px">אין קישורים פעילים</div>') + '<button class="btn sec wide" data-s="x">סגור</button>', k => {
    closeSheet(); if (k === 'x') return;
    if (k === 'ra') confirmSheet('להחליף את הקישור של ' + a.name + '?', 'הקישור הישן יפסיק לעבוד. קישורים לשירים ולגרסאות ימשיכו לעבוד.', 'החלף קישור', async () => { await revokeRecord(a); await publishWithStatus(a.id, 'נוצר קישור חדש'); render(); });
    if (k.startsWith('rs:')) { const s = songById(k.slice(3)); confirmSheet('לבטל את הקישור לשיר ' + s.title + '?', 'מי שקיבל אותו לא יוכל להאזין. ייווצר קישור חדש לשיר.', 'בטל קישור', async () => { await revokeRecord(s); await publishWithStatus(artistIdsOf(s), 'הקישור בוטל'); render(); }); }
    if (k.startsWith('rv:')) { const v = L.versions.find(x => x.id === k.slice(3)); const s = songById(v.songId); confirmSheet('לבטל את הקישור ל' + s.title + ' · ' + verLabel(v) + '?', 'מי שקיבל אותו לא יוכל להאזין. ייווצר קישור חדש לגרסה.', 'בטל קישור', async () => { await revokeRecord(v); await publishWithStatus(artistIdsOf(s), 'הקישור בוטל'); render(); }); }
  });
}

/* ---- upload ---- */
function keyOf(name) {
  return String(name).replace(/\.[a-z0-9]+$/i, '').toLowerCase().replace(/[_\-.]+/g, ' ')
    .replace(/\b(sketch|demo|rough|mix|master|mastered|final|ver|version|v\d+|\d+)\b/g, ' ').replace(/\s+/g, ' ').trim();
}
function guessType(name, song) {
  const n = name.toLowerCase();
  if (/master/.test(n)) return 'master'; if (/\bmix\b|mixed|_mix|mix_|mix\d/.test(n)) return 'mix'; if (/rough/.test(n)) return 'rough';
  if (song) { const v = versionsOf(song.id)[0]; if (v) return v.type; }
  return 'sketch';
}
const norm = t => String(t || '').trim().replace(/\s+/g, ' ').toLowerCase();
function findArtist(name) { const n = norm(name); return n ? L.artists.find(a => norm(a.name) === n) : null; }
function findSongFor(names, title) {
  const n = norm(title); if (!n) return null;
  const ids = names.map(findArtist).filter(Boolean).map(a => a.id);
  return L.songs.find(x => norm(x.title) === n && artistIdsOf(x).some(id => ids.includes(id))) || null;
}
function upArtists(u) { const list = u.artists.slice(); if (u.artistName.trim() && !list.some(n => norm(n) === norm(u.artistName))) list.push(u.artistName.trim()); return list; }
function nativeMatch(title, artist) {
  if (!NATIVE_DATA) return {};
  const t = norm(title), as = [].concat(artist || []).map(norm).filter(Boolean);
  const pb = (NATIVE_DATA.prodby || []).find(p => norm(p.title) === t && (!as.length || (p.artists || []).some(x => as.includes(norm(x)))));
  const dg = (NATIVE_DATA.demos || []).find(d => norm(d.title) === t);
  return { pb, dg };
}
function applyNative() {
  if (!L || !NATIVE_DATA) return;
  let any = false;
  for (const s of L.songs) {
    const m = nativeMatch(s.title, artistNamesOf(s)); let ch = false;
    if (m.pb && s.prodbyId !== m.pb.id) { s.prodbyId = m.pb.id; ch = true; }
    if (m.dg && s.demoId !== m.dg.id) { s.demoId = m.dg.id; ch = true; }
    const pb = s.prodbyId && (NATIVE_DATA.prodby || []).find(p => p.id === s.prodbyId);
    if (pb && s.stage !== 'production') { s.stage = 'production'; ch = true; }
    if (ch) { touch(s); any = true; }
  }
  if (any) save().then(render, () => {});
}
function nativeGuess(key) {
  if (!NATIVE_DATA || !key) return null;
  const d = (NATIVE_DATA.demos || []).find(x => (x.files || []).some(f => keyOf(f) === key) || norm(x.title) === key);
  if (d) { const pb = (NATIVE_DATA.prodby || []).find(p => p.demoId === d.id); return { title: d.title, artist: pb && pb.artists && pb.artists[0] ? pb.artists[0] : (d.artists || [])[(d.artists || []).length - 1] || '' }; }
  const p = (NATIVE_DATA.prodby || []).find(x => (x.files || []).some(f => keyOf(f) === key));
  return p ? { title: p.title, artist: (p.artists || [])[0] || '' } : null;
}
function queueFiles(files) {
  files = Array.from(files).filter(f => /\.mp3$/i.test(f.name) || f.type === 'audio/mpeg');
  if (!files.length) { toast('אפשר להעלות רק MP3'); return; }
  UI.queue = (UI.queue || []).concat(files);
  if (!UI.up || !UI.up.busy) startUpload(UI.queue.shift(), UI.tab === 'artist' ? UI.artist : null);
}
function startUpload(file, artistId) {
  const key = keyOf(file.name);
  const song = key ? L.songs.find(s => (s.aliases || []).includes(key) || norm(s.title) === key) : null;
  const pref = UI.pref || {}; UI.pref = null;
  const pSong = !song && pref.songId ? songById(pref.songId) : null;
  const s0 = song || pSong;
  const ng = !s0 ? nativeGuess(key) : null;
  // Artist only when it is clear: the file matched a song, or the upload started from a song. Otherwise empty.
  const a0 = artistById(pref.artistId);
  const artists = s0 ? artistNamesOf(s0) : ng && ng.artist ? [ng.artist] : a0 ? [a0.name] : [];
  UI.up = { file, key, artists, artistName: '', songName: s0 ? s0.title : (ng ? ng.title : ''), matched: !!song || !!ng, type: guessType(file.name, s0), note: '', busy: false, pct: 0, date: fileDateISO(file), dateEdited: false };
  go('upload');
}
function upSuggest(kind) {
  const u = UI.up; const q = norm(kind === 'artist' ? u.artistName : u.songName);
  const chosen = upArtists(u).map(norm);
  let pool;
  if (kind === 'artist') {
    pool = L.artists.filter(a => !a.archived).sort((x, y) => artistUpdated(y).localeCompare(artistUpdated(x))).map(a => a.name);
    if (NATIVE_DATA) (NATIVE_DATA.prodby || []).concat(NATIVE_DATA.demos || []).forEach(x => (x.artists || []).forEach(n => { if (n && !pool.some(p => norm(p) === norm(n))) pool.push(n); }));
    pool = pool.filter(n => !u.artists.some(c => norm(c) === norm(n)));
  } else {
    pool = [];
    chosen.forEach(an => { const a = findArtist(an); if (a) sortedSongs(a.id).forEach(x => { if (!pool.some(p => norm(p) === norm(x.title))) pool.push(x.title); }); });
    if (NATIVE_DATA) (NATIVE_DATA.prodby || []).concat(NATIVE_DATA.demos || []).forEach(x => { if ((x.artists || []).some(n => chosen.includes(norm(n))) && !pool.some(p => norm(p) === norm(x.title))) pool.push(x.title); });
  }
  const exact = pool.some(n => norm(n) === q);
  const list = exact ? [] : pool.filter(n => !q || norm(n).includes(q)).slice(0, 8);
  let hint;
  if (kind === 'artist') hint = !q || exact ? '' : 'אמן חדש · Enter להוספה';
  else { const sg = findSongFor(upArtists(u), u.songName); hint = !q ? '' : u.priv ? (sg ? 'גרסה פרטית · ' : 'שיר חדש · גרסה פרטית · ') + TYPES[u.type] : sg ? 'זה יהיה ' + TYPES[u.type] + ' ' + nextTn(sg.id, u.type, u.date) : 'שיר חדש · ' + TYPES[u.type] + ' 1'; }
  return '<div class="small" style="min-height:18px;padding:4px 4px 0">' + esc(hint) + '</div>' +
    (list.length ? '<div style="display:flex;flex-wrap:wrap;gap:6px;padding-top:4px">' + list.map(n => '<button class="chip" style="height:34px;font-size:14px;padding:0 12px;color:var(--ink)" data-a="' + (kind === 'artist' ? 'pickArtist' : 'pickSong') + '" data-id="' + esc(n) + '">' + esc(n) + '</button>').join('') + '</div>' : '');
}
function refreshSuggest() {
  const a = $('#sugA'), s = $('#sugS'), t = $('#tagsA'); if (a) a.innerHTML = upSuggest('artist'); if (s) s.innerHTML = upSuggest('song'); if (t) t.innerHTML = artistTags();
}
function artistTags() {
  return UI.up.artists.map((n, i) => '<span class="chip gold" style="display:inline-flex;align-items:center;gap:4px;height:34px;font-size:14px;padding:0 4px 0 12px">' + esc(n) +
    '<button data-a="unpickArtist" data-id="' + i + '" aria-label="הסר" style="width:28px;height:28px;font-size:18px;color:var(--gold)">×</button></span>').join('');
}
function viewUpload() {
  const u = UI.up;
  let h = '<div class="wrap"><h1 style="margin-bottom:16px">העלאת גרסה</h1>';
  h += '<label class="drop" for="file">' + '<span style="color:var(--acc)">' + IC.music + '</span><span class="grow">' +
    (u ? '<span dir="ltr" style="display:block;font-weight:700;text-align:right;overflow-wrap:anywhere">' + esc(u.file.name) + '</span><span class="small">' + (u.file.size / 1048576).toFixed(1) + 'MB</span>' : '<span style="font-weight:700">בחר קובץ MP3</span><span class="small" style="display:block">' + (isTouch() ? 'מ-Files או מ-Dropbox' : 'או גרור לכאן מ-Finder') + '</span>') +
    '</span><span style="color:var(--acc);font-size:14px">' + (u ? 'החלף' : '') + '</span></label><input id="file" type="file" accept=".mp3,audio/mpeg" multiple data-i="file" style="position:absolute;opacity:0;width:1px;height:1px;pointer-events:none">';
  if (!u) return h + '</div>';
  if (UI.queue && UI.queue.length) h += '<div class="small" style="margin:-6px 4px 12px">ועוד ' + UI.queue.length + ' קבצים בתור</div>';
  h += '<div class="field"><span>אמן</span><div id="tagsA" style="display:flex;flex-wrap:wrap;gap:6px">' + artistTags() + '</div><input class="in" data-i="artistName" value="' + esc(u.artistName) + '" placeholder="' + (u.artists.length ? 'הוסף אמן' : 'אמילי קופר') + '" autocomplete="off" enterkeyhint="done" aria-label="אמן"><div id="sugA">' + upSuggest('artist') + '</div></div>';
  h += '<div class="field"><span>שם השיר</span><input class="in" data-i="songName" value="' + esc(u.songName) + '" placeholder="ילדות רעות" autocomplete="off" aria-label="שם השיר"><div id="sugS">' + upSuggest('song') + '</div></div>';
  h += '<div class="field"><span>סוג</span><div class="seg" role="radiogroup">' + TYPE_ORDER.map(t => '<button role="radio" aria-checked="' + (u.type === t) + '" class="' + (u.type === t ? 'on' : '') + '" data-a="type" data-id="' + t + '">' + TYPES[t] + '</button>').join('') + '</div></div>';
  h += '<div class="field"><span>תאריך הגרסה</span>' + dateField('data-i="vdate"', u.date) + '</div>';
  h += '<label class="privrow"><input type="checkbox" data-i="upriv"' + (u.priv ? ' checked' : '') + '><span class="grow"><b>העלה כפרטית</b><span class="small" style="display:block">רק אתה תראה אותה, לא האמן</span></span></label>';
  h += '<div class="field"><span>הערה לאמן (לא חובה)</span><textarea class="in" data-i="note" placeholder="לדוגמה: פתחתי את הפזמון, מה דעתך על הכינורות?">' + esc(u.note) + '</textarea></div>';
  h += '<div id="uperr" class="small" style="color:var(--red);min-height:18px"></div>';
  if (u.busy) h += '<div class="progress"><b style="width:' + Math.round(u.pct * 100) + '%"></b></div>';
  h += '<button class="btn pri wide" data-a="doUpload"' + (u.busy ? ' disabled' : '') + '>' + (u.busy ? 'מעלה…' : 'העלה') + '</button></div>';
  return h;
}
async function doUpload() {
  const u = UI.up; if (!u || u.busy) return;
  const err = m => { const e = $('#uperr'); if (e) e.textContent = m; };
  if (!/\.mp3$/i.test(u.file.name) && u.file.type !== 'audio/mpeg') return err('אפשר להעלות רק MP3');
  const names = upArtists(u);
  if (!names.length) return err('צריך שם לאמן');
  if (!u.songName.trim()) return err('צריך שם לשיר בעברית');
  u.busy = true; u.pct = 0; render();
  try {
    const m0 = nativeMatch(u.songName, names);
    if (m0.pb) (m0.pb.artists || []).forEach(n => { if (!names.some(x => norm(x) === norm(n))) names.push(n); });
    const arts = names.map(n => {
      let x = findArtist(n);
      if (!x) { x = touch({ id: rid(10), name: n.trim().replace(/\s+/g, ' '), createdAt: nowISO() }); L.artists.push(x); }
      if (x.archived) { x.archived = false; touch(x); }
      return x;
    });
    const a = arts[0];
    let s = findSongFor(names, u.songName);
    if (!s) {
      s = { id: rid(10), title: u.songName.trim().replace(/\s+/g, ' '), aliases: [], stage: 'sketch', createdAt: nowISO() };
      if (m0.pb) { s.prodbyId = m0.pb.id; s.stage = 'production'; } if (m0.dg) s.demoId = m0.dg.id;
      setArtists(s, arts.map(x => x.id)); touch(s); L.songs.push(s);
    } else { const ids = artistIdsOf(s); if (arts.some(x => !ids.includes(x.id))) { setArtists(s, ids.concat(arts.map(x => x.id))); touch(s); } }
    if (u.key && !(s.aliases || []).includes(u.key)) { s.aliases = (s.aliases || []).concat(u.key); touch(s); }
    const n = L.versions.filter(x => x.songId === s.id).reduce((m, x) => Math.max(m, x.n || 0), 0) + 1;
    const v = { id: rid(10), songId: s.id, n, type: u.type, date: u.date || nowISO(), uploadedAt: nowISO(), ...(u.priv ? { private: true } : {}), path: '/audio/' + a.id + '/' + s.id + '/' + rid(8) + '.mp3', size: u.file.size, origName: u.file.name, notes: u.note.trim() ? [{ id: rid(8), date: nowISO(), text: u.note.trim() }] : [] };
    try { v.wave = await peaksFromFile(u.file); } catch (e) { console.error(e); }
    await dbxUpload(v.path, u.file, 'add', p => { u.pct = p * 0.85; const b = $('.progress b'); if (b) b.style.width = Math.round(u.pct * 100) + '%'; });
    touch(v); L.versions.push(v); touch(s);
    store.set('sl_lastArtist', a.id);
    for (const id of artistIdsOf(s)) await publishArtist(id);
    await save();
    UI.up = null; UI.open[s.id] = true; UI.song = s.id; UI.ver = null; go('artist', a.id);
    afterUpload(s, v);
    fetchSpace();
    if (UI.queue && UI.queue.length) startUpload(UI.queue.shift(), a.id);
  } catch (e) { console.error(e); u.busy = false; render(); err(isSpaceErr(e) ? SPACE_MSG : 'ההעלאה לא הצליחה. בדוק חיבור ונסה שוב.'); if (isSpaceErr(e)) fetchSpace(); }
}
function artistShareItems(s) {
  const arts = artistIdsOf(s).map(artistById).filter(a => a && songLinkFor(a, s));
  const one = arts.length === 1; const items = [];
  arts.forEach(a => { items.push(['copy:' + a.id, one ? 'העתק קישור' : 'העתק קישור ל' + a.name, IC.copy]); items.push(['send:' + a.id, one ? 'שלח קישור' : 'שלח ל' + a.name, IC.share]); });
  arts.forEach(a => items.push(['alt:' + a.id, one ? 'העתק קישור חלופי' : 'קישור חלופי ל' + a.name, IC.link]));
  return items;
}
function handleArtistShare(k, s) {
  const [act, id] = k.split(':'); const link = songLinkFor(artistById(id), s); if (!link) return false;
  if (act === 'copy') copyText(link); else if (act === 'send') shareLink(link);
  else if (act === 'alt') copyText(altLink(artistById(id).code + '!' + s.id), ALT_MSG); else return false;
  return true;
}
function afterUpload(s, v) {
  if (v.private) { toast('הועלה כגרסה פרטית'); return; }
  const items = artistShareItems(s);
  if (!items.length) { toast('הועלה. לאמן אין קישור פעיל'); return; }
  openSheet('<h3>הועלה: ' + esc(s.title + ' · ' + verLabel(v)) + '</h3>' + menuHtml(items) + '<button class="btn sec wide" data-s="x">סגור</button>', k => {
    closeSheet(); handleArtistShare(k, s);
  });
}

/* ---- drag & drop anywhere (Mac browser) ---- */
function setupDrop() {
  let n = 0;
  window.addEventListener('dragenter', e => { e.preventDefault(); n++; document.body.style.outline = '3px dashed var(--acc)'; document.body.style.outlineOffset = '-6px'; });
  window.addEventListener('dragleave', () => { if (--n <= 0) { n = 0; document.body.style.outline = ''; } });
  window.addEventListener('dragover', e => {
    e.preventDefault();
    // Highlight the version row a file would replace.
    const row = e.target && e.target.closest && e.target.closest('.vtr[data-a="dver"]');
    document.querySelectorAll('.vtr.dropon').forEach(r => { if (r !== row) r.classList.remove('dropon'); });
    if (row) row.classList.add('dropon');
  });
  ['dragleave', 'drop'].forEach(ev => window.addEventListener(ev, () => document.querySelectorAll('.vtr.dropon').forEach(r => r.classList.remove('dropon'))));
  window.addEventListener('drop', e => {
    e.preventDefault(); n = 0; document.body.style.outline = '';
    const fs = e.dataTransfer && e.dataTransfer.files; if (!fs || !fs.length) return;
    // One MP3 dropped on a version row: replace that version's file instead of uploading a new version.
    const row = e.target && e.target.closest && e.target.closest('.vtr[data-a="dver"]');
    if (row && fs.length === 1) { const v = L.versions.find(x => x.id === row.dataset.id); if (v) { askReplace(v, fs[0]); return; } }
    if (NATIVE) post({ action: 'dropDates' });   // the Mac app answers with the files' real creation dates
    queueFiles(fs);
  });
}

/* ---- events ---- */
function adminInput(e) {
  const k = e.target.dataset.i; if (!k) return;
  if (k === 'q') { UI.q = e.target.value; const pos = e.target.selectionStart; render(); const i = $('[data-i="q"]'); if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch (x) {} } return; }
  if (UI.up && k === 'note') UI.up.note = e.target.value;
  if (UI.up && (k === 'artistName' || k === 'songName')) {
    UI.up[k] = e.target.value; UI.up.matched = false;
    if (k === 'songName') { const sg = findSongFor(upArtists(UI.up), UI.up.songName); if (sg) UI.up.type = guessType(UI.up.file.name, sg); }
    refreshSuggest();
  }
}
function adminChange(e) {
  const k = e.target.dataset.i; if (!k) return;
  if (k === 'file') { if (e.target.files.length) queueFiles(e.target.files); return; }
  if (k === 'upriv' && UI.up) { UI.up.priv = e.target.checked; refreshSuggest(); return; }
  if (k === 'vdate' && UI.up) { const d = readDateField(e.target, UI.up.date); if (d) { UI.up.date = d; UI.up.dateEdited = true; refreshSuggest(); } return; }

}
function adminClick(e) {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const id = b.dataset.id; const act = b.dataset.a;
  switch (act) {
    case 'openArtist': go('artist', id); break;
    case 'dartist': UI.dview = 'artist'; UI.artist = id; UI.song = null; render(); break;
    case 'dview': UI.dview = id; UI.song = null; render(); break;
    case 'dsong': UI.song = id; UI.ver = null; UI.sel = []; render(); break;
    case 'dver': if (!e.target.closest('button')) selectVersion(id, e); break;
    case 'toggleVArch': UI.varch[id] = !UI.varch[id]; render(); break;
    case 'settings': settingsSheet(); break;
    case 'igfind': findIgPhotos(); break;
    case 'refreshPhotos': refreshPhotos(); break;
    case 'refresh': refreshApp(); break;
    case 'artistSort': store.set('sl_artistSort', id); render(); break;
    case 'openSong': openSong(songById(id)); break;
    case 'recentMore': UI.recentMax = (UI.recentMax || 30) + 30; render(); break;
    case 'recentSend': { const v = L.versions.find(x => x.id === id); if (v.private) { versionMenu(v); break; } const s = songById(v.songId); const items = artistShareItems(s);
      openSheet('<h3>' + esc(s.title + ' · ' + verLabel(v)) + '</h3>' + menuHtml(items), k => { closeSheet(); handleArtistShare(k, s); }); break; }
    case 'dcancel': UI.up = null; UI.queue = []; UI.tab = 'artist'; render(); break;
    case 'dnoteAdd': { const v = L.versions.find(x => x.id === UI.ver); const t = ($('#dnote') || {}).value; if (!v || !t || !t.trim()) break; const s = songById(v.songId); v.notes = (v.notes || []).concat({ id: rid(8), date: nowISO(), text: t.trim() }); touch(v); render(); publishWithStatus(artistIdsOf(s), 'ההערה נוספה').then(render); break; }
    case 'dnoteDel': { const v = L.versions.find(x => (x.notes || []).some(n => n.id === id)); if (!v) break; const s = songById(v.songId); v.notes = v.notes.filter(n => n.id !== id); touch(v); render(); publishWithStatus(artistIdsOf(s)).then(render); break; }
    case 'back': go('artists', null); break;
    case 'toggleArchive': UI.showArchive = !UI.showArchive; render(); break;
    case 'newArtist': askText('אמן חדש', '', 'שם האמן', async name => {
      const a = touch({ id: rid(10), name, createdAt: nowISO() }); L.artists.push(a); await save(); render();
      setTimeout(() => openSheet('<h3>תמונה ל' + esc(name) + '?</h3><p class="sub" style="margin:0 4px 14px">אפשר להביא את תמונת הפרופיל שלו מאינסטגרם. אפשר גם אחר כך, מהתפריט ⋯ של האמן.</p>' +
        menuHtml([['ig', 'הכנס שם משתמש באינסטגרם']]) + '<button class="btn sec wide" data-s="x">לא עכשיו</button>', k => { closeSheet(); if (k === 'ig') askInstagram(a); }), 300);
    }); break;
    case 'toggleSong': UI.open[id] = !UI.open[id]; render(); break;
    case 'play': playVersion(L.versions.find(x => x.id === id)); break;
    case 'verMenu': versionMenu(L.versions.find(x => x.id === id)); break;
    case 'verEdit': versionSheet(L.versions.find(x => x.id === id)); break;
    case 'songMenu': songMenu(songById(id)); break;
    case 'artistMenu': artistMenu(artistById(UI.artist)); break;
    case 'uploadFor': UI.pref = { artistId: UI.artist }; go('upload'); break;
    case 'type': if (UI.up) { UI.up.type = id; render(); } break;
    case 'pickArtist': if (UI.up) { if (!UI.up.artists.some(n => norm(n) === norm(id))) UI.up.artists.push(id); UI.up.artistName = ''; render(); } break;
    case 'unpickArtist': if (UI.up) { UI.up.artists.splice(+id, 1); render(); } break;
    case 'pickSong': if (UI.up) { UI.up.songName = id; const sg = findSongFor(upArtists(UI.up), id); if (sg) { UI.up.type = guessType(UI.up.file.name, sg); artistNamesOf(sg).forEach(n => { if (!UI.up.artists.some(x => norm(x) === norm(n))) UI.up.artists.push(n); }); } render(); } break;
    case 'doUpload': doUpload(); break;
  }
}
function askText(title, value, placeholder, cb, note) {
  openSheet('<h3>' + esc(title) + '</h3>' + (note ? '<p class="sub" style="margin:0 4px 10px">' + esc(note) + '</p>' : '') + '<input class="in" id="askin" value="' + esc(value) + '" placeholder="' + esc(placeholder) + '"><div style="height:12px"></div><div class="row"><button class="btn pri grow" data-s="ok">שמור</button><button class="btn sec" data-s="x">ביטול</button></div>', async k => {
    if (k === 'x') return closeSheet();
    const v = $('#askin').value.trim(); if (!v) return; closeSheet(); await cb(v);
  });
  setTimeout(() => { const i = $('#askin'); if (i) i.focus(); }, 30);
}
function confirmSheet(title, text, btn, cb) {
  openSheet('<h3>' + esc(title) + '</h3><p class="sub" style="margin:0 4px 14px">' + esc(text) + '</p><div class="row"><button class="btn grow" style="background:var(--red);color:var(--on)" data-s="ok">' + esc(btn) + '</button><button class="btn sec" data-s="x">ביטול</button></div>', async k => {
    closeSheet(); if (k === 'ok') { try { await cb(); } catch (e) { console.error(e); toast('הפעולה לא הצליחה'); } }
  });
}
function versionMenu(v) {
  const s = songById(v.songId); const items = [];
  if (v.code || v.private) { items.push(['copy', 'העתק קישור', IC.copy]); items.push(['send', 'שלח קישור', IC.share]); items.push(['alt', 'העתק קישור חלופי', IC.link]); }
  items.push(['dl', 'הורד MP3', IC.down]);
  if (v.code) items.push(['revokev', 'בטל את הקישור לגרסה', '', true]);
  openSheet('<h3>' + esc(s.title + ' · ' + verLabel(v)) + '</h3>' + menuHtml(items), async k => {
    closeSheet();
    if (k === 'copy' || k === 'send' || k === 'alt') {
      let c; try { c = await verCode(v); } catch (e) { toast('לא הצלחתי ליצור קישור'); return; }
      if (k === 'copy') copyText(verPageLink(c)); if (k === 'send') shareLink(verPageLink(c)); if (k === 'alt') copyText(altLink(c), ALT_MSG);
    }
    if (k === 'revokev') confirmSheet('לבטל את הקישור ל' + verLabel(v) + '?', 'מי שקיבל אותו לא יוכל יותר להאזין.' + (v.private ? '' : ' ייווצר קישור חדש לגרסה.'), 'בטל קישור', async () => { await revokeRecord(v); if (v.private) await save(); else await publishWithStatus(artistIdsOf(s)); toast('הקישור בוטל'); render(); });
    if (k === 'dl') { try { downloadMp3(await tempLink(v.path), fileName(s.title, v)); } catch (e) { toast(tr('ההורדה לא הצליחה', 'Download failed')); } }
  });
}
function versionSheet(v) {
  const s = songById(v.songId);
  const notes = (v.notes || []).map(n => '<div class="lnk" style="align-items:flex-start"><div class="grow"><div class="small">' + esc(fmtDate(n.date)) + '</div><div style="white-space:pre-wrap">' + esc(n.text) + '</div></div><button class="ib" data-s="delnote:' + n.id + '" aria-label="מחק הערה" style="color:var(--red);font-size:20px">×</button></div>').join('');
  openSheet('<h3>' + esc(s.title + ' · ' + verLabel(v)) + (v.archived ? ' <span class="chip">בארכיון</span>' : '') + '</h3>' +
    '<label class="privrow"><input type="checkbox" id="vpriv"' + (v.private ? ' checked' : '') + '><span class="grow"><b>פרטית</b><span class="small" style="display:block">רק אתה רואה אותה. לא האמן, ולא נספרת במספור</span></span></label>' +
    '<div class="field"><span>סוג</span><div class="seg">' + TYPE_ORDER.map(t => '<button class="' + (v.type === t ? 'on' : '') + '" data-s="type:' + t + '">' + TYPES[t] + '</button>').join('') + '</div></div>' +
    '<div class="field"><span>תאריך</span>' + dateField('id="vdate"', v.date) + '</div>' +
    '<div class="field"><span>הערות · ציבורי</span>' + (notes || '<div class="small" style="padding:4px">אין הערות</div>') + '<textarea class="in" id="newnote" placeholder="הערה חדשה"></textarea><button class="btn sec" data-s="addnote" style="margin-top:8px">הוסף הערה</button></div>' +
    menuHtml([['replace', 'החלף קובץ…'], ['arch', v.archived ? 'החזר מהארכיון' : 'העבר לארכיון'], ['delver', 'מחק גרסה', '', true]]) + '<button class="btn sec wide" data-s="x">סגור</button>', async k => {
      if (k === 'x') return closeSheet();
      if (k === 'replace') { closeSheet(); return askReplace(v); }
      if (k.startsWith('type:')) { v.type = k.slice(5); touch(v); versionSheet(v); render(); await publishWithStatus(artistIdsOf(s)); render(); return; }
      if (k === 'addnote') { const t = $('#newnote').value.trim(); if (!t) return; v.notes = (v.notes || []).concat({ id: rid(8), date: nowISO(), text: t }); touch(v); versionSheet(v); await publishWithStatus(artistIdsOf(s), 'ההערה נוספה'); render(); return; }
      if (k.startsWith('delnote:')) { const nid = k.slice(8); v.notes = (v.notes || []).filter(n => n.id !== nid); touch(v); versionSheet(v); await publishWithStatus(artistIdsOf(s)); render(); return; }
      if (k === 'arch') { closeSheet(); await archiveVersions([v], !v.archived); render(); return; }
      if (k === 'delver') confirmSheet('למחוק את ' + verLabel(v) + '?', 'הקובץ יימחק מ-Dropbox והגרסה תיעלם גם אצל האמן. אפשר במקום זה להעביר לארכיון.', 'מחק', async () => { await deleteVersions([v]); render(); });
    });
  const di = $('#vdate');
  if (di) di.addEventListener('change', async () => {
    const d = readDateField(di, v.date); if (!d || d === v.date) return;
    v.date = d; touch(v); versionSheet(v); render(); await publishWithStatus(artistIdsOf(s), 'התאריך עודכן'); render();
  });
  const pv = $('#vpriv');
  if (pv) pv.addEventListener('change', async () => { await setPrivate([v], pv.checked); versionSheet(v); render(); });
}
function songMenu(s) {
  const a = artistById(UI.artist) || artistById(artistIdsOf(s)[0]); const items = [];
  artistShareItems(s).forEach(i => items.push(i));
  if (s.code) { items.push(['listen', 'קישור להאזנה בלבד (להעברה)', IC.link]); items.push(['listenalt', 'קישור חלופי להאזנה בלבד', IC.link]); }
  items.push(['share', s.noShare ? 'אפשר לאמן לשתף את השיר' : 'אל תאפשר לאמן לשתף את השיר']);
  items.push(['rename', 'ערוך שם']);
  items.push(['stage', s.stage === 'production' ? 'סמן כסקיצה' : 'סמן כבהפקה']);
  items.push(['add', 'העלה גרסה חדשה']);
  if (s.code) items.push(['revoke', 'בטל את הקישור לשיר']);
  items.push(['del', 'מחק שיר', '', true]);
  openSheet('<h3>' + esc(s.title) + '</h3>' + menuHtml(items) + ((s.aliases || []).length ? '<div class="small" style="padding:0 6px 8px">שמות בקבצים: <span dir="ltr">' + esc(s.aliases.join(', ').toUpperCase()) + '</span></div>' : ''), async k => {
    closeSheet();
    if (handleArtistShare(k, s)) return;
    if (k === 'listen') copyText(songPageLink(s.code), 'קישור ההאזנה הועתק');
    if (k === 'listenalt') copyText(altLink(s.code), ALT_MSG);
    if (k === 'share') {
      if (s.noShare) { s.noShare = false; touch(s); await publishWithStatus(artistIdsOf(s), 'עכשיו אפשר לשתף את השיר'); render(); }
      else confirmSheet('לא לאפשר שיתוף של ' + s.title + '?', 'כפתורי השיתוף ייעלמו אצל האמן, וכל הקישורים לשיר ולגרסאות שלו שכבר הועברו יפסיקו לעבוד.', 'אל תאפשר', async () => {
        await revokeRecord(s); for (const v of versionsOf(s.id)) await revokeRecord(v);
        s.noShare = true; touch(s); await publishWithStatus(artistIdsOf(s), 'השיתוף כבוי'); render();
      });
    }
    if (k === 'rename') askText('שם השיר', s.title, '', async t => { s.title = t; touch(s); await publishWithStatus(artistIdsOf(s), 'השם עודכן'); render(); });
    if (k === 'stage') { s.stage = s.stage === 'production' ? 'sketch' : 'production'; touch(s); await save(); render(); }
    if (k === 'add') { UI.pref = { songId: s.id }; go('upload'); }
    if (k === 'revoke') { await revokeRecord(s); await publishWithStatus(artistIdsOf(s), 'נוצר קישור חדש לשיר'); render(); }
    if (k === 'del') confirmSheet('למחוק את ' + s.title + '?', 'כל הגרסאות שלו יימחקו מ-Dropbox ויעלמו גם אצל האמן.', 'מחק שיר', async () => {
      const ids = artistIdsOf(s);
      for (const v of allVersionsOf(s.id)) { await revokeLink(v.alink); await revokeLink(v.mlink); await delPath(v.path); if (v.mpath) await delPath(v.mpath.replace(/\/m\.json$/, '')); markDeleted(v.id); }
      await revokeLink(s.mlink); if (s.mpath) await delPath(s.mpath.replace(/\/m\.json$/, ''));
      L.versions = L.versions.filter(v => v.songId !== s.id); L.songs = L.songs.filter(x => x.id !== s.id); markDeleted(s.id);
      await publishWithStatus(ids, 'השיר נמחק'); render();
    });
  });
}
// Fix 43: the artist's pages in Hebrew or English. Song and version pages follow (English if any artist is).
function langSheet(a) {
  openSheet('<h3>שפת העמודים של ' + esc(a.name) + '</h3><p class="small" style="margin:0 0 10px">העמוד של האמן, השירים והגרסאות שלו (וגם התצוגה בוואטסאפ). ההערות ושמות השירים נשארים כמו שכתבת.</p>' +
    menuHtml([['he', 'עברית' + (a.lang !== 'en' ? ' ✓' : '')], ['en', 'English' + (a.lang === 'en' ? ' ✓' : '')]]), async k => {
      closeSheet(); const nv = k === 'en' ? 'en' : undefined; if ((a.lang || undefined) === nv) return;
      if (nv) a.lang = nv; else delete a.lang; touch(a);
      // Duet partners' song pages may change language too.
      const ids = new Set([a.id]); songsOf(a.id).forEach(s => artistIdsOf(s).forEach(id => ids.add(id)));
      await publishWithStatus(Array.from(ids), k === 'en' ? 'העמודים של ' + a.name + ' באנגלית' : 'העמודים של ' + a.name + ' בעברית'); render();
    });
}
function artistMenu(a) {
  const items = [];
  if (!a.revoked && a.code) { items.push(['copy', 'העתק קישור', IC.copy]); items.push(['send', 'שלח קישור', IC.share]); items.push(['alt', 'העתק קישור חלופי', IC.link]); }
  if (!a.revoked && a.code) items.push(['links', 'קישורים', IC.link]);
  if (NATIVE) items.push(['igfind', 'מצא באינסטגרם']);
  items.push(['ig', a.ig ? 'תמונה מאינסטגרם (@' + a.ig + ')' : 'תמונה מאינסטגרם']);
  if (a.ig) items.push(['igrefresh', 'רענן תמונה']);
  items.push(['gallery', 'בחר תמונה מהגלריה']);
  if (a.photo) items.push(['nophoto', 'הסר תמונה']);
  items.push(['rename', 'ערוך שם']);
  items.push(['lang', 'שפת העמוד: ' + (a.lang === 'en' ? 'English' : 'עברית')]);
  if (!a.revoked && a.code) items.push(['replace', 'החלף קישור']);
  if (a.revoked || !a.code) items.push(['newlink', 'צור קישור חדש']);
  else items.push(['revokeall', 'בטל את כל הקישורים', '', true]);
  items.push(['archive', a.archived ? 'החזר מהארכיון' : 'העבר לארכיון']);
  items.push(['del', 'מחק אמן', '', true]);
  openSheet('<h3>' + esc(a.name) + '</h3>' + menuHtml(items), async k => {
    closeSheet();
    if (k === 'copy') copyText(pageLink(a.code)); if (k === 'send') shareLink(pageLink(a.code));
    if (k === 'alt') copyText(altLink(a.code), ALT_MSG);
    if (k === 'links') artistLinksSheet(a);
    if (k === 'lang') langSheet(a);
    if (k === 'ig') askInstagram(a);
    if (k === 'igfind') findIgPhotos(a);
    if (k === 'igrefresh') fetchIgPhoto(a, a.ig);
    if (k === 'gallery') pickPhoto(a);
    if (k === 'nophoto') { delete a.photo; delete a.ig; touch(a); await save(); await publishWithStatus(a.id, 'התמונה הוסרה'); render(); }
    if (k === 'rename') askText('שם האמן', a.name, '', async t => { a.name = t; touch(a); await publishWithStatus(a.id, 'השם עודכן'); render(); });
    if (k === 'replace') confirmSheet('להחליף את הקישור של ' + a.name + '?', 'הקישור הישן יפסיק לעבוד. קישורים לשירים ולגרסאות ימשיכו לעבוד.', 'החלף קישור', async () => { await revokeRecord(a); await publishWithStatus(a.id, 'נוצר קישור חדש'); render(); });
    if (k === 'newlink') { a.revoked = false; touch(a); await publishWithStatus(a.id, 'נוצר קישור חדש'); render(); }
    if (k === 'revokeall') confirmSheet('לבטל את כל הקישורים של ' + a.name + '?', 'הקישור שלה וכל הקישורים לשירים ולגרסאות יפסיקו לעבוד. קישור חדש ייווצר רק כשתבקש.', 'בטל הכול', async () => { setSaving(true); try { await revokeAll(a); toast('כל הקישורים בוטלו'); } finally { setSaving(false); } render(); });
    if (k === 'archive') { a.archived = !a.archived; touch(a); await save(); go('artists', null); }
    if (k === 'del') confirmSheet('למחוק את ' + a.name + '?', 'כל השירים, הגרסאות והקישורים יימחקו לגמרי מ-Dropbox.', 'מחק אמן', async () => {
      setSaving(true);
      try {
        await revokeAll(a);
        const others = new Set();
        for (const s of songsOf(a.id)) {
          const rest = artistIdsOf(s).filter(id => id !== a.id);
          if (rest.length) { setArtists(s, rest); touch(s); rest.forEach(id => others.add(id)); continue; }
          for (const v of allVersionsOf(s.id)) { await delPath(v.path); if (v.mpath) await delPath(v.mpath.replace(/\/m\.json$/, '')); markDeleted(v.id); }
          if (s.mpath) await delPath(s.mpath.replace(/\/m\.json$/, '')); markDeleted(s.id);
          L.versions = L.versions.filter(v => v.songId !== s.id); L.songs = L.songs.filter(x => x.id !== s.id);
        }
        if (a.mpath) await delPath(a.mpath.replace(/\/m\.json$/, ''));
        L.artists = L.artists.filter(x => x.id !== a.id); markDeleted(a.id);
        await save(); for (const id of others) await publishArtist(id); toast('האמן נמחק');
      } finally { setSaving(false); }
      go('artists', null);
    });
  });
}

/* =====================================================================
   BOOT
   ===================================================================== */
function splash() {
  $('#app').innerHTML = '<div class="splash"><img src="icons/icon-192.png" alt=""><div style="font-size:26px;font-weight:800" dir="ltr">Slaylist</div><div class="sub" dir="ltr">by STUDIO MIRI</div><a class="small" href="./?app" style="margin-top:30px;color:var(--mut)">כניסה</a></div>';
}
const hash = location.hash.replace(/^#/, '');
const qs = new URLSearchParams(location.search);
const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
if (hash) startViewer(hash);
else if (qs.has('app') || qs.has('code') || qs.has('error') || store.get('sl_refresh') || standalone) startAdmin();
else splash();
window.addEventListener('hashchange', () => location.reload());
})();
