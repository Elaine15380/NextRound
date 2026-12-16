#!/bin/sh
set -eu
base=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
private="$base/../private"
env_file="$private/runtime/.env"
compose="$base/eval-compose.yml"
case "${1:-}" in
  init)
    test ! -e "$env_file" || { echo '评测配置已存在；不会覆盖。'; exit 1; }
    umask 077
    mkdir -p "$private/runtime/postgres" "$private/runtime/media" "$private/runtime/index"
    python3 - "$env_file" <<'PY'
import secrets, sys
with open(sys.argv[1], "x", encoding="utf-8") as f:
    for key in ("EVAL_ADMIN_PASSWORD", "EVAL_APP_PASSWORD", "EVAL_SECRET_KEY", "EVAL_API_KEY"):
        f.write(key + "=" + secrets.token_hex(32) + "\n")
PY
    echo '已创建评测独立配置。'
    ;;
  start)
    test -f "$env_file" || { echo '请先运行 init。'; exit 1; }
    docker compose --env-file "$env_file" -f "$compose" up -d --no-build --pull never
    ;;
  stop)
    docker compose --env-file "$env_file" -f "$compose" stop
    ;;
  status)
    docker compose --env-file "$env_file" -f "$compose" ps
    ;;
  down)
    docker compose --env-file "$env_file" -f "$compose" down
    ;;
  *) echo '用法：sh evalctl.sh init|start|stop|status|down；down 保留数据卷，不自动删除持久数据。'; exit 2 ;;
esac
