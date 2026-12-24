/* 文章页：AI 解读、思维导图、追问。解读先取大家共用的，没有才生成；追问只存在自己的浏览器里 */
(() => {
const box = document.getElementById('ai'); if (!box || !window.XXAI) return;
const { id, book, title } = box.dataset, P = XXPrompts;
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
const btn = (text, cls, fn) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = fn; return b; };
const article = () => ({ book, title, text: document.getElementById('text').innerText.trim() });
const NAME = { read: '解读', map: '思维导图' };

/* ---------- 自己的记录 ---------- */
const STORE = 'xx-ai-notes';
const notes = () => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { return {}; } };
const mine = notes()[id] || {};
mine.turns ||= [];
function keep() {
  const all = notes(); all[id] = { ...mine, turns: mine.turns.slice(-30), at: Date.now() };
  const ids = Object.keys(all).sort((a, b) => all[b].at - all[a].at);
  for (let n = 40; n > 0; n = n >> 1) {
    try { localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(ids.slice(0, n).map(k => [k, all[k]])))); return; } catch (e) {}
  }
}

/* ---------- 界面 ---------- */
const bar = el('div', 'ai-bar'), pane = el('div', 'ai-pane'), state = el('p', 'ai-state'), out = el('div', 'ai-out'), foot = el('div', 'ai-foot');
const talk = el('div', 'ai-talk'), form = el('form', 'ai-ask'), ta = el('textarea'), sendB = el('button', 'btn', '发送');
const tabs = { read: btn('AI 解读', '', () => toggle('read')), map: btn('AI 思维导图', '', () => toggle('map')) };
const gear = btn('模型设置', 'ai-gear', () => XXAI.settings());
state.setAttribute('role', 'status'); pane.hidden = true;
ta.rows = 2; ta.maxLength = 800; ta.placeholder = '追问，或写下你的想法一起讨论'; ta.setAttribute('aria-label', '追问或想法');
form.append(ta, sendB); bar.append(tabs.read, tabs.map, gear); pane.append(state, out, foot, talk, form); box.append(bar, pane);
const paintGear = () => { gear.textContent = '模型：' + XXAI.label(); gear.title = '点击更换模型'; };
paintGear(); addEventListener('xxai', () => { paintGear(); if (view && !busy) footer(); });

let view = '', busy = null;
const have = {}; /* read / map -> { text, model, at, own } */
for (const k of ['read', 'map']) if (mine[k]) have[k] = { ...mine[k], own: true };

