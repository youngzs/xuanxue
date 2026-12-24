/* 大模型设定：文章解读和观象问卦共用。
   XXAI.sample(input, {signal, onText, modelTier, images, site}) -> {text, truncated, model}
   除「本站免费」和智谱外，key 只存在浏览器里，请求由浏览器直接发给各家接口 */
window.XXAI = (() => {
const KEY = 'xx-ai-v1', OLD = 'guanxiang-api-v1', PKCE = 'xx-ai-pkce';
const API = new URL('../api/ai', document.currentScript.src).href;
const SDK = 'https://esm.sh/@anthropic-ai/sdk@1.21.0';
const effort = (a, b, c) => t => ({ reasoning_effort: { quick: a, complex: c }[t] || b });
const PROVIDERS = {
  site: { name: '本站免费模型（不用注册）', hint: '不用填 key，由本站提供，每人每天有次数限制，不能看照片。你的问题会经本站服务器转给模型厂商，本站不保存。' },
  openrouter: { name: 'OpenRouter（可免费，登录后自动填好）', base: 'https://openrouter.ai/api/v1', models: ['z-ai/glm-5.3:free', 'openrouter/free', 'google/gemma-4-31b-it:free', 'deepseek/deepseek-v4.1-flash-1214', 'openai/gpt-6.2-sol', 'anthropic/claude-opus-5.6'], images: true, url: 'https://openrouter.ai/settings/keys',
    hint: '点下面的按钮登录 OpenRouter 并同意授权，key 会自动填好。名字带 :free 的模型不花钱，每天约 50 次。', extra: t => ({ reasoning: { effort: { quick: 'low', complex: 'high' }[t] || 'medium' } }) },
  zhipu: { name: '智谱 GLM（有免费模型）', base: 'https://open.bigmodel.cn/api/paas/v4', models: ['glm-4.7-flash', 'glm-4-flash-250414', 'glm-4.6v-flash'], url: 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys', invite: 'https://www.bigmodel.cn/invite?icode=CypSOtSu8EMQR9JStvXnnLC%2Fk7jQAKmT1mpEiZXXnFw%3D',
    inviteText: '还没有账号？用本站的邀请链接注册', inviteNote: '（邀请链接：注册并完成实名认证后，你和站长各得 2000 万 GLM-5.3-Flash Tokens，以智谱活动规则为准。不想用邀请，直接去官网注册也一样能用免费模型。）',
    hint: '国内手机号即可注册，glm-4.7-flash 免费。智谱的接口不允许网页直接调用，所以你的 key 会经本站服务器转发，本站不保存。', relay: 'zhipu', extra: t => ({ thinking: { type: t === 'complex' ? 'enabled' : 'disabled' } }) },
  deepseek: { name: 'DeepSeek', base: 'https://api.deepseek.com', models: ['deepseek-flash', 'deepseek-v4-pro'], url: 'https://platform.deepseek.com/api_keys', hint: '按用量付费，价格很低，需要先充值。',
    extra: t => t === 'quick' ? { thinking: { type: 'disabled' } } : { thinking: { type: 'enabled' }, reasoning_effort: t === 'complex' ? 'high' : 'low' } },
  openai: { name: 'OpenAI', base: 'https://api.openai.com/v1', models: ['gpt-6-luna', 'gpt-6.1-terra', 'gpt-6.2-sol', 'gpt-6.3-astra'], images: true, url: 'https://platform.openai.com/api-keys', hint: '按用量付费。', extra: effort('low', 'medium', 'high') },
  anthropic: { name: 'Claude（Anthropic）', base: 'https://api.anthropic.com', models: ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-fable-5-2'], images: true, askBase: true, url: 'https://platform.claude.com/settings/keys', hint: '按用量付费。' },
  gemini: { name: 'Google Gemini（有免费额度）', base: 'https://generativelanguage.googleapis.com/v1beta/openai', models: ['gemini-3.8-flash', 'gemini-3.6-flash'], images: true, url: 'https://aistudio.google.com/apikey', hint: '有免费额度，部分地区不能直接访问。', extra: effort('low', 'medium', 'high') },
  qwen: { name: '通义千问（阿里百炼）', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', models: ['qwen3.8-flash', 'qwen3.7-plus', 'qwen4-max'], url: 'https://bailian.console.aliyun.com/?tab=model#/api-key', hint: '新用户实名后，每个模型一般有 90 天内有效的免费额度，用完按量付费。', extra: t => ({ enable_thinking: t !== 'quick' }) },
  kimi: { name: 'Kimi（月之暗面）', base: 'https://api.moonshot.cn/v1', models: ['kimi-k3.1-pro'], url: 'https://platform.kimi.com/console/api-keys', hint: '按用量付费。', extra: effort('low', 'high', 'max') },
  siliconflow: { name: '硅基流动', base: 'https://api.siliconflow.cn/v1', models: ['THUDM/GLM-Z1-9B-0414'], url: 'https://cloud.siliconflow.cn/account/ak', hint: '有免费的小模型，其他模型按用量付费，模型名以官网为准。' },
  custom: { name: '其他（兼容 OpenAI 接口）', base: '', models: [], askBase: true, images: true, hint: '填写接口地址和模型名，例如中转服务或自己部署的模型。接口需要允许网页直接调用。' },
};
const MSG = {
  auth: 'key 无效或没有权限，请在「模型设置」里检查。', bad_request: '接口拒绝了这次请求，请在「模型设置」里检查模型名称。', no_credit: '账户余额不足，请到厂商网站充值，或换一个免费模型。',
  rate_limited: '调用太频繁，或已到用量上限，请稍后再试，或在「模型设置」里换一个模型。', too_fast: '点得太快了，请过一分钟再试。', day_limit: '你今天的免费次数用完了。明天再来，或在「模型设置」里登录 OpenRouter，继续免费使用。',
  site_limit: '本站今天的免费额度用完了。明天再来，或在「模型设置」里登录 OpenRouter，继续免费使用。', site_off: '本站免费模型暂未开通。请在「模型设置」里登录 OpenRouter 免费使用，或填写自己的 key。', busy: '免费模型正忙，请稍等一会儿再试。',
  network: '连不上模型接口。请检查网络，或在「模型设置」里换一家。', sdk_load: '调用模型的程序没有加载成功，请检查网络后再试。', refused: '模型没有回答这个问题，换个问法试试。', empty_completion: '这次没有得到内容，请再试一次。',
  upstream_error: '连接中断了，可以再试一次。', prompt_too_large: '内容太长，请缩短后再试。', no_key: '还没有设置模型。请点「模型设置」选择一个。', cancelled: '已停止。', pending: '有人正在解读这一篇，请稍等。', forbidden: '请求被拒绝，请刷新页面再试。', no_article: '没有找到这一篇的原文，请刷新页面再试。',
};
const fail = (code, more) => Object.assign(new Error(code), { code }, more);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };

/* ---------- 保存 ---------- */
function load() {
  for (const st of [sessionStorage, localStorage]) {
    try { const v = JSON.parse(st.getItem(KEY)); if (v && PROVIDERS[v.p]) return { p: v.p, c: v.c || {}, where: st === localStorage ? 'local' : 'session' }; } catch (e) {}
  }
  for (const st of [localStorage, sessionStorage]) {
    try { const o = JSON.parse(st.getItem(OLD)); if (o && o.key) return { p: 'anthropic', c: { anthropic: { key: o.key, base: o.base, model: o.model } }, where: st === localStorage ? 'local' : 'session' }; } catch (e) {}
  }
  return { p: 'site', c: {}, where: 'local' };
}
function save(s) {
  try {
    for (const st of [localStorage, sessionStorage]) { st.removeItem(KEY); st.removeItem(OLD); }
    (s.where === 'session' ? sessionStorage : localStorage).setItem(KEY, JSON.stringify({ p: s.p, c: s.c }));
    dispatchEvent(new Event('xxai')); return true;
  } catch (e) { return false; }
}
function current(s = load()) {
  const d = PROVIDERS[s.p], c = s.c[s.p] || {};
  return { id: s.p, ...d, base: (d.askBase && c.base || d.base || '').replace(/\/+$/, ''), key: c.key || '', model: c.model || d.models?.[0] || '' };
}
const own = () => { const c = current(); return c.id !== 'site' && c.key && c.model && c.base ? c : null; };

/* ---------- 调用 ---------- */
let onP;
const siteOn = () => onP ??= fetch(API).then(r => r.json()).then(j => !!j.on).catch(() => { onP = null; return false; });

async function readSSE(res, onText) {
  let text = '', end = '', rest = '', model = '', saved = false;
  const show = () => text.replace(/^\s*<think>[\s\S]*?(<\/think>\s*|$)/, '');
  const line = l => {
    if (!l.startsWith('data:')) return;
    let o; try { o = JSON.parse(l.slice(5)); } catch (e) { return; }
    if (o.error) throw fail(MSG[o.error.code] ? o.error.code : 'upstream_error', { detail: o.error.message });
    if (o.model) model = o.model;
    if (o.saved) saved = true;
    const ch = o.choices?.[0]; if (!ch) return;
    if (ch.delta?.content) { text += ch.delta.content; const t = show(); if (t) onText?.({ text: t }); }
    if (ch.finish_reason) end = ch.finish_reason;
  };
  try {
    const rd = res.body.getReader(), dec = new TextDecoder();
    for (;;) {
      const { value, done } = await rd.read(); if (done) break;
      rest += dec.decode(value, { stream: true });
      const lines = rest.split(/\r?\n/); rest = lines.pop(); lines.forEach(line);
    }
    line(rest);
  } catch (e) { e.text = show(); throw e; }
  const out = show();
  if (/filter|sensitive/.test(end)) throw fail('refused', { text: out });
  if (!end) throw fail('upstream_error', { text: out });
  if (!out.trim()) throw fail('empty_completion');
  return { text: out, truncated: end === 'length', model, saved };
}
const wrap = e => e.code && MSG[e.code] ? e : fail(e.name === 'AbortError' ? 'cancelled' : 'network', { text: e.text, detail: e.name === 'AbortError' ? '' : e.message });
async function errOf(r) {
  let j = null; try { j = await r.json(); if (Array.isArray(j)) j = j[0]; } catch (e) {}
  const x = j?.error || {}, st = r.status;
  if (MSG[x.code]) return fail(x.code, { status: st });
  const code = st === 401 || st === 403 || st === 400 && /api.?key/i.test(x.message) ? 'auth' : st === 402 ? 'no_credit' : st === 429 ? 'rate_limited' : st === 413 ? 'prompt_too_large' : st >= 500 ? 'upstream_error' : 'bad_request';
  return fail(code, { status: st, detail: String(x.message || j?.message || '').slice(0, 160) });
}
/* 本站接口：命中已存的解读时返回 JSON，否则是流 */
async function site(body, o = {}) {
  try {
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: o.signal });
    if (!r.ok) throw await errOf(r);
    if ((r.headers.get('content-type') || '').includes('json')) return { ...await r.json(), saved: true };
    return await readSSE(r, o.onText);
  } catch (e) { throw wrap(e); }
}
const shared = (kind, id) => fetch(`${API}?kind=${kind}&id=${id}`).then(r => r.ok ? r.json() : {}).catch(() => ({}));

async function b64(b) {
  const u = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b); });
  return u.slice(u.indexOf(',') + 1);
}
async function openai(c, turns, o) {
  let msgs = turns.map(t => ({ role: t.role, content: t.content }));
  if (o.images?.length) {
    const imgs = await Promise.all(o.images.map(async b => ({ type: 'image_url', image_url: { url: `data:${b.type || 'image/jpeg'};base64,${await b64(b)}` } })));
    const first = msgs.findIndex(m => m.role === 'user');
    msgs = msgs.map((m, i) => i === first ? { role: 'user', content: [...imgs, { type: 'text', text: m.content }] } : m);
  }
  const url = c.relay ? `${API}?relay=${c.relay}` : c.base + '/chat/completions';
  const send = (model, extra) => fetch(url, { method: 'POST', signal: o.signal, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + c.key }, body: JSON.stringify({ model, messages: msgs, stream: true, ...extra }) });
  const extra = c.extra?.(o.modelTier);
  let r = await send(c.model, extra);
  /* 自己填的模型不一定支持思考深浅的参数，去掉再试一次 */
  if (r.status === 400 && extra) r = await send(c.model);
  /* 免费模型会下架或拥挤，换成 OpenRouter 自动挑选的免费模型 */
  if (c.id === 'openrouter' && /:free$/.test(c.model) && [404, 429, 502, 503].includes(r.status)) r = await send('openrouter/free');
  if (!r.ok) throw await errOf(r);
  const out = await readSSE(r, o.onText);
  return { ...out, model: out.model || c.model };
}
let sdkP;
const sdk = () => sdkP ??= import(SDK).then(m => m.default || m.Anthropic).catch(() => { sdkP = null; throw fail('sdk_load'); });
async function anthropic(c, turns, o) {
  const Anthropic = await sdk();
  const client = new Anthropic({ apiKey: c.key, baseURL: c.base, dangerouslyAllowBrowser: true, maxRetries: 1 });
  const system = turns.filter(t => t.role === 'system').map(t => t.content).join('\n\n');
  let messages = turns.filter(t => t.role !== 'system').map(t => ({ role: t.role, content: t.content }));
  if (o.images?.length) {
    const imgs = await Promise.all(o.images.map(async b => ({ type: 'image', source: { type: 'base64', media_type: b.type || 'image/jpeg', data: await b64(b) } })));
    messages = messages.map((m, i) => i ? m : { role: 'user', content: [...imgs, { type: 'text', text: m.content }] });
  }
  const p = { model: c.model, max_tokens: 16000, messages, output_config: { effort: { quick: 'low', complex: 'high' }[o.modelTier] || 'medium' } };
  if (system) p.system = system;
  if (/^claude-(fable-5-[12]|opus-5(-[56])?|sonnet-5-[56])$/.test(c.model)) { p.betas = ['server-side-fallback-2026-07-01']; p.fallbacks = 'default'; }
  let text = '';
  try {
    const stream = client.beta.messages.stream(p, { signal: o.signal });
    for await (const ev of stream) if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') { text += ev.delta.text; o.onText?.({ text }); }
    const fin = await stream.finalMessage();
    if (fin.stop_reason === 'refusal') throw fail('refused');
    if (!text.trim()) throw fail('empty_completion');
    return { text, truncated: fin.stop_reason === 'max_tokens', model: fin.model || c.model };
  } catch (e) {
    if (e.code && MSG[e.code]) { e.text = text; throw e; }
    const st = e?.status, n = e?.name || '';
    const code = /Abort/.test(n) || o.signal?.aborted ? 'cancelled' : st === 401 || st === 403 ? 'auth' : st === 429 || st === 529 ? 'rate_limited' : st === 413 ? 'prompt_too_large' : st === 400 || st === 404 ? 'bad_request' : st ? 'upstream_error' : 'network';
    throw fail(code, { text, detail: e?.error?.error?.message || e?.message || '' });
  }
}
async function call(c, input, o = {}) {
  const turns = typeof input === 'string' ? [{ role: 'user', content: input }] : input;
  try { return await (c.id === 'anthropic' ? anthropic : openai)(c, turns, o); } catch (e) {
    const x = wrap(e);
    /* OpenAI 拒绝无效的 key 时不带跨域头，浏览器只会报连不上 */
    if (x.code === 'network' && c.id === 'openai') x.detail = '也可能是 key 不正确';
    throw x;
  }
}
/* 观象问卦用：按当前设定返回一个可调用的函数，没有可用的模型时返回 null */
async function sampler() {
  const c = own();
  const fn = c ? (input, o) => call(c, input, o)
    : current().id === 'site' && await siteOn() ? (input, o) => site({ kind: 'chat', turns: typeof input === 'string' ? [{ role: 'user', content: input }] : input }, o) : null;
  if (fn) fn.limits = async () => ({ images: !!c?.images || /4\.6v/.test(c?.model || '') });
  return fn;
}

