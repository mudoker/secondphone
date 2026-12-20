#!/bin/sh
set -eu

case "${1:-}" in
  health|fingerprint|help|-h|--help|-v|--version)
    exec /beszel-agent "$@"
    ;;
esac

if [ -z "${KEY:-}" ] && [ -z "${KEY_FILE:-}" ]; then
  HUB_INFO_URL="${HUB_INFO_URL:-http://127.0.0.1:${HUB_PORT:-8090}/api/beszel/info}"
  pub_key=""
  i=0
  while [ "$i" -lt 60 ]; do
    pub_key="$(curl -sf "$HUB_INFO_URL" 2>/dev/null | sed -n 's/.*"key":"\([^"]*\)".*/\1/p' || true)"
    if [ -n "$pub_key" ]; then
      break
    fi
    i=$((i + 1))
    sleep 0.5
  done
  if [ -z "$pub_key" ]; then
    echo "error: could not fetch hub public key from ${HUB_INFO_URL}" >&2
    exit 1
  fi
  export KEY="$pub_key"
fi

LISTEN="${LISTEN:-${AGENT_HOST:-127.0.0.1}:${AGENT_PORT:-45876}}"
export LISTEN

exec /beszel-agent "$@"
