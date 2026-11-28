#!/bin/zsh
set -eu
APP_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$APP_DIR"
URL=http://127.0.0.1:4174
if curl --noproxy '*' -fsS --max-time 2 "$URL/api/health" >/dev/null 2>&1; then
  open "$URL"
  exit 0
fi
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ ! -d node_modules ]]; then npm ci; fi
if [[ ! -f dist/index.html ]]; then npm run build; fi
node server/index.mjs &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true' EXIT
for n in {1..40}; do
  if ! kill -0 "$server_pid" 2>/dev/null; then wait "$server_pid"; exit 1; fi
  if curl --noproxy '*' -fsS --max-time 2 "$URL/api/health" >/dev/null 2>&1; then
    open "$URL"
    echo "工作台已打开。使用期间可最小化此窗口，关闭窗口会停止本机服务。"
    wait "$server_pid"
    exit
  fi
  sleep 0.2
done
echo "工作台启动超时。"
exit 1