/* ---------- 设置窗口 ---------- */
const CSS = `.xxai{width:min(520px,calc(100vw - 24px));max-height:88vh;overflow:auto;padding:22px;border:1px solid var(--line);border-radius:12px;background:var(--card,var(--bg2));color:var(--ink);font:15px/1.6 system-ui,"PingFang SC","Microsoft YaHei",sans-serif}
.xxai::backdrop{background:#0b0f0eb3}.xxai h2{margin:0 0 12px;font-size:19px}.xxai p{margin:8px 0;color:var(--mute);font-size:14px}
.xxai label{display:block;margin:12px 0 0;font-size:14px;color:var(--mute)}
.xxai input,.xxai select{display:block;width:100%;height:42px;margin-top:4px;padding:0 10px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--ink);font:15px system-ui,sans-serif}
.xxai .acts{display:flex;flex-wrap:wrap;gap:10px;margin-top:16px}.xxai button{min-height:42px;padding:0 16px;border:1px solid var(--line);border-radius:6px;background:none;color:var(--ink);font:15px system-ui,sans-serif;cursor:pointer}
.xxai button.main{background:#c5372a;border-color:#c5372a;color:#fff;font-weight:600}.xxai .wide{width:100%;margin-top:12px}.xxai a{color:var(--jade)}.xxai .say{min-height:1.6em;color:var(--ink)}.xxai [hidden]{display:none}`;
let ui;
function build() {
  document.head.append(el('style', '', CSS));
  const d = el('dialog', 'xxai'); d.setAttribute('aria-label', '模型设置');
  const field = (name, node) => { const l = el('label', '', name); l.append(node); return l; };
  const input = (type, id) => { const i = el('input'); i.type = type; i.id = id; i.spellcheck = false; i.autocomplete = 'off'; return i; };
  const btn = (t, cls) => { const b = el('button', cls, t); b.type = 'button'; return b; };
  const pick = el('select'), hint = el('p'), login = btn('登录 OpenRouter，自动填好 key', 'main wide'), key = input('password', 'xxaiKey'), base = input('url', 'xxaiBase'), model = input('text', 'xxaiModel');
  const list = el('datalist'); list.id = 'xxaiModels'; model.setAttribute('list', list.id);
  const where = el('select'); [['local', '保存在这台设备（下次打开还在）'], ['session', '只在这个标签页有效（公用电脑请选这个）']].forEach(([v, t]) => { const o = el('option', '', t); o.value = v; where.append(o); });
  for (const [id, p] of Object.entries(PROVIDERS)) { const o = el('option', '', p.name); o.value = id; pick.append(o); }
  const get = el('a', '', '去官网申请 key'); get.target = '_blank'; get.rel = 'noopener';
  const getP = el('p'); getP.append(get);
  const inv = el('a'), invNote = el('span'), invP = el('p'); inv.target = '_blank'; inv.rel = 'noopener sponsored'; invP.append(inv, invNote);
  const fKey = field('API key', key), fBase = field('接口地址', base), fModel = field('模型（可以改成别的）', model), fWhere = field('保存方式', where), say = el('p', 'say'); say.setAttribute('role', 'status');
  const acts = el('div', 'acts'), ok = btn('保存', 'main'), test = btn('测试连接'), clear = btn('清除这家的 key'), close = btn('关闭');
  acts.append(ok, test, clear, close);
  d.append(el('h2', '', '模型设置'), field('用哪一家的模型', pick), hint, login, invP, getP, fKey, fBase, fModel, list, fWhere, say, acts);
  document.body.append(d);
  let s;
  const paint = async () => {
    const p = PROVIDERS[s.p], c = s.c[s.p] || {}, free = s.p === 'site';
    pick.value = s.p; hint.textContent = p.hint; login.hidden = s.p !== 'openrouter'; getP.hidden = !p.url; if (p.url) get.href = p.url;
    invP.hidden = !p.invite; if (p.invite) { inv.href = p.invite; inv.textContent = p.inviteText; invNote.textContent = p.inviteNote; }
    [fKey, fModel, fWhere, clear].forEach(n => n.hidden = free); fBase.hidden = !p.askBase;
    key.value = c.key || ''; base.value = c.base || p.base || ''; model.value = c.model || p.models?.[0] || ''; where.value = s.where;
    list.replaceChildren(...(p.models || []).map(m => { const o = el('option'); o.value = m; return o; }));
    say.textContent = '';
    if (free && !await siteOn() && s.p === 'site') say.textContent = '本站免费模型暂未开通，请先选 OpenRouter，登录后即可免费使用。';
  };
  const read = () => {
    if (s.p === 'site') return true;
    const p = PROVIDERS[s.p], c = { key: key.value.trim(), model: model.value.trim() };
    if (p.askBase) c.base = base.value.trim();
    if (!c.key) { say.textContent = '请先填写 API key。'; key.focus(); return false; }
    if (!c.model) { say.textContent = '请填写模型名称。'; model.focus(); return false; }
    if (p.askBase && !/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)([:/]|$)/i.test(c.base)) { say.textContent = '接口地址要以 https:// 开头。'; base.focus(); return false; }
    s.c[s.p] = c; s.where = where.value; return true;
  };
  pick.onchange = () => { s.p = pick.value; paint(); };
  ok.onclick = () => { if (!read()) return; say.textContent = save(s) ? '已保存。' : '浏览器不允许保存，请检查是否开了无痕模式。'; if (say.textContent === '已保存。') setTimeout(() => d.close(), 500); };
  clear.onclick = () => { delete s.c[s.p]; const was = s.p; s.p = 'site'; save(s); s.p = was; paint(); say.textContent = '已从这个浏览器清除。'; };
  close.onclick = () => d.close();
  d.onclick = e => { if (e.target === d) d.close(); };
  login.onclick = () => connect().catch(() => { say.textContent = '没能打开登录页，请稍后再试。'; });
  test.onclick = async () => {
    if (!read()) return; say.textContent = '正在连接…'; test.disabled = true;
    const q = '只回复两个字：在线', o = { modelTier: 'quick' };
    try { const r = await (s.p === 'site' ? site({ kind: 'chat', turns: [{ role: 'user', content: q }] }, o) : call(current(s), q, o)); say.textContent = '连接成功：' + r.text.trim().slice(0, 20); }
    catch (e) { say.textContent = explain(e); }
    test.disabled = false;
  };
  return { open(note, p) { s = load(); if (p) s.p = p; paint(); if (note) say.textContent = note; if (!d.open) d.showModal(); } };
}
const settings = (note, p) => (ui ??= build()).open(note, p);
const explain = e => (MSG[e.code] || '没有完成，可以再试一次。') + (e.detail ? `（${String(e.detail).slice(0, 160)}）` : '');

