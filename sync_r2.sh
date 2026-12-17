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
RCLONE_FLAGS=(--checksum --fast-list --s3-no-check-bucket --transfers 8)
EXCLUDES=(--exclude ".DS_Store" --exclude "user/**")
# Flags for the transfer itself; built by appending so no empty array is expanded (macOS bash 3.2 + set -u).
TRANSFER_FLAGS=("${RCLONE_FLAGS[@]}" --progress)
if $DRY_RUN; then
  TRANSFER_FLAGS+=(--dry-run)
fi

if [ "$MODE" = pull ]; then
  mkdir -p "$LOCAL"
  rclone copy "$REMOTE" "$LOCAL" "${TRANSFER_FLAGS[@]}" "${EXCLUDES[@]}"
  exit 0
fi

# Push. Refresh the catalog first; it fails on slug clashes and warns about stale lessons.
[ -x "$PYTHON" ] || { echo "❌ 找不到 pipeline 环境: $PYTHON" >&2; exit 1; }
# Keep the lock on the shell's open descriptor through the final CDN purge.
# macOS has flock(2) but no flock command.
mkdir -p "$ROOT/pipeline/work"
exec 9>>"$ROOT/pipeline/work/r2-sync.lock"
python3 -c '
import fcntl, sys
try:
    fcntl.flock(9, fcntl.LOCK_EX | fcntl.LOCK_NB)
except BlockingIOError:
    sys.exit("❌ 当前工作目录正在推送，请稍后重试")
'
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
# Differences and listing errors can both produce a nonzero exit status.
rclone check "$LOCAL" "$REMOTE" "${RCLONE_FLAGS[@]}" "${EXCLUDES[@]}" --combined "$work/combined.txt" \
  --log-level ERROR >/dev/null 2>"$work/check.log" || true
rclone lsf "$REMOTE" -R --files-only "${RCLONE_FLAGS[@]}" "${EXCLUDES[@]}" > "$work/remote.txt"
rclone lsf "$LOCAL" -R --files-only "${RCLONE_FLAGS[@]}" "${EXCLUDES[@]}" > "$work/local.txt"
# --files-from-raw cannot be combined with --exclude. Validate the filtered
# plan before using it, including the actual remote keys, not just their count.
python3 - "$work" <<'PYPLAN' || { cat "$work/check.log" >&2; exit 1; }
from pathlib import Path
import sys

root = Path(sys.argv[1])
local, remote = [], []
with (root / "upload.txt").open("w", encoding="utf-8") as upload, \
     (root / "delete.txt").open("w", encoding="utf-8") as delete, \
     (root / "stale.txt").open("w", encoding="utf-8") as stale:
    for line in (root / "combined.txt").read_text(encoding="utf-8").splitlines():
        status, _, key = line.partition(" ")
        parts = key.split("/")
        if (status not in {"=", "*", "+", "-"} or parts[0] == "user"
                or any(p in {"", ".", "..", ".DS_Store"} for p in parts)):
            sys.exit(f"❌ 无法安全比对，已中止：{line}")
        if status != "+":
            remote.append(key)
        if status != "-":
            local.append(key)
        if status in {"+", "*"}:
            print(key, file=upload)
        if status == "-":
            print(key, file=delete)
        if status in {"*", "-"}:
            print(key, file=stale)
for name, checked in [("local", local), ("remote", remote)]:
    listed = (root / f"{name}.txt").read_text(encoding="utf-8").splitlines()
    if sorted(checked) != sorted(listed):
        sys.exit(f"❌ 比对结果与文件清单不一致（{name}），已中止")
PYPLAN
LC_ALL=C sort -o "$work/upload.txt" "$work/upload.txt"
delete_count=$(wc -l < "$work/delete.txt" | tr -d ' ')

if [ "$delete_count" -gt 0 ]; then
  echo "⚠️  即将从 $REMOTE 删除以下 $delete_count 个远端文件（新设备或本地不完整请先运行 ./sync_r2.sh pull）："
  sed 's/^/  - /' "$work/delete.txt"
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

# Persist the purge plan before mutating R2. A retry may see already updated
# objects as equal, or already deleted objects as absent.
pending="$ROOT/pipeline/work/r2-purge.txt"
if [ -f "$pending" ]; then
  cat "$pending" >> "$work/stale.txt"
fi
LC_ALL=C sort -u "$work/stale.txt" > "$work/keys.txt"
if ! $DRY_RUN && [ -s "$work/keys.txt" ]; then
  staging=$(mktemp "$pending.XXXXXX")
  cp "$work/keys.txt" "$staging"
  mv "$staging" "$pending"
fi

status=0
if [ -s "$work/upload.txt" ]; then
  rclone copy "$LOCAL" "$REMOTE" "${TRANSFER_FLAGS[@]}" --files-from-raw "$work/upload.txt" || status=$?
  # A path missing on both sides is silently skipped by copy AND check.
  # Require a positive match for every planned upload before deleting anything.
  if [ "$status" -eq 0 ] && ! $DRY_RUN; then
    if ! rclone check "$LOCAL" "$REMOTE" "${RCLONE_FLAGS[@]}" --files-from-raw "$work/upload.txt" \
          --match - --log-level ERROR | LC_ALL=C sort | cmp -s "$work/upload.txt" -; then
      echo "❌ 未能验证全部上传文件，跳过删除，请重新同步" >&2
      status=1
    fi
  fi
fi
if [ "$status" -eq 0 ] && [ "$delete_count" -gt 0 ]; then
  # The local library may have changed while waiting for confirmation.
  while IFS= read -r key; do
    if [ -e "$LOCAL/$key" ] || [ -L "$LOCAL/$key" ]; then
      echo "❌ 本地文件已恢复，跳过删除，请重新同步：$key" >&2
      status=1
      break
    fi
  done < "$work/delete.txt"
  if [ "$status" -eq 0 ]; then
    rclone delete "$REMOTE" "${TRANSFER_FLAGS[@]}" --files-from-raw "$work/delete.txt" \
      --max-delete "$delete_count" || status=$?
  fi
fi

# Even a failed transfer may have replaced or removed some objects.
[ -s "$work/keys.txt" ] || exit "$status"
# Object keys contain spaces and symbols such as "’": percent-encode each path segment.
python3 -c '
import sys, urllib.parse
base = sys.argv[1]
for line in open(sys.argv[2], encoding="utf-8"):
    print(f"{base}/{urllib.parse.quote(line.rstrip(chr(10)))}")
' "$PUBLIC_URL" "$work/keys.txt" > "$work/purge.txt"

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
      --data "$body" | python3 -c '
import json, sys
if json.load(sys.stdin).get("success") is not True:
    sys.exit("❌ CDN 清理失败，已保留清单供下次重试")
'
  done
  rm -f "$pending"
else
  echo "⚠️  以下被替换或删除的文件可能仍在 CDN 缓存中，请在 Cloudflare 后台按 URL 清除："
  cat "$work/purge.txt"
fi
exit "$status"
