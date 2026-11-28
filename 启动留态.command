#!/bin/zsh
set -e

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$APP_DIR"

if curl -sf http://127.0.0.1:4174/api/health >/dev/null 2>&1; then
  open http://127.0.0.1:4174
  exit 0
fi

if [[ ! -d node_modules ]]; then
  npm install --cache "${TMPDIR:-/private/tmp}/keepstate-npm-cache"
fi

if [[ ! -f dist/index.html ]]; then
  npm run build
fi

nohup npm start > .keepstate.log 2>&1 &

for _ in {1..30}; do
  if curl -sf http://127.0.0.1:4174/api/health >/dev/null 2>&1; then
    open http://127.0.0.1:4174
    exit 0
  fi
  sleep 0.2
done

echo "留态未能启动。请查看 $APP_DIR/.keepstate.log"
read "?按回车关闭"
exit 1
