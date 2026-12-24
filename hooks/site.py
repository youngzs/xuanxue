"""MkDocs hook：从 mkdocs.yml 的 nav 和 docs/ 目录生成书目数据，供 theme/ 使用。

- 书的分类和显示名只在 mkdocs.yml 的 nav 里维护，首页据此生成。
- 每本书的章节列表直接取自文件夹，按文件名排序。
- 构建结束后写出 search/titles.json（标题搜索），并用 Pagefind 建全文索引。
- 同时把适合推送的篇章写到 feed-data/，供 api/feed.js 生成 RSS。
- 把每篇的纯文本写到 ai-data/，供 api/ai.js 做 AI 解读。
- 《易经》六十四卦的单页配上 gua64.txt 里的白话摘要和常见问题。
- 按 gua_pages.json 把 docs/gua/index.html 生成为每个门类一个网页（/gua/bazi/ 等）。
"""
import hashlib
import html as H
import json
import logging
import os
import re
import shutil
import subprocess
import sys
from urllib.parse import urljoin, urlsplit

import segno

log = logging.getLogger("mkdocs.hooks.site")

# 分类 -> (观象问卦里的门类, 按钮文字, 说明)
DEFAULT_TOOL = ("yj", "摇一卦", "心里有事想问？写下来，摇六次铜钱，当场成卦。")
TOOLS = {
    "八字": ("bazi", "排我的八字", "填入出生的年月日时，排出四柱、十神、藏干与大运。"),
    "易经、梅花易数": DEFAULT_TOOL,
    "奇门遁甲": ("qimen", "起一局奇门", "以此刻或指定的时刻起局，排出天、地、人、神四盘。"),
    "紫微斗数": ("ziwei", "排紫微命盘", "依出生时辰安十二宫、十四主星与四化。"),
    "地相": ("fs", "看房屋坐向", "按坐向定宅卦，排出八方吉凶，也可看宅与命是否相配。"),
    "人相": ("face", "试试面相", "上传照片或描述五官，对照相法来看。"),
}
CN = {c: "%02d" % i for i, c in enumerate("一二三四五六七八九十", 1)}

# RSS 只推送正文长度合适的篇章：太短的没内容，太长的不适合在阅读器里看
FEED_CHARS = (200, 12000)

# 太短的篇章没有可解读的内容
AI_MIN_CHARS = 80

HERE = os.path.dirname(os.path.abspath(__file__))
YI = "易经"
CN_NUM = {n: i for i, n in enumerate(
    [a + b for a in ("", "十", "二十", "三十", "四十", "五十", "六十") for b in ("", *"一二三四五六七八九")])}
# 六十四卦，按通行本卦序；数字自下而上，1 为阳爻
GUA = [re.match(r"(\D+)(\d{6})", s).groups() for s in """乾111111 坤000000 屯100010 蒙010001 需111010 讼010111 师010000 比000010 小畜111011 履110111 泰111000 否000111 同人101111 大有111101 谦001000 豫000100 随100110 蛊011001 临110000 观000011 噬嗑100101 贲101001 剥000001 复100000 无妄100111 大畜111001 颐100001 大过011110 坎010010 离101101 咸001110 恒011100 遁001111 大壮111100 晋000101 明夷101000 家人101011 睽110101 蹇001010 解010100 损110001 益100011 夬111110 姤011111 萃000110 升011000 困010110 井011010 革101110 鼎011101 震100100 艮001001 渐001011 归妹110100 丰101100 旅001101 巽011011 兑110110 涣010011 节110010 中孚110011 小过001100 既济101010 未济010101""".split()]
TRIGRAM = {"111": "乾（天）", "110": "兑（泽）", "101": "离（火）", "100": "震（雷）",
           "011": "巽（风）", "010": "坎（水）", "001": "艮（山）", "000": "坤（地）"}

# 文件夹名里有错字的书：网址不变，标题改用 nav 里的正确书名
TYPO_DIRS = {"皇级经世书", "壬学锁记", "造化元玥评注", "神锋通考", "斗数发微轮", "颅鹵经", "灵柩", "温病条辩",
             "太上皇庭中景经", "金姣剪"}

state = {"command": "build"}


def on_startup(command, dirty):
    state["command"] = command
    with open(os.path.join(HERE, "gua64.txt"), encoding="utf-8") as f:
        rows = [s.rstrip("\n").split("|") for s in f if s.strip() and s[0] != "#"]
    state["notes"] = {int(n): {"gist": g, "ask": a, "yao": y} for n, g, a, y in rows}
    with open(os.path.join(HERE, "gua_pages.json"), encoding="utf-8") as f:
        state["tools"] = json.load(f)