/* ---------- OpenRouter 授权（OAuth PKCE） ---------- */
const url64 = u => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function connect() {
  const rnd = () => url64(crypto.getRandomValues(new Uint8Array(32)));
  const v = rnd(), state = rnd();
  const ch = url64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))));
  sessionStorage.setItem(PKCE, JSON.stringify({ v, state, hash: location.hash }));
  location.href = 'https://openrouter.ai/auth?' + new URLSearchParams({ callback_url: location.origin + location.pathname, code_challenge: ch, code_challenge_method: 'S256', state, key_label: '玄学宝典' });
}
async function callback() {
  const q = new URLSearchParams(location.search), code = q.get('code');
  let st; try { st = JSON.parse(sessionStorage.getItem(PKCE)); } catch (e) {}
  if (!st || !code) return;
  sessionStorage.removeItem(PKCE);
  history.replaceState(null, '', location.pathname + st.hash);
  if (q.get('state') !== st.state) return settings('授权没有完成，请再点一次登录。', 'openrouter');
  try {
    const r = await fetch('https://openrouter.ai/api/v1/auth/keys', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, code_verifier: st.v, code_challenge_method: 'S256' }) });
    const { key } = await r.json(); if (!r.ok || !key) throw 0;
    const s = load(); s.p = 'openrouter'; s.c.openrouter = { ...s.c.openrouter, key }; save(s);
    settings('OpenRouter 已连接，key 已自动填好并保存，关掉这个窗口就能用。');
  } catch (e) { settings('没能取回 key，请再点一次登录。', 'openrouter'); }
}
callback();
const label = () => { const c = own(); return c ? c.model : '本站免费模型'; };
return { settings, sampler, site, shared, siteOn, own, call, explain, label, MSG };
})();