const say = (text, spin) => { state.textContent = text; state.hidden = !text; state.classList.toggle('spin', !!spin); };
function rich(parent, text) {
  let ul = null;
  const inline = (n, s) => { s.split(/\*\*(.+?)\*\*/).forEach((t, i) => t && n.append(i % 2 ? el('b', '', t) : t)); return n; };
  for (const raw of text.split('\n')) {
    const s = raw.trim(); if (!s) { ul = null; continue; }
    const h = s.match(/^#+\s*(.+)/), l = s.match(/^(?:[-*•]|\d+[.、])\s+(.+)/);
    if (h) { ul = null; parent.append(el('h3', '', h[1].replace(/\*\*/g, ''))); }
    else if (l) { if (!ul) parent.append(ul = el('ul')); ul.append(inline(el('li'), l[1])); }
    else { ul = null; parent.append(inline(el('p'), s)); }
  }
}
function draw(kind, text) {
  out.replaceChildren();
  if (kind === 'read') return rich(out, text);
  const tree = P.tree(text);
  if (tree) out.append(mapView(tree)); else if (!busy) rich(out, text);
}
function footer() {
  foot.replaceChildren();
  const h = have[view]; if (!h) return;
  foot.append(el('span', '', `由 AI（${h.model || '未知模型'}）生成${h.at ? '于 ' + h.at : ''}，可能有错，请对照原文。${h.own ? '这份只有你能看到。' : ''}`));
  const own = XXAI.own();
  if (own) foot.append(btn(`用 ${own.model} 重新${view === 'read' ? '解读' : '画'}`, '', () => make(view, own)));
  if (h.own) foot.append(btn('看大家共用的那份', '', () => { delete have[view]; delete mine[view]; keep(); show(view); }));
  foot.append(btn('复制', '', async e => { const b = e.target; try { await navigator.clipboard.writeText(h.text); b.textContent = '已复制'; } catch (x) { b.textContent = '复制失败'; } }));
}
function toggle(kind) {
  if (busy) { if (busy.kind === kind) return; busy.ctl.abort(); busy = null; }
  if (view === kind) { view = ''; pane.hidden = true; mark(); return; }
  show(kind);
}
const mark = () => { for (const k in tabs) tabs[k].setAttribute('aria-expanded', String(view === k)); };
async function show(kind) {
  view = kind; pane.hidden = false; mark(); out.replaceChildren(); foot.replaceChildren();
  if (have[kind]) return done(kind);
  const my = busy = { kind, ctl: new AbortController() };
  say('正在查有没有现成的' + NAME[kind] + '…', true);
  const hit = await XXAI.shared(kind, id); if (busy !== my) return;
  busy = null;
  if (hit.text) { have[kind] = hit; return done(kind); }
  if (hit.on) return make(kind);
  /* 本站免费模型没开通，或服务暂时不可用时，用自己的模型 */
  const own = XXAI.own();
  if (own) return make(kind, own);
  const off = await XXAI.siteOn(); if (view !== kind || busy) return;
  say(off ? '暂时取不到解读，请稍后再试。' : XXAI.MSG.site_off);
  if (!off) XXAI.settings('', 'openrouter');
}
function done(kind) { say(''); draw(kind, have[kind].text); footer(); }
async function make(kind, own) {
  busy?.ctl.abort();
  const my = busy = { kind, ctl: new AbortController() }, signal = my.ctl.signal;
  foot.replaceChildren(btn('停止', '', () => my.ctl.abort())); out.replaceChildren();
  say(own ? `${own.model} 正在读这一篇…` : '还没有人解读过这一篇，AI 正在读，完成后其他人也能直接看到…', true);
  let last = 0;
  const onText = ({ text }) => {
    if (busy !== my || kind === 'map' && Date.now() - last < 400) return;
    last = Date.now(); say(kind === 'map' ? '正在画…' : '正在写…', true); draw(kind, text);
  };
  try {
    let r;
    if (own) r = { ...await XXAI.call(own, P[kind](article()), { signal, onText, modelTier: 'default' }), at: new Date().toLocaleDateString('sv'), own: true };
    else r = await fromSite(kind, signal, onText, my);
    if (busy !== my) return;
    busy = null;
    if (r.truncated) r.text += kind === 'read' ? '\n\n（内容过长，后面被截断了）' : '';
    if (kind === 'map' && !P.tree(r.text)) { say('这次画得不完整，请再试一次。'); return retry(kind, own); }
    have[kind] = { text: r.text, model: r.model, at: r.at || new Date().toLocaleDateString('sv'), own: !!own };
    if (own) { mine[kind] = { text: r.text, model: r.model, at: have[kind].at }; keep(); }
    done(kind);
  } catch (e) {
    if (busy !== my) return;
    busy = null; say(XXAI.explain(e));
    if (e.text && kind === 'read') draw(kind, e.text);
    retry(kind, own);
  }
}
function retry(kind, own) {
  foot.replaceChildren(btn('再试一次', '', () => make(kind, own)));
  const mineToo = !own && XXAI.own();
  if (mineToo) foot.append(btn(`改用 ${mineToo.model}`, '', () => make(kind, mineToo)));
  foot.append(btn('模型设置', '', () => XXAI.settings()));
}
/* 同一篇同时只生成一次：别人正在生成时等他的结果 */
async function fromSite(kind, signal, onText, my) {
  for (let i = 0; ; i++) {
    try { return await XXAI.site({ kind, id }, { signal, onText }); }
    catch (e) { if (e.code !== 'pending' || i >= 40) throw e; }
    if (busy === my) say(XXAI.MSG.pending, true);
    await new Promise(ok => { const t = setTimeout(ok, 4000); signal.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); });
    if (signal.aborted) throw Object.assign(new Error(), { code: 'cancelled' });
  }
}