def tool_url(key):
    slug = state["tools"][key]["slug"]
    return "gua/%s/" % slug if slug else "gua/"


def hexagram(n):
    """第 n 卦的说明，以及和它相关的几个卦。"""
    name, b = GUA[n - 1]
    num = {bits: i for i, (_, bits) in enumerate(GUA, 1)}
    related = []
    for label, bits, why in (
            ("错卦", b.translate(str.maketrans("01", "10")), "六爻阴阳全部相反"),
            ("综卦", b[::-1], "把整个卦倒过来看"),
            ("互卦", b[1:4] + b[2:5], "取中间四爻重组，看事情的内情")):
        if bits != b:
            m = num[bits]
            related.append({"label": label, "why": why, "name": GUA[m - 1][0], "file": state["yi"][m]["file"]})
    return {"n": n, "name": name, "upper": TRIGRAM[b[3:]], "lower": TRIGRAM[b[:3]], "related": related,
            **state["notes"][n]}


def clean(name):
    """去掉文件名前面的三位排序号。"""
    return re.sub(r"^\d{3}(?=\D|20\d\d)", "", name).replace("\u00ad", "-").strip() or name


def norm(s):
    return re.sub(r"[\W_]+", "", s)


def sort_key(uri):
    return re.sub(r"（([一二三四五六七八九十])）", lambda m: "（%s）" % CN[m[1]], uri)


def on_files(files, config):
    cats, books = [], {}
    for item in config["nav"]:
        if isinstance(item, str):
            continue
        for cat, entries in item.items():
            group = {"name": cat, "id": "c%d" % (len(cats) + 1), "books": []}
            cats.append(group)
            for entry in entries:
                for name, target in entry.items():
                    uri = target[0] if isinstance(target, list) else target
                    book = {"name": name, "cat": group, "dir": uri.rsplit("/", 1)[0],
                            "index": files.get_file_from_path(uri), "chapters": [], "groups": []}
                    group["books"].append(book)
                    books[book["dir"]] = book

    pages = sorted((f for f in files.documentation_pages() if "/" in f.src_uri),
                   key=lambda f: sort_key(f.src_uri))
    for f in pages:
        parts = f.src_uri.split("/")
        book = books.get(parts[0])
        if not book:
            log.warning("《%s》不在 mkdocs.yml 的 nav 里，首页不会显示", parts[0])
            continue
        if parts[-1] == "index.md":
            continue
        sub = parts[1] if len(parts) > 2 else ""
        title = clean(parts[-1][:-3]).replace("坎上下坤", "坎上坤下")
        if book["dir"] in TYPO_DIRS:
            title = title.replace(book["dir"], book["name"])
        short = title
        for prefix in ("《%s》" % book["dir"], book["dir"], sub):
            if prefix and short.startswith(prefix):
                short = short[len(prefix):].lstrip(" ：:·-—、") or title
        chapter = {"title": title, "short": short, "file": f, "book": book}
        book["chapters"].append(chapter)
        if not book["groups"] or book["groups"][-1]["name"] != sub:
            book["groups"].append({"name": sub, "chapters": []})
        book["groups"][-1]["chapters"].append(chapter)

    state.update(cats=cats, books=books, by_uri={
        c["file"].src_uri: (i, c) for b in books.values() for i, c in enumerate(b["chapters"])})
    state["yi"] = {}
    for c in books[YI]["chapters"]:
        m = re.match("第([一二三四五六七八九十]+)卦 (\\S+) (\\S+)", c["title"])
        if m:
            c["gua"] = CN_NUM[m[1]]
            c["full"] = m[3]
            state["yi"][c["gua"]] = c
    if len(state["yi"]) != 64:
        log.warning("《易经》的六十四卦不全：只有 %d 卦", len(state["yi"]))
    return files


