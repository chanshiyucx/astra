#!/usr/bin/env bash
# 对齐课程，并更新 catalog.json。
#
#   ./build.sh                    对齐所有新增或改过的课程（alignment.json 不存在或比音频/原文旧）
#   ./build.sh "<课程目录>" ...   只对齐指定课程，总是重跑；也可以写成 pipeline/library/lessons/<课程目录>
#   ./build.sh -j 4               MFA 并行数（默认 8）
#
# 之后 `cd web && pnpm dev:local` 预览本地结果，`./sync_r2.sh` 发布。
# 任意一课有问题（见 pipeline/work/<课程目录>/report.md）时退出码为 1。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PYTHON="$ROOT/pipeline/.env/bin/python"

[ -x "$PYTHON" ] || { echo "❌ 没有 pipeline/.env，先按 docs/alignment-pipeline.md 创建环境" >&2; exit 1; }

cd "$ROOT/pipeline"
case " $* " in
  *" -h "*|*" --help "*) exec "$PYTHON" -m align run "$@" ;;
esac

status=0
"$PYTHON" -m align run "$@" || status=$?
[ "$status" -le 1 ] || exit "$status"   # 2 = 参数错误等，不更新 catalog
"$PYTHON" -m align catalog
exit "$status"
