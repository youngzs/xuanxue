// 文章 AI 解读的服务端：/api/ai
//   GET  ?id=&kind=read|map      取大家共用的解读
//   POST {kind:"read"|"map",id}  没有解读时用本站的免费模型生成，并存下来给其他人看
//   POST {kind:"ask",id,turns}   就某一篇追问，不保存
//   POST {kind:"chat",turns}     观象问卦用，不保存
//   POST ?relay=zhipu            智谱的接口不允许浏览器直接调用，用访客自己的 key 原样转发，不保存
//
// 共享的内容只能由这里生成：提示词和原文都取自服务端，访客提交的文字不会存成公开内容。
// 环境变量：AI_KEY（必填），AI_BASE、AI_MODEL（可选），Redis 由 Vercel 的 Upstash 集成自动填入。
// 缺少 key 或 Redis 时本站免费模型自动关闭，因为没有 Redis 就无法限制用量。
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const P = require("../theme/js/ai-prompts.js");

const ZHIPU = "https://open.bigmodel.cn/api/paas/v4";
const LIMIT = { minute: 6, day: 40, site: 1500 }; // 每人每分钟、每人每天、全站每天
// Vercel 上这个项目最多跑 60 秒（见 vercel.json），留一点时间收尾
const TIME = 54000, LOCK = 65, MAX_TURNS = 24, MAX_CHARS = 40000;
const env = (...names) => names.map((n) => process.env[n]).find(Boolean) || "";
// Vercel 连接 Redis 时可以给变量名加前缀，所以按结尾找，并保证地址和口令来自同一组
function redisEnv() {
  for (const [u, t] of [["KV_REST_API_URL", "KV_REST_API_TOKEN"], ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"]])
    for (const k of Object.keys(process.env))
      if (k.endsWith(u) && process.env[k] && process.env[k.slice(0, -u.length) + t])
        return { redis: process.env[k], token: process.env[k.slice(0, -u.length) + t] };
  return { redis: "", token: "" };
}
const conf = () => ({
  key: env("AI_KEY", ...Object.keys(process.env).filter((k) => k.toUpperCase() === "AI_KEY")).trim(),
  base: (env("AI_BASE") || ZHIPU).replace(/\/+$/, ""),
  models: (env("AI_MODEL") || "glm-4.7-flash,glm-4-flash-250414").split(",").map((s) => s.trim()).filter(Boolean),
  ...redisEnv(),
});
// 预览环境里说明缺哪一项，只给变量名，不给值
const status = (c) => process.env.VERCEL_ENV !== "preview" ? { on: isOn(c) } : {
  on: isOn(c), key: !!c.key, redis: !!c.redis,
  names: Object.keys(process.env).filter((k) => /^AI|KV_|REDIS|UPSTASH/i.test(k)).sort(),
};
const isOn = (c) => !!(c.key && c.redis && c.token);

async function redis(c, ...cmds) {
  const r = await fetch(c.redis.replace(/\/+$/, "") + "/pipeline", {
    method: "POST", headers: { Authorization: "Bearer " + c.token }, body: JSON.stringify(cmds),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error("redis " + r.status);
  return (await r.json()).map((x) => { if (x.error) throw new Error("redis " + x.error); return x.result; });
}

class Fail extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}
const json = (res, status, body, cache) => {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", cache || "no-store");
  res.end(JSON.stringify(body));
};

function article(id) {
  if (!/^[0-9a-f]{16}$/.test(id || "")) throw new Fail(400, "bad_request");
  try { return JSON.parse(readFileSync(join(process.cwd(), "ai-data", id + ".json"), "utf8")); }
  catch (e) { throw new Fail(404, "no_article"); }
}
const slot = (kind, id) => `ai:v2:${kind}:${id}`;

// IP 只以当天有效的散列形式计数，过期自动删除
function visitor(req) {
  let ip = String(req.headers["x-real-ip"] || req.headers["x-forwarded-for"] || "?").split(",")[0].trim();
  if (ip.includes(":")) ip = ip.split(":").slice(0, 4).join(":");
  return ip;
}
async function count(c, req) {
  const now = Date.now(), day = Math.floor((now + 288e5) / 864e5), min = Math.floor(now / 6e4);
  const who = createHash("sha256").update(c.key + day + visitor(req)).digest("hex").slice(0, 20);
  const m = `ai:m:${min}:${who}`, d = `ai:d:${day}:${who}`, s = `ai:s:${day}`;
  const r = await redis(c, ["INCR", m], ["EXPIRE", m, 120], ["INCR", d], ["EXPIRE", d, 90000]);
  if (r[0] > LIMIT.minute) throw new Fail(429, "too_fast");
  if (r[2] > LIMIT.day) throw new Fail(429, "day_limit");
  // 单个访客超限的请求不计入全站，免得一个人用光大家的额度
  const [total] = await redis(c, ["INCR", s], ["EXPIRE", s, 90000]);
  if (total > LIMIT.site) throw new Fail(429, "site_limit");
}

function turnsOf(body) {
  const t = body.turns;
  if (!Array.isArray(t) || !t.length || t.length > MAX_TURNS) throw new Fail(400, "bad_request");
  let size = 0;
  const out = t.map((x) => {
    if (!x || !["user", "assistant"].includes(x.role) || typeof x.content !== "string") throw new Fail(400, "bad_request");
    size += x.content.length;
    return { role: x.role, content: x.content };
  });
  if (size > MAX_CHARS) throw new Fail(413, "prompt_too_large");
  if (out[out.length - 1].role !== "user") throw new Fail(400, "bad_request");
  return out;
}

// 免费模型常有并发限制。第一个模型质量最好，忙的时候多等两次，再换后面的
async function open(c, messages) {
  let last;
  const signal = AbortSignal.timeout(TIME), tried = [];
  for (const [model, wait] of [[c.models[0], 0], [c.models[0], 2000], [c.models[0], 5000], ...c.models.slice(1).map((m) => [m, 0])]) {
    if (wait && last !== 429) continue;
    if (wait) await new Promise((ok) => setTimeout(ok, wait));
    const body = { model, messages, stream: true };
    if (c.base === ZHIPU && /^glm-4\.[5-7]/.test(model)) body.thinking = { type: "disabled" };
    try {
      const r = await fetch(c.base + "/chat/completions", {
        method: "POST", headers: { Authorization: "Bearer " + c.key, "Content-Type": "application/json" },
        body: JSON.stringify(body), signal,
      });
      if (r.ok && r.body) return { model, stream: r.body, tried };
      last = r.status;
      const why = (await r.text()).slice(0, 200);
      tried.push(`${model} ${r.status} ${why}`);
      console.error("AI 上游出错", model, r.status, why);
    } catch (e) { last = 0; tried.push(`${model} ${e.message}`); console.error("AI 上游连不上", model, e.message); }
  }
  throw new Fail(last === 429 ? 429 : 502, last === 429 ? "busy" : "upstream_error");
}

// 边转发边收集全文。访客中途离开也收完，这样结果仍能存下来
async function pipe(res, { model, stream, tried }) {
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  let text = "", rest = "", end = "";
  const send = (o) => { if (!res.destroyed) res.write("data: " + JSON.stringify(o) + "\n\n"); };
  send(process.env.VERCEL_ENV === "preview" ? { model, tried } : { model });
  const dec = new TextDecoder();
  const line = (l) => {
    if (!l.startsWith("data:")) return;
    let o; try { o = JSON.parse(l.slice(5)); } catch (e) { return; }
    if (o.error) { end = "error"; return; }
    const ch = o.choices && o.choices[0];
    if (!ch) return;
    if (ch.delta && ch.delta.content) { text += ch.delta.content; send({ choices: [{ delta: { content: ch.delta.content } }] }); }
    if (ch.finish_reason) end = ch.finish_reason;
  };
  try {
    for await (const chunk of stream) {
      rest += dec.decode(chunk, { stream: true });
      const lines = rest.split(/\r?\n/); rest = lines.pop(); lines.forEach(line);
    }
    line(rest);
  } catch (e) { end = "error"; console.error("AI 中断", model, e.message); }
  return { text, end, send };
}
const finish = (res, out) => {
  if (out.end === "error" || !out.end) out.send({ error: { code: "upstream_error" } });
  else out.send({ choices: [{ delta: {}, finish_reason: out.end }] });
  if (!res.destroyed) res.end("data: [DONE]\n\n");
};

async function generate(c, req, res, kind, id) {
  const a = article(id), key = slot(kind, id), lock = key + ":lock";
  const [done, got] = await redis(c, ["GET", key], ["SET", lock, "1", "NX", "EX", LOCK]);
  if (done) { if (got) await redis(c, ["DEL", lock]).catch(() => {}); return json(res, 200, JSON.parse(done)); }
  if (!got) throw new Fail(409, "pending");
  let out;
  try {
    await count(c, req);
    const up = await open(c, [{ role: "user", content: P[kind](a) }]);
    out = await pipe(res, up);
    if (out.end === "stop" && P.good(kind, out.text)) {
      try {
        const set = ["SET", key, JSON.stringify({ text: out.text, model: up.model, at: new Date().toISOString().slice(0, 10) })];
        // 备用模型写的只留一天，之后有机会换成更好的
        await redis(c, up.model === c.models[0] ? set : [...set, "EX", 86400]);
        out.send({ saved: true });
      } catch (e) { console.error("解读没有存下来", e.message); }
    }
  } finally {
    // 响应结束后函数可能立刻被冻结，所以先解锁再结束响应
    await redis(c, ["DEL", lock]).catch(() => {});
  }
  finish(res, out);
}

async function relay(req, res, body) {
  const auth = req.headers.authorization || "";
  if (!/^Bearer \S{8,200}$/.test(auth)) throw new Fail(401, "auth");
  const r = await fetch(ZHIPU + "/chat/completions", {
    method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(TIME),
  });
  res.statusCode = r.status;
  res.setHeader("Content-Type", r.headers.get("content-type") || "application/json");
  res.setHeader("Cache-Control", "no-store");
  if (r.body) for await (const chunk of r.body) { if (res.destroyed) break; res.write(chunk); }
  res.end();
}

async function readBody(req) {
  if (req.body !== undefined) return typeof req.body === "string" ? JSON.parse(req.body) : req.body;
  let s = ""; for await (const c of req) { s += c; if (s.length > 5e6) throw new Fail(413, "prompt_too_large"); }
  return JSON.parse(s);
}

module.exports = async (req, res) => {
  const c = conf(), q = new URL(req.url, "http://x").searchParams;
  try {
    if (req.method === "GET") {
      const id = q.get("id"), kind = q.get("kind");
      if (!id) return json(res, 200, status(c), "public, max-age=0, s-maxage=60");
      if (!["read", "map"].includes(kind)) throw new Fail(400, "bad_request");
      article(id);
      if (!isOn(c)) return json(res, 200, { on: false });
      const [hit] = await redis(c, ["GET", slot(kind, id)]);
      return hit ? json(res, 200, JSON.parse(hit), "public, max-age=300, s-maxage=3600") : json(res, 200, { on: true });
    }
    if (req.method !== "POST") throw new Fail(405, "bad_request");
    // 只接受本站页面发来的请求
    const origin = req.headers.origin;
    if (!origin || new URL(origin).host !== (req.headers["x-forwarded-host"] || req.headers.host)) throw new Fail(403, "forbidden");
    let body; try { body = await readBody(req); } catch (e) { throw e instanceof Fail ? e : new Fail(400, "bad_request"); }
    if (!body || typeof body !== "object") throw new Fail(400, "bad_request");
    if (q.get("relay") === "zhipu") return await relay(req, res, body);
    if (!isOn(c)) throw new Fail(503, "site_off");
    if (body.kind === "read" || body.kind === "map") return await generate(c, req, res, body.kind, body.id);
    let messages;
    if (body.kind === "ask") {
      const turns = turnsOf(body), a = article(body.id);
      const [hit] = await redis(c, ["GET", slot("read", body.id)]);
      messages = [{ role: "system", content: P.ask(a, hit && JSON.parse(hit).text) }, ...turns];
    } else if (body.kind === "chat") messages = turnsOf(body);
    else throw new Fail(400, "bad_request");
    await count(c, req);
    finish(res, await pipe(res, await open(c, messages)));
  } catch (e) {
    if (!(e instanceof Fail)) console.error(e);
    if (res.headersSent) return res.end();
    json(res, e.status || 502, { error: { code: e.code && e instanceof Fail ? e.code : "upstream_error" } });
  }
};