/* ---------- 追问 ---------- */
let asking = null;
function bubble(t) { const b = el('div', t.role === 'user' ? 'me' : 'it'); if (t.role === 'user') b.textContent = t.content; else rich(b, t.content); talk.append(b); return b; }
function drawTalk() {
  talk.replaceChildren(); mine.turns.forEach(bubble);
  if (mine.turns.length) talk.append(btn('清空这段对话', 'ai-clear', () => { asking?.abort(); mine.turns = []; keep(); drawTalk(); }));
}
drawTalk();
/* 只带最近几轮，控制用量 */
function recent() {
  const t = mine.turns.slice(-9);
  while (t.length && t[0].role !== 'user') t.shift();
  return t;
}
form.onsubmit = async e => {
  e.preventDefault();
  if (asking) { asking.abort(); return; }
  const q = ta.value.trim(); if (!q) return;
  const own = XXAI.own();
  if (!own && !await XXAI.siteOn()) return XXAI.settings(XXAI.MSG.site_off, 'openrouter');
  mine.turns.push({ role: 'user', content: q }); drawTalk(); ta.value = '';
  const a = el('div', 'it spin', '正在想…'); talk.append(a);
  const ctl = asking = new AbortController(); sendB.textContent = '停止';
  const o = { signal: ctl.signal, modelTier: 'default', onText: ({ text }) => { a.className = 'it'; a.replaceChildren(); rich(a, text); } };
  try {
    const r = await (own ? XXAI.call(own, [{ role: 'system', content: P.ask(article(), have.read?.text) }, ...recent()], o) : XXAI.site({ kind: 'ask', id, turns: recent() }, o));
    if (mine.turns.length) { mine.turns.push({ role: 'assistant', content: r.text }); keep(); drawTalk(); }
  } catch (err) {
    if (mine.turns.length) { mine.turns.pop(); drawTalk(); if (!ta.value) ta.value = q; talk.append(el('p', 'ai-state', XXAI.explain(err))); }
  } finally { asking = null; sendB.textContent = '发送'; }
};
ta.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } };

