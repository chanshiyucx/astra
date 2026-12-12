#!/usr/bin/env bash
# pipeline/library/ 与网页读取的 Cloudflare R2 桶之间同步。
#
#   ./sync_r2.sh [--dry-run]        推送：library/ → R2，完整镜像（涉及删除远端文件时需确认；user/ 除外）
#   ./sync_r2.sh pull [--dry-run]   拉取：R2 → library/，用于新机器恢复；不删除本地文件
#
# 推送前先运行 `python -m align catalog` 重新生成 catalog.json，slug 冲突时中止。
# 推送后，被替换或删除的文件会从 Cloudflare CDN 缓存中清除（音频会被边缘缓存），
# 需要设置 CLOUDFLARE_ZONE_ID 和 CLOUDFLARE_API_TOKEN（权限：Zone → Cache Purge）。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOCAL="$ROOT/pipeline/library"
REMOTE="cf-r2:astra"
PUBLIC_URL="https://assets.astra.shiyu.me"
PYTHON="$ROOT/pipeline/.env/bin/python"

MODE=push
DRY_RUN=false
for arg in "$@"; do
  case "$arg" in
    push|pull) MODE="$arg" ;;
    --dry-run) DRY_RUN=true ;;
    *) echo "用法: $0 [push|pull] [--dry-run]" >&2; exit 2 ;;
  esac
done

command -v rclone >/dev/null || { echo "❌ 未安装 rclone" >&2; exit 1; }

# --checksum compares size + MD5 from the bucket listing, so no per-object HEAD requests for modtimes.
# --s3-no-check-bucket: the bucket exists, and a bucket-scoped token may not call CreateBucket.
# user/ holds what the website writes (favorites, progress, stats): never pushed, pulled or deleted from here.
RCLONE_FLAGS=(--checksum --fast-list --s3-no-check-bucket --exclude ".DS_Store" --exclude "user/**" --transfers 8)
# Flags for the transfer itself; built by appending so no empty array is expanded (macOS bash 3.2 + set -u).
TRANSFER_FLAGS=("${RCLONE_FLAGS[@]}" --progress)
if $DRY_RUN; then
  TRANSFER_FLAGS+=(--dry-run)
fi

if [ "$MODE" = pull ]; then
  mkdir -p "$LOCAL"
  rclone copy "$REMOTE" "$LOCAL" "${TRANSFER_FLAGS[@]}"
  exit 0
fi

# Push. Refresh the catalog first; it fails on slug clashes and warns about stale lessons.
[ -x "$PYTHON" ] || { echo "❌ 找不到 pipeline 环境: $PYTHON" >&2; exit 1; }
(cd "$ROOT/pipeline" && "$PYTHON" -m align catalog)

# Guard against mirroring an empty or half-restored library over the bucket.
lessons=$(python3 -c 'import json, sys; print(len(json.load(open(sys.argv[1]))["lessons"]))' "$LOCAL/catalog.json")
if [ "$lessons" -eq 0 ]; then
  echo "❌ catalog.json 里没有课程，拒绝把空的 library 镜像到 $REMOTE（恢复请用 pull）" >&2
  exit 1
fi

# Files that will be replaced (* differ) or deleted (- only in the bucket): purge them from the CDN afterwards.
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
rclone check "$LOCAL" "$REMOTE" "${RCLONE_FLAGS[@]}" --combined "$work/combined.txt" \
  --log-level ERROR >/dev/null 2>"$work/check.log" || true
[ -f "$work/combined.txt" ] || { cat "$work/check.log" >&2; echo "❌ rclone check 失败" >&2; exit 1; }
grep -E '^[*-] ' "$work/combined.txt" | cut -c3- > "$work/stale.txt" || true
grep -E '^- ' "$work/combined.txt" | cut -c3- > "$work/delete.txt" || true

if [ -s "$work/delete.txt" ]; then
  delete_count=$(wc -l < "$work/delete.txt" | tr -d ' ')
  echo "⚠️  即将从 $REMOTE 删除以下 $delete_count 个远端文件（新设备或本地不完整请先运行 ./sync_r2.sh pull）："
  head -n 20 "$work/delete.txt" | sed 's/^/  - /'
  if [ "$delete_count" -gt 20 ]; then
    echo "  ... 以及另外 $((delete_count - 20)) 个文件"
  fi
  if ! $DRY_RUN; then
    if [ ! -t 0 ]; then
      echo "❌ 非交互终端禁止自动删除远端文件，已中止" >&2
      exit 1
    fi
    printf '确认删除以上 %s 个远端文件？输入 yes 继续: ' "$delete_count"
    IFS= read -r answer || answer=""
    if [ "$answer" != "yes" ]; then
      echo "已取消同步。"
      exit 1
    fi
  fi
fi

rclone sync "$LOCAL" "$REMOTE" "${TRANSFER_FLAGS[@]}"

[ -s "$work/stale.txt" ] || exit 0
# Object keys contain spaces and symbols such as "’": percent-encode each path segment.
python3 -c '
import sys, urllib.parse
base = sys.argv[1]
for line in open(sys.argv[2], encoding="utf-8"):
    print(f"{base}/{urllib.parse.quote(line.rstrip(chr(10)))}")
' "$PUBLIC_URL" "$work/stale.txt" > "$work/purge.txt"

if $DRY_RUN; then
  echo "将清除以下 URL 的 CDN 缓存："
  cat "$work/purge.txt"
elif [ -n "${CLOUDFLARE_ZONE_ID:-}" ] && [ -n "${CLOUDFLARE_API_TOKEN:-}" ]; then
  echo "🧹 清除 $(wc -l < "$work/purge.txt" | tr -d ' ') 个 URL 的 CDN 缓存"
  # At most 30 URLs per purge request.
  python3 -c '
import json, sys
urls = [line.strip() for line in open(sys.argv[1], encoding="utf-8") if line.strip()]
for i in range(0, len(urls), 30):
    print(json.dumps({"files": urls[i:i + 30]}))
' "$work/purge.txt" | while IFS= read -r body; do
    curl -fsS -X POST "https://api.cloudflare.com/client/v4/zones/$CLOUDFLARE_ZONE_ID/purge_cache" \
      -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H "Content-Type: application/json" \
      --data "$body" >/dev/null
  done
else
  echo "⚠️  以下被替换或删除的文件可能仍在 CDN 缓存中，请在 Cloudflare 后台按 URL 清除："
  cat "$work/purge.txt"
fi
