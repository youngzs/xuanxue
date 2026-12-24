/* 观象问卦的分享图：在浏览器里画成 PNG，不上传。二维码矩阵由 hooks/site.py 构建时算好 */
window.XXShare = (() => {
const W = 1080, H = 1440, INK = '#ece5d3', MUTE = '#a3ada6', ZHU = '#e5493b', JADE = '#7cc6b0';
const BRUSH = '"Ma Shan Zheng","STKaiti","KaiTi",serif', SERIF = '"Noto Serif SC","Songti SC","SimSun",serif';
const NAME = { yj: '周易', bazi: '八字', ziwei: '紫微斗数', qimen: '奇门遁甲', fs: '八宅', xk: '玄空飞星', cezi: '测字', face: '面相' };
const el = (tag, css, text) => { const n = document.createElement(tag); if (css) n.style.cssText = css; if (text) n.textContent = text; return n; };
let conf, dlg, img, box, row, say, save, send, cur, blob, seq = 0;

/* 按宽度折行，标点不放在行首 */
function wrap(g, s, max, lines) {
  const out = [''];
  for (const c of s) {
    if (g.measureText(out[out.length - 1] + c).width > max && !/[，。、；：！？”」）]/.test(c)) out.push('');
    out[out.length - 1] += c;
  }
  if (out.length > lines) { out.length = lines; out[lines - 1] = out[lines - 1].slice(0, -1) + '…'; }
  return out;
}
/* 从大到小试字号，直到放得下 */
function fit(g, s, max, lines, size, min, font) {
  for (; ; size -= 4) { g.font = `${size}px ${font}`; const l = wrap(g, s, max, 99); if (l.length <= lines || size <= min) return { size, lines: wrap(g, s, max, lines) }; }
}
function hexagram(g, [label, name, bin, mv], cx, y, w) {
  g.fillStyle = MUTE; g.font = `30px ${SERIF}`; g.fillText(label, cx, y);
  const h = w * .085, gap = w * .065;
  for (let k = 0; k < 6; k++) {
    const yy = y + 34 + (5 - k) * (h + gap); g.fillStyle = mv.includes(k) ? '#ff7a68' : INK;
    if (bin[k] === '1') g.fillRect(cx - w / 2, yy, w, h);
    else { g.fillRect(cx - w / 2, yy, w * .43, h); g.fillRect(cx + w * .07, yy, w * .43, h); }
  }
  g.fillStyle = INK; g.font = `72px ${BRUSH}`; g.fillText(name, cx, y + 34 + 6 * (h + gap) + 76);
}
async function draw(showOwn) {
  const d = cur, c = el('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), all = JSON.stringify(d) + '周易八字紫微斗数奇门遁甲八宅玄空飞星测字面相观象问卦玄学宝典';
  /* 毛笔字体按字分片下载，最多等三秒，等不到就用系统楷体 */
  await Promise.race([Promise.all([`72px "Ma Shan Zheng"`, `30px "Noto Serif SC"`].map(f => document.fonts.load(f, all))).catch(() => {}), new Promise(ok => setTimeout(ok, 3000))]);
  const bg = g.createRadialGradient(W / 2, 480, 60, W / 2, 480, 1100); bg.addColorStop(0, '#18362f'); bg.addColorStop(.6, '#0d1513'); bg.addColorStop(1, '#0b0f0e');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#33433d'; g.lineWidth = 2; g.strokeRect(36, 36, W - 72, H - 72);
  g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  g.fillStyle = ZHU; g.fillRect(84, 84, 72, 72); g.fillStyle = '#fff4ea'; g.font = `50px ${BRUSH}`; g.textAlign = 'center'; g.fillText('易', 120, 138);
  g.textAlign = 'left'; g.fillStyle = INK; g.font = `48px ${BRUSH}`; g.fillText('观象问卦', 178, 137);
  g.textAlign = 'right'; g.fillStyle = MUTE; g.font = `28px ${SERIF}`; g.fillText(`${NAME[d.k]} · ${new Date(d.ts).toLocaleDateString('zh-CN')}`, W - 84, 132);
  g.textAlign = 'center';
  let y = 236;
  const own = showOwn && (d.q ? '问：' + d.q : ''), ownB = showOwn && d.card?.own;
  if (own) { const f = fit(g, own, W - 200, 2, 36, 28, SERIF); g.fillStyle = INK; f.lines.forEach((s, i) => g.fillText(s, W / 2, y + i * f.size * 1.45)); }
  const text = d.poem || d.line;
  y = text ? 310 : 420;
  if (d.hex) {
    if (d.hex.length > 1) { hexagram(g, d.hex[0], 300, y, 300); hexagram(g, d.hex[1], 780, y, 300); g.fillStyle = ZHU; g.font = `64px ${BRUSH}`; g.fillText('之', W / 2, y + 190); }
    else hexagram(g, d.hex[0], W / 2, y, 340);
  } else {
    const f = fit(g, d.card.big.replace(/\d/g, n => '〇一二三四五六七八九'[n]), W - 200, 1, [...d.card.big].length < 3 ? 280 : 170, 80, BRUSH);
    g.fillStyle = INK; f.lines.forEach(s => g.fillText(s, W / 2, y + 230));
    g.fillStyle = JADE; const s = fit(g, d.card.sub, W - 200, 1, 38, 24, SERIF); g.fillText(s.lines[0], W / 2, y + 320);
    if (ownB) { g.fillStyle = INK; const o = fit(g, ownB, W - 200, 1, 50, 30, BRUSH); g.fillText(o.lines[0], W / 2, y + 392); }
  }
  /* 断语：有 AI 签语就用签语，否则用经文的主断句 */
  y = 816;
  if (text) {
    g.fillStyle = '#33433d'; g.fillRect(W / 2 - 40, y - 46, 80, 2);
    /* 四句的签语排成两行 */
    const four = text.match(/[^，。；！？]+[，。；！？]*/g) || [], two = four.length === 4 && [four[0] + four[1], four[2] + four[3]];
    let f = fit(g, two ? two[0].length > two[1].length ? two[0] : two[1] : text, W - 220, two ? 1 : 3, d.poem ? 64 : 54, 36, BRUSH);
    if (two && f.lines[0].endsWith('…')) f = fit(g, text, W - 220, 3, 64, 36, BRUSH); else if (two) f.lines = two;
    g.font = `${f.size}px ${BRUSH}`; g.fillStyle = INK;
    f.lines.forEach((s, i) => g.fillText(s, W / 2, y + 44 + i * f.size * 1.4));
    g.fillStyle = MUTE; g.font = `26px ${SERIF}`;
    g.fillText(d.poem ? `${d.luck ? d.luck + ' · ' : ''}AI 依盘所写的签语` : '《周易》原文', W / 2, y + 100 + (f.lines.length - 1) * f.size * 1.4);
  }
  const qr = conf.qr[d.k], n = qr.length, s = Math.floor(268 / (n + 4)), size = s * (n + 4), x0 = 84, y0 = H - 84 - size;
  g.fillStyle = '#fff'; g.fillRect(x0, y0, size, size); g.fillStyle = '#000';
  qr.forEach((r, i) => [...r].forEach((v, j) => { if (v === '1') g.fillRect(x0 + (j + 2) * s, y0 + (i + 2) * s, s, s); }));
  g.textAlign = 'left'; const tx = x0 + size + 34;
  g.fillStyle = INK; g.font = `50px ${BRUSH}`; g.fillText(conf.site, tx, y0 + 72);
  g.fillStyle = JADE; g.font = `30px ${SERIF}`; g.fillText(conf.host, tx, y0 + 128);
  g.fillStyle = MUTE; g.font = `26px ${SERIF}`; g.fillText('扫码自己也起一卦，还能对照典籍原文', tx, y0 + 180); g.fillText('传统文化体验，仅供娱乐与自我反思', tx, y0 + 220);
  return c;
}
async function paint() {
  const my = ++seq; say.textContent = '正在画图…'; save.disabled = send.disabled = true;
  try {
    const c = await draw(box.checked); if (my !== seq) return;
    /* 用 data 地址，微信里才能长按保存 */
    img.src = c.toDataURL('image/png'); img.hidden = false;
    blob = await new Promise(ok => c.toBlob(ok, 'image/png')); if (my !== seq) return;
    const f = file(); send.hidden = !(navigator.canShare && navigator.canShare({ files: [f] }));
    say.textContent = cur.poem || cur.line ? '手机上也可以长按图片保存。' : '先请 AI 解读，图上会多一句签语。';
    save.disabled = send.disabled = false;
  } catch (e) { if (my === seq) say.textContent = '图没有画成功，请再试一次。'; }
}
const file = () => new File([blob], `${conf.site}-${NAME[cur.k]}.png`, { type: 'image/png' });
function build() {
  const B = 'min-height:44px;padding:0 20px;border-radius:999px;border:1px solid #3c4c46;background:none;color:#ece5d3;font:inherit;cursor:pointer';
  dlg = el('dialog', 'width:min(420px,calc(100vw - 24px));max-height:calc(100dvh - 24px);margin:auto;padding:16px;border:1px solid #2a3531;border-radius:14px;background:#121916;color:#ece5d3;font:15px/1.6 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;overflow:auto');
  dlg.setAttribute('aria-label', '分享图');
  img = new Image(W, H); img.alt = '分享图预览'; img.style.cssText = 'display:block;width:auto;max-width:100%;height:auto;max-height:58dvh;margin:0 auto;border-radius:8px'; img.hidden = true;
  row = el('label', 'display:flex;gap:8px;align-items:center;margin:12px 0 0;min-height:32px;cursor:pointer'); box = el('input', 'width:18px;height:18px'); box.type = 'checkbox'; box.onchange = paint; row.append(box, el('span'));
  say = el('p', 'margin:8px 0;color:#a3ada6;min-height:1.6em'); say.setAttribute('role', 'status');
  const acts = el('div', 'display:flex;flex-wrap:wrap;gap:10px'), close = el('button', B, '关闭');
  save = el('button', B + ';background:#c5372a;border-color:#c5372a;color:#fff;font-weight:600', '保存图片'); send = el('button', B, '发给朋友');
  save.onclick = () => { const a = el('a'); a.href = URL.createObjectURL(blob); a.download = file().name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  send.onclick = () => navigator.share({ files: [file()] }).catch(() => {});
  close.onclick = () => dlg.close(); dlg.onclick = e => { if (e.target === dlg) dlg.close(); };
  acts.append(save, send, close); dlg.append(img, row, say, acts); document.body.append(dlg);
}
return async data => {
  if (!conf) { const r = await fetch('/js/share.json'); if (!r.ok) throw 0; conf = await r.json(); }
  if (!dlg) build();
  cur = data; box.checked = false; img.hidden = true;
  const what = [data.q && '我问的事', data.card?.own && '四柱八字（会透露出生时间）'].filter(Boolean).join('和');
  row.style.display = what ? 'flex' : 'none'; row.lastChild.textContent = '图上写出' + what;
  dlg.showModal(); await paint();
};
})();