/* ---------- 思维导图：横向树，点节点可收起 ---------- */
const NS = 'http://www.w3.org/2000/svg', HUE = ['#c5372a', '#1f7a66', '#a8721a', '#3b6ea5', '#7d5a9e', '#4e7d2f', '#a0506b'];
const svgEl = (tag, attrs, parent) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); parent?.append(n); return n; };
const FONT = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
const width = s => [...s].reduce((w, c) => w + (c.charCodeAt(0) < 256 ? .56 : 1), 0);
function wrapText(s, max) {
  const lines = ['']; let w = 0;
  for (const c of s) { const x = width(c); if (w + x > max && !/[，。、；：）》」！？]/.test(c)) { lines.push(''); w = 0; } lines[lines.length - 1] += c; w += x; }
  return lines;
}
/* 切换深浅色后重画，颜色才跟得上 */
let repaint = () => {};
new MutationObserver(() => repaint()).observe(document.documentElement, { attributeFilter: ['data-theme'] });
function mapView(tree) {
  const wrap = el('div', 'ai-map'), scroll = el('div', 'ai-scroll'), tools = el('div', 'ai-tools');
  const shut = new Set(); let svg;
  const paint = () => {
    const css = getComputedStyle(document.documentElement), ink = css.getPropertyValue('--ink').trim(), bg = css.getPropertyValue('--card').trim();
    const cols = []; let y = 12;
    /* 先量每个节点的大小，再从叶子往上排 */
    const place = (n, d, hue) => {
      const fs = d ? d === 1 ? 16 : 14 : 18, lines = wrapText(n.t, d ? 15 : 9), lh = fs * 1.45;
      const b = { n, d, hue, fs, lines, lh, w: Math.max(...lines.map(width)) * fs + (d < 2 ? 24 : 8), h: lines.length * lh + (d < 2 ? 14 : 6), kids: [] };
      cols[d] = Math.max(cols[d] || 0, b.w);
      if (!shut.has(n)) b.kids = n.c.map((k, i) => place(k, d + 1, d ? hue : HUE[i % HUE.length]));
      if (b.kids.length) {
        b.y = (b.kids[0].y + b.kids[b.kids.length - 1].y) / 2;
        const over = b.h / 2 - (b.y - b.kids[0].top);
        if (over > 0) { const move = k => { k.y += over; k.top += over; k.kids.forEach(move); }; b.kids.forEach(move); b.y += over; y += over; }
        b.top = Math.min(b.y - b.h / 2, b.kids[0].top); y = Math.max(y, b.y + b.h / 2 + 10);
      } else { b.top = y; b.y = y + b.h / 2; y += b.h + (d < 2 ? 14 : 8); }
      return b;
    };
    const root = place(tree, 0, '#c5372a'), xs = [12];
    cols.forEach((w, i) => { xs[i + 1] = xs[i] + w + 44; });
    const W = Math.ceil(xs[cols.length] - 20), H = Math.ceil(y + 4);
    svg = svgEl('svg', { xmlns: NS, viewBox: `0 0 ${W} ${H}`, width: W, height: H, 'font-family': FONT, role: 'img', 'aria-label': tree.t + '的思维导图' });
    svgEl('rect', { width: W, height: H, fill: bg }, svg);
    const links = svgEl('g', { fill: 'none', 'stroke-width': 1.8 }, svg);
    const draw = b => {
      const x = xs[b.d], g = svgEl('g', {}, svg);
      if (b.d < 2) svgEl('rect', { x, y: b.y - b.h / 2, width: b.w, height: b.h, rx: 7, fill: b.hue }, g);
      else svgEl('line', { x1: x, x2: x + b.w, y1: b.y + b.h / 2, y2: b.y + b.h / 2, stroke: b.hue, 'stroke-width': 1.4, opacity: .6 }, g);
      b.lines.forEach((s, i) => { svgEl('text', { x: x + (b.d < 2 ? 12 : 4), y: b.y - (b.lines.length / 2 - i - .72) * b.lh, 'font-size': b.fs, 'font-weight': b.d < 2 ? 600 : 400, fill: b.d < 2 ? '#fff' : ink }, g).textContent = s; });
      const at = k => k.d < 2 ? k.y : k.y + k.h / 2, x2 = x + b.w;
      b.kids.forEach(k => { const a = at(b), z = at(k), kx = xs[k.d], m = (x2 + kx) / 2; svgEl('path', { d: `M${x2} ${a}C${m} ${a} ${m} ${z} ${kx} ${z}`, stroke: k.hue, opacity: .6 }, links); draw(k); });
      if (b.d && b.n.c.length) {
        const flip = () => { shut.has(b.n) ? shut.delete(b.n) : shut.add(b.n); paint(); };
        if (shut.has(b.n)) { svgEl('circle', { cx: x2 + 11, cy: at(b), r: 9, fill: b.hue }, g); svgEl('text', { x: x2 + 11, y: at(b) + 4, 'font-size': 11, fill: '#fff', 'text-anchor': 'middle' }, g).textContent = b.n.c.length; }
        g.style.cursor = 'pointer'; g.onclick = flip; g.setAttribute('tabindex', 0); g.setAttribute('role', 'button'); g.setAttribute('aria-expanded', String(!shut.has(b.n)));
        g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } };
      }
    };
    draw(root); scroll.replaceChildren(svg);
  };
  const big = btn('全屏看', '', () => {
    const d = el('dialog', 'ai-full'), x = btn('关闭', '', () => d.close());
    d.append(x, scroll); d.onclose = () => { wrap.prepend(scroll); d.remove(); }; document.body.append(d); d.showModal();
  });
  const png = btn('存为图片', '', async () => {
    try {
      const { width: { baseVal: { value: w } }, height: { baseVal: { value: h } } } = svg, k = Math.min(2, 8000 / Math.max(w, h));
      const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg)); await img.decode();
      const c = el('canvas'); c.width = w * k; c.height = h * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise(ok => c.toBlob(ok)), a = el('a'); a.href = URL.createObjectURL(blob); a.download = `${book}-${title}-思维导图.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) { png.textContent = '没能存成图片'; }
  });
  tools.append(big, png, el('span', '', '点分支可收起或展开'));
  wrap.append(scroll, tools); paint(); repaint = paint;
  return wrap;
}
})();