def on_page_markdown(markdown, page, config, files):
    hit = state["by_uri"].get(page.file.src_uri)
    if hit:
        chapter = hit[1]
        page.meta["title"] = chapter["title"]
        # 正文第一行常常又写了一遍标题，页面上已有标题，不再重复显示
        first, _, rest = markdown.lstrip().partition("\n")
        same = {norm(chapter["title"]), norm(chapter["short"]),
                norm(chapter["book"]["dir"] + chapter["title"]),
                norm(chapter["book"]["dir"] + chapter["short"])}
        if rest.strip() and norm(first) in same:
            markdown = rest
        text = re.sub(r"\s+", " ", markdown).strip()
        page.meta["description"] = text[:90]
        if "gua" in chapter:
            page.meta["description"] = state["notes"][chapter["gua"]]["gist"]
        if len(re.sub(r"\W", "", text)) >= AI_MIN_CHARS:
            body = re.sub(r"\n\s*\n+", "\n", markdown).strip()
            # 编号随正文变化：校订过的文章会重新解读，不会配上旧的解读
            chapter["ai"] = hashlib.sha1((page.file.src_uri + "\n" + body).encode("utf-8")).hexdigest()[:16]
            chapter["text"] = body
        return markdown
    book = state["books"].get(page.file.src_uri.split("/")[0])
    if book:
        parts = page.file.src_uri.split("/")
        page.meta["title"] = parts[1] if len(parts) > 2 else book["name"]
        if len(parts) == 2:
            names = "、".join(c["short"] for c in book["chapters"][:6])
            page.meta["description"] = "%s原文在线阅读，共 %d 篇：%s%s。可全文搜索，附 AI 白话解读。" % (
                "《%s》" % book["name"].strip("《》") if "《" not in book["name"][1:] else book["name"],
                len(book["chapters"]), names[:80], "等" if len(book["chapters"]) > 6 or len(names) > 80 else "")
    return markdown


def on_page_content(html, page, config, files):
    hit = state["by_uri"].get(page.file.src_uri)
    if hit and state["command"] != "serve":
        size = len(re.sub(r"<[^>]+>|\s", "", html))
        if FEED_CHARS[0] <= size <= FEED_CHARS[1] and not re.search("目录|索引", hit[1]["title"]):
            html_abs = re.sub(r'(\s(?:href|src)=")([^"]*)', lambda m: m[1] + urljoin(page.canonical_url, m[2]), html)
            # XML 不允许控制字符
            hit[1]["feed"] = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]", "", html_abs)
            hit[1]["desc"] = page.meta["description"]
    return html


def on_page_context(context, page, config, nav):
    context["cats"] = state["cats"]
    context["totals"] = {"books": len(state["books"]), "chapters": len(state["by_uri"])}
    parts = page.file.src_uri.split("/")
    book = state["books"].get(parts[0]) if len(parts) > 1 else None
    context["book"] = book
    context["tool"] = TOOLS.get(book["cat"]["name"], DEFAULT_TOOL) if book else DEFAULT_TOOL
    context["tool_url"] = tool_url
    hit = state["by_uri"].get(page.file.src_uri)
    if hit:
        i, chapter = hit
        chapters = book["chapters"]
        context["chapter"] = chapter
        if "gua" in chapter:
            context["hex"] = hexagram(chapter["gua"])
            context["head_title"] = "%s卦（%s）原文、白话与六爻解读" % (context["hex"]["name"], chapter["full"])
        context["prev_chapter"] = chapters[i - 1] if i else None
        context["next_chapter"] = chapters[i + 1] if i + 1 < len(chapters) else None
        context["position"] = (i + 1, len(chapters))
    elif book:
        sub = parts[1] if len(parts) > 2 else None
        context["groups"] = [g for g in book["groups"] if sub is None or g["name"] == sub]
    return context


def on_post_page(output, page, config):
    return re.sub(r"\n\s*\n+", "\n", output)


def write_feed_data(config):
    out = os.path.join(os.path.dirname(config["config_file_path"]), "feed-data")
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    books, n = [], 0
    for b in state["books"].values():
        chapters = []
        for c in b["chapters"]:
            if "feed" not in c:
                continue
            n += 1
            chapters.append({"id": n, "title": c["title"], "desc": c["desc"],
                             "url": urljoin(config["site_url"], c["file"].url)})
            with open(os.path.join(out, "%d.html" % n), "w", encoding="utf-8") as f:
                f.write(c["feed"])
        if chapters:
            books.append({"name": b["name"], "key": b["dir"] if b["dir"] in TYPO_DIRS else b["name"], "cat": b["cat"]["name"],
                          "url": urljoin(config["site_url"], b["index"].url), "chapters": chapters})
    with open(os.path.join(out, "index.json"), "w", encoding="utf-8") as f:
        json.dump({"site": config["site_name"], "url": config["site_url"], "books": books}, f, ensure_ascii=False)
    # 每日一卦：/daily.xml
    daily = [{"n": n, "name": GUA[n - 1][0], "title": c["title"], "url": urljoin(config["site_url"], c["file"].url),
              "html": c["feed"], **state["notes"][n]} for n, c in sorted(state["yi"].items()) if "feed" in c]
    with open(os.path.join(out, "gua.json"), "w", encoding="utf-8") as f:
        json.dump(daily, f, ensure_ascii=False)


def write_ai_data(config):
    out = os.path.join(os.path.dirname(config["config_file_path"]), "ai-data")
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    for b in state["books"].values():
        for c in b["chapters"]:
            if "ai" in c:
                with open(os.path.join(out, c["ai"] + ".json"), "w", encoding="utf-8") as f:
                    json.dump({"book": b["name"], "title": c["title"], "text": c["text"]}, f, ensure_ascii=False)


