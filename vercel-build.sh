#!/bin/sh
# Vercel 构建脚本：在虚拟环境里装依赖并生成 site/（系统自带的 Python 可能不允许直接 pip 安装）
set -e
if command -v uv >/dev/null 2>&1; then
  uv venv .venv
  uv pip install --python .venv/bin/python -r requirements.txt
else
  python3 -m venv .venv
  .venv/bin/python -m pip install -r requirements.txt
fi
.venv/bin/python -m mkdocs build
