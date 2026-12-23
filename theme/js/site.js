(() => {
const root = document.documentElement, base = document.body.dataset.base.replace(/\/?$/, '/');
const save = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
const $ = s => document.querySelector(s);

$('[data-theme-toggle]').onclick = () => {
  const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches;
  save('xx-theme', root.dataset.theme = dark ? 'light' : 'dark');
};
const size = $('[data-size-toggle]');
if (size) size.onclick = () => save('xx-size', root.dataset.size = { m: 'l', l: 's', s: 'm' }[root.dataset.size || 'm']);

/* 搜索：打开时才取标题表，输入后才按需取全文索引分片 */
const dlg = $('#search'), input = $('#sq'), out = $('#sr');
let titles, full, seq = 0;
const el = (tag, text, parent) => { const n = document.createElement(tag); if (text) n.textContent = text; if (parent) parent.append(n); return n; };
const loadTitles = () => titles ??= fetch(base + 'search/titles.json').then(r => { if (!r.ok) throw 0; return r.json(); }).catch(() => { titles = null; return null; });
const loadFull = () => full ??= import(new URL(base + 'pagefind/pagefind.js', location.href)).then(async m => { await m.options({ excerptLength: 40 }); return m; }).catch(() => { full = null; return null; });
const open = () => { if (!dlg.open) dlg.showModal(); input.select(); loadTitles(); };
document.querySelectorAll('[data-search]').forEach(b => b.onclick = open);
addEventListener('keydown', e => {
  if (e.key === '/' && !/INPUT|TEXTAREA/.test(e.target.tagName) || e.key === 'k' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); open(); }
});
dlg.onclick = e => { if (e.target === dlg) dlg.close(); };
$('#search form').onsubmit = e => { if (e.submitter && e.submitter.type === 'submit' && document.activeElement !== input) return; e.preventDefault(); };
$('#search form button').onclick = e => { e.preventDefault(); dlg.close(); };

function row(parent, url, title, sub) {
  const a = el('a', '', parent); a.href = url; el('b', title, a); if (sub) el('small', sub, a); return a;
}
async function run() {
  const my = ++seq, q = input.value.trim();
  if (!q) { out.replaceChildren(); return; }
  const t = await loadTitles(); if (my !== seq) return;
  out.replaceChildren();
  const byTitle = el('section', '', out), byText = el('section', '', out);
  if (t) {
    const books = t.books.filter(b => b[0].includes(q)).slice(0, 6), ch = t.chapters.filter(c => c[0].includes(q));
    if (books.length + ch.length) el('h3', '书名与篇名', byTitle);
    books.forEach(b => row(byTitle, base + b[1], b[0], b[2]));
    ch.slice(0, 8).forEach(c => row(byTitle, base + c[1], c[0], t.books[c[2]][0]));
  }
  const status = el('h3', '正在搜索正文…', byText);
  const pf = await loadFull(); if (my !== seq) return;
  if (!pf) { status.textContent = '正文搜索暂时不可用，只显示书名与篇名的结果。'; return; }
  try {
    const res = (await pf.search(q)).results; if (my !== seq) return;
    /* 分词会带出不连续的结果，先列出原文里确实连续出现这个词的 */
    const data = await Promise.all(res.slice(0, 24).map(r => r.data())); if (my !== seq) return;
    const plain = s => s.replace(/\s+/g, '');
    const exact = d => plain(d.content || '').includes(plain(q));
    const list = [...data.filter(exact), ...data.filter(d => !exact(d))].slice(0, 12);
    status.textContent = list.length ? '正文' : (byTitle.children.length ? '正文里没有找到' : '没有找到，换个词试试');
    list.forEach(d => { const a = row(byText, d.url, d.meta.title, d.meta.book); excerpt(el('p', '', a), d, q); });
  } catch (e) { if (my === seq) status.textContent = '正文搜索出错了，请再试一次。'; }
}
function excerpt(p, d, q) {
  const c = d.content || '', i = c.indexOf(q);
  if (i < 0) { p.innerHTML = d.excerpt; return; }
  p.append((i > 24 ? '…' : '') + c.slice(Math.max(0, i - 24), i)); el('mark', q, p); p.append(c.slice(i + q.length, i + q.length + 50) + '…');
}
let timer; input.oninput = () => { clearTimeout(timer); timer = setTimeout(run, 220); };
})();