def write_tools(config):
    """把观象问卦生成为每个门类一页，各有标题、网址和教程；程序部分完全相同。"""
    site, base = config["site_dir"], config["site_url"]
    src = os.path.join(site, "gua", "index.html")
    with open(src, encoding="utf-8") as f:
        page = f.read()
    # 标题和导语只在页面脚本里维护一份
    head = dict(re.findall(r"^ (\w+):\{n:'[^']+',h1:'([^']+)'", page, re.M))
    lede = dict(re.findall(r"^ (\w+):\{n:'[^']+',h1:'[^']+',lede:'([^']+)'", page, re.M))
    name = {"yj": "周易", **dict(re.findall(r"^ (\w+):\{n:'([^']+)'", page, re.M))}
    qr = {}

    def put(html, mark, new):
        out, n = re.subn(r"<!--%s-->.*?<!--/%s-->" % (mark, mark), lambda m: new, html, flags=re.S)
        assert n == 1, mark
        return out

    for key, t in state["tools"].items():
        url, e = urljoin(base, tool_url(key)), H.escape
        out = put(page, "head", """<title>%s · %s</title>
<meta name="description" content="%s">
<link rel="canonical" href="%s">
<meta property="og:type" content="website">
<meta property="og:title" content="%s">
<meta property="og:description" content="%s">
<meta property="og:url" content="%s">
<meta property="og:image" content="%sassets/images/og.jpg">""" % (
            e(t["title"]), e(config["site_name"]), e(t["desc"]), url, e(t["title"]), e(t["desc"]), url, base))
        out = put(out, "nav", "".join('<a href="/%s" data-k="%s"%s>%s</a>' % (
            tool_url(k), k, ' aria-current="page"' if k == key else "", name[k]) for k in state["tools"]))
        out = put(out, "guide", "<div><h2>%s</h2><ol>%s</ol></div><div>%s</div>" % (
            e(t["head"]), "".join("<li>%s</li>" % e(s) for s in t["steps"]),
            "".join("<h3>%s</h3><p>%s</p>" % (e(q), e(a).replace("隐私说明", '<a href="/privacy/">隐私说明</a>'))
                    for q, a in t["faq"])))
        out = out.replace('data-school="yj"', 'data-school="%s"' % key, 1)
        if key != "yj":
            out = out.replace("<h1>心诚则灵</h1>", "<h1>%s</h1>" % head[key], 1)
            out = re.sub(r'<p class="lede">.*?</p>', lambda m: '<p class="lede">%s</p>' % lede[key], out, count=1)
        path = os.path.join(site, *tool_url(key).split("/"), "index.html")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            f.write(out)
        qr[key] = ["".join(map(str, row)) for row in segno.make(url, error="m", micro=False).matrix]
    os.makedirs(os.path.join(site, "js"), exist_ok=True)
    with open(os.path.join(site, "js", "share.json"), "w", encoding="utf-8") as f:
        json.dump({"host": urlsplit(base).netloc, "site": config["site_name"], "qr": qr}, f, ensure_ascii=False)
    # 按卦序排列的 [卦象, 原文网址]
    with open(os.path.join(site, "js", "gua64.json"), "w", encoding="utf-8") as f:
        json.dump([[GUA[n - 1][1], c["file"].url] for n, c in sorted(state["yi"].items())], f, separators=(",", ":"))


def on_env(env, config, files):
    env.globals["tool_urls"] = [tool_url(k) for k in state["tools"]]
    return env


def on_post_build(config):
    site = config["site_dir"]
    write_tools(config)
    with open(os.path.join(site, "robots.txt"), "w", encoding="utf-8") as f:
        f.write("User-agent: *\nDisallow: /api/\n\nSitemap: %ssitemap.xml\n" % config["site_url"])
    books = list(state["books"].values())
    data = {
        "books": [[b["name"], b["index"].url, b["cat"]["name"]] for b in books],
        "chapters": [[c["title"], c["file"].url, i] for i, b in enumerate(books) for c in b["chapters"]],
    }
    os.makedirs(os.path.join(site, "search"), exist_ok=True)
    with open(os.path.join(site, "search", "titles.json"), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))

    if state["command"] == "serve":
        log.info("本地预览不建全文索引，只能搜标题；mkdocs build 会建")
        return
    write_feed_data(config)
    write_ai_data(config)
    try:
        subprocess.run([sys.executable, "-m", "pagefind", "--site", site, "--quiet"], check=True)
    except (OSError, subprocess.CalledProcessError) as e:
        log.warning("全文索引没有建成，网站只能搜标题：%s", e)
