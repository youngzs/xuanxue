"""MkDocs hook：从 mkdocs.yml 的 nav 和 docs/ 目录生成书目数据，供 theme/ 使用。

- 书的分类和显示名只在 mkdocs.yml 的 nav 里维护，首页据此生成。
- 每本书的章节列表直接取自文件夹，按文件名排序。
- 构建结束后写出 search/titles.json（标题搜索），并用 Pagefind 建全文索引。
"""
import json
import logging
import os
import re
import subprocess
import sys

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

state = {"command": "build"}


def on_startup(command, dirty):
    state["command"] = command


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
        title = clean(parts[-1][:-3])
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
        return markdown
    book = state["books"].get(page.file.src_uri.split("/")[0])
    if book:
        parts = page.file.src_uri.split("/")
        page.meta["title"] = parts[1] if len(parts) > 2 else book["name"]
    return markdown


def on_page_context(context, page, config, nav):
    context["cats"] = state["cats"]
    context["totals"] = {"books": len(state["books"]), "chapters": len(state["by_uri"])}
    parts = page.file.src_uri.split("/")
    book = state["books"].get(parts[0]) if len(parts) > 1 else None
    context["book"] = book
    context["tool"] = TOOLS.get(book["cat"]["name"], DEFAULT_TOOL) if book else DEFAULT_TOOL
    hit = state["by_uri"].get(page.file.src_uri)
    if hit:
        i, chapter = hit
        chapters = book["chapters"]
        context["chapter"] = chapter
        context["prev_chapter"] = chapters[i - 1] if i else None
        context["next_chapter"] = chapters[i + 1] if i + 1 < len(chapters) else None
        context["position"] = (i + 1, len(chapters))
    elif book:
        sub = parts[1] if len(parts) > 2 else None
        context["groups"] = [g for g in book["groups"] if sub is None or g["name"] == sub]
    return context


def on_post_page(output, page, config):
    return re.sub(r"\n\s*\n+", "\n", output)


def on_post_build(config):
    site = config["site_dir"]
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
    try:
        subprocess.run([sys.executable, "-m", "pagefind", "--site", site, "--quiet"], check=True)
    except (OSError, subprocess.CalledProcessError) as e:
        log.warning("全文索引没有建成，网站只能搜标题：%s", e)
