// RSS 订阅源。/daily.xml 是每日一卦，六十四天一轮；/feed.xml 是每日一篇：
// 每天北京时间 6 点换一篇，保留最近 20 天。
// 书里的篇章没有发布日期，所以按日期定篇：先选书，再选篇，同一天算出来的总是同一篇，不用每天重新部署。
// 数据由 hooks/site.py 在构建时写到 feed-data/。
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const DAY = 864e5, SHIFT = 2 * 36e5, KEEP = 20;
const dir = join(process.cwd(), "feed-data");
let data, hexagrams;
// 选篇和条目编号沿用旧域名算，换域名后阅读器不会把旧条目当成新的
const OLD = "https://xuanxue.vercel.app/";
const old = (url) => OLD + url.slice(data.url.length);

const hash = (s) => createHash("sha1").update(s).digest("hex");
// 取哈希最小的一项：以后增删书或篇章，已推送过的日子基本不变
const lowest = (list, seed, key) =>
  list.map((x) => [hash(seed + key(x)), x]).reduce((a, b) => (b[0] < a[0] ? b : a))[1];
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const label = (day) => new Date(day * DAY).toISOString().slice(0, 10);

// 避开前 20 天的首选书，让订阅源里的书尽量不重样
function pick(books, day) {
  const first = (d) => lowest(books, label(d), (b) => b.key).key;
  const recent = new Set(Array.from({ length: KEEP }, (_, i) => first(day - 1 - i)));
  const rest = books.filter((b) => !recent.has(b.key));
  const book = lowest(rest.length ? rest : books, label(day), (b) => b.key);
  return { book, chapter: lowest(book.chapters, label(day), (c) => old(c.url)) };
}

const when = (day) => new Date(day * DAY - SHIFT).toUTCString();
const load = () => (data ??= JSON.parse(readFileSync(join(dir, "index.json"), "utf8")));

// 首页的「今日一卦」（theme/js/home.js）用同一个算法
const hexOf = (day) => (day * 37 + 11) % 64;
function renderDaily(now) {
  load();
  hexagrams ??= JSON.parse(readFileSync(join(dir, "gua.json"), "utf8"));
  const today = Math.floor((now + SHIFT) / DAY);
  const items = Array.from({ length: 7 }, (_, i) => {
    const day = today - i, h = hexagrams[hexOf(day)];
    const html = `<h2>白话摘要</h2><p>${esc(h.gist)}</p><h2>占到此卦怎么看</h2><p>${esc(h.ask)}</p><p>以上由 AI 依据原文撰写，请以原文为准。</p><h2>原文</h2>${h.html}<p><a href="${esc(data.url)}gua/">心里有事想问？去摇一卦</a></p>`;
    return `<item>
<title>${esc(`今日一卦：${h.title}`)}</title>
<link>${esc(h.url)}</link>
<guid isPermaLink="false">gua ${label(day)}</guid>
<pubDate>${when(day)}</pubDate>
<description>${esc(h.gist)}</description>
<content:encoded><![CDATA[${html.replaceAll("]]>", "]]]]><![CDATA[>")}]]></content:encoded>
</item>`;
  });
  return channel("每日一卦", "每天一卦：白话摘要、怎么看，附《易经》原文", "daily.xml", today, items);
}

function render(now) {
  load();
  const today = Math.floor((now + SHIFT) / DAY);
  const items = Array.from({ length: KEEP }, (_, i) => {
    const day = today - i;
    const { book, chapter } = pick(data.books, day);
    const html = readFileSync(join(dir, chapter.id + ".html"), "utf8");
    const from = `<p>出自<a href="${esc(book.url)}">《${esc(book.name)}》</a> · ${esc(book.cat)}</p>`;
    return `<item>
<title>${esc(`${chapter.title}｜${book.name}`)}</title>
<link>${esc(chapter.url)}</link>
<guid isPermaLink="false">${label(day)} ${esc(old(chapter.url))}</guid>
<pubDate>${when(day)}</pubDate>
<category>${esc(book.cat)}</category>
<description>${esc(chapter.desc)}</description>
<content:encoded><![CDATA[${(html + from).replaceAll("]]>", "]]]]><![CDATA[>")}]]></content:encoded>
</item>`;
  });
  return channel("每日一篇", `每天从${data.site}的典籍里选一篇原文`, "feed.xml", today, items);
}

function channel(name, desc, file, today, items) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${esc(data.site)} · ${name}</title>
<link>${esc(data.url)}</link>
<description>${esc(desc)}</description>
<language>zh-CN</language>
<lastBuildDate>${when(today)}</lastBuildDate>
<ttl>360</ttl>
<atom:link href="${esc(data.url)}${file}" rel="self" type="application/rss+xml"/>
${items.join("\n")}
</channel>
</rss>
`;
}

module.exports = (req, res) => {
  const daily = new URL(req.url, "http://x").searchParams.has("daily");
  const xml = (daily ? renderDaily : render)(Date.now());
  res.setHeader("Content-Type", "application/rss+xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=1800, stale-while-revalidate=3600");
  res.end(xml);
};
module.exports.render = render;
module.exports.renderDaily = renderDaily;
