#!/usr/bin/env bash
# 重启恢复检查钩子（桨板 AI 视觉工作平台）：
# 用临时数据目录起服务 → 上传图片创建任务并等待完成 → 杀进程 → 再起 → 读回同一任务并校验结果文件。
# 不碰真实数据、不调真实模型。
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PY="$ROOT/backend/.venv/bin/python"; [ -x "$PY" ] || PY="$(command -v python3)"
PORT="${RESTART_CHECK_PORT:-8765}"
TMP="$(mktemp -d)"
export DATA_DIR="$TMP/data"
export DATABASE_URL="sqlite:///$TMP/data/app.db"
export IMAGE_API_KEY=""
BASE="http://127.0.0.1:$PORT"

start() { ( cd "$ROOT/backend" && exec "$PY" -m uvicorn app.main:app --host 127.0.0.1 --port "$PORT" ) >>"$TMP/server.log" 2>&1 & echo $! > "$TMP/pid"; disown; }
stop()  { [ -f "$TMP/pid" ] || return 0; PID="$(cat "$TMP/pid")"; kill "$PID" 2>/dev/null; for i in 1 2 3 4 5 6 7 8 9 10; do kill -0 "$PID" 2>/dev/null || break; sleep 0.3; done; kill -9 "$PID" 2>/dev/null; rm -f "$TMP/pid"; }
wait_up() { for i in $(seq 1 40); do curl -s -o /dev/null "$BASE/health" && return 0; sleep 0.25; done; return 1; }
cleanup() { stop; rm -rf "$TMP"; }
trap cleanup EXIT

if curl -s -o /dev/null "$BASE/health"; then echo "端口 $PORT 已被占用，无法检查。"; exit 2; fi

IMG="$TMP/test.png"
"$PY" -c "from PIL import Image; Image.new('RGB',(8,8),(10,120,200)).save('$IMG',format='PNG')" || { echo "生成测试图失败。"; exit 1; }

start; wait_up || { echo "服务首次启动失败："; cat "$TMP/server.log"; exit 1; }
ID="$(curl -s -X POST "$BASE/api/jobs" -F "file=@$IMG" | "$PY" -c 'import sys,json; print(json.load(sys.stdin).get("id",""))')"
[ -n "$ID" ] || { echo "创建任务失败。"; cat "$TMP/server.log"; exit 1; }
DONE=""
for i in $(seq 1 40); do
  S="$(curl -s "$BASE/api/jobs/$ID" | "$PY" -c 'import sys,json; print(json.load(sys.stdin).get("status",""))')"
  if [ "$S" = "COMPLETED" ] || [ "$S" = "FAILED" ]; then DONE="$S"; break; fi
  sleep 0.25
done
[ "$DONE" = "COMPLETED" ] || { echo "任务未完成（状态：${DONE:-超时}）。"; cat "$TMP/server.log"; exit 1; }
echo "第一次启动：已创建并完成任务 id=${ID}"

stop; echo "服务已停止。"
start; wait_up || { echo "服务第二次启动失败："; cat "$TMP/server.log"; exit 1; }
RESP="$(curl -s "$BASE/api/jobs/$ID")"
GOT_STATUS="$(echo "$RESP" | "$PY" -c 'import sys,json; print(json.load(sys.stdin).get("status",""))')"
RESULT_URL="$(echo "$RESP" | "$PY" -c 'import sys,json; print(json.load(sys.stdin).get("result_url","") or "")')"
if [ "$GOT_STATUS" = "COMPLETED" ] && [ -n "$RESULT_URL" ]; then
  CODE="$(curl -s -o /dev/null -w '%{http_code}' "$BASE$RESULT_URL")"
  if [ "$CODE" = "200" ]; then
    echo "第二次启动：读回同一任务，状态 COMPLETED，结果文件可下载。重启恢复通过。"
    exit 0
  fi
fi
echo "第二次启动：读回失败（状态：${GOT_STATUS}，结果：${RESULT_URL}）。重启恢复不通过。"; exit 1
