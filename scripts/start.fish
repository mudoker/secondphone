#!/usr/bin/env fish
# Unified launcher for Second Phone: starts both Hub + local Agent using .env
set -l repo_dir (realpath (dirname (status -f))/..)
set -l hub_bin "$repo_dir/build/beszel_linux_amd64"
set -l agent_bin "$repo_dir/build/beszel-agent_linux_amd64"
set -l data_dir "$repo_dir/beszel_data"
set -l env_file "$repo_dir/.env"

# Load .env if present
if test -f "$env_file"
    for line in (cat "$env_file")
        set -l trimmed (string trim -- "$line")
        if test -z "$trimmed"; or string match -qr '^#' -- "$trimmed"
            continue
        end
        set -l kv (string split -m 1 '=' -- "$trimmed")
        if test (count $kv) -eq 2
            set -gx $kv[1] (string trim -c '"' -c "'" -- $kv[2])
        end
    end
end

set -q HUB_HOST; or set -gx HUB_HOST "0.0.0.0"
set -q HUB_PORT; or set -gx HUB_PORT "8090"
set -q AGENT_HOST; or set -gx AGENT_HOST "127.0.0.1"
set -q AGENT_PORT; or set -gx AGENT_PORT "45876"
set -q SYSTEM_NAME; or set -gx SYSTEM_NAME (hostname)

if not test -x "$hub_bin"; or not test -x "$agent_bin"
    echo "Binaries not found in $repo_dir/build. Run: make build"
    exit 1
end

set -l lan_ip (ip -4 -brief addr show | awk '$1 != "lo" && $2 == "UP" { split($3, a, "/"); print a[1]; exit }')

# Reset extended keyboard protocols (modifyOtherKeys / Kitty) so Ctrl+C always sends SIGINT
printf '\e[>4;0m\e[<u'

echo "Starting Second Phone (Hub + Local Agent)..."
echo "  iPhone StandBy Desk: http://$lan_ip:$HUB_PORT/desk"
echo "  Admin Dashboard:     http://$lan_ip:$HUB_PORT/"
echo "  Local Agent:         $SYSTEM_NAME ($AGENT_HOST:$AGENT_PORT)"
echo "  Press Ctrl+C to stop both."
echo ""

set -lx GOMEMLIMIT 64MiB
"$hub_bin" serve --http "$HUB_HOST:$HUB_PORT" --dir "$data_dir" &
set -l hub_pid $last_pid

function _cleanup_second_phone --on-signal INT --on-signal TERM --on-event fish_exit
    kill $agent_pid 2>/dev/null
    kill $hub_pid 2>/dev/null
end

# Wait briefly for hub to boot, then read its public key and launch local agent
set -l pub_key ""
for i in (seq 1 20)
    set pub_key (curl -sf "http://127.0.0.1:$HUB_PORT/api/beszel/info" | sed -n 's/.*"key":"\([^"]*\)".*/\1/p')
    if test -n "$pub_key"
        break
    end
    sleep 0.25
end

if test -n "$pub_key"
    set -lx GOMEMLIMIT 48MiB
    set -lx KEY "$pub_key"
    set -lx LISTEN "$AGENT_HOST:$AGENT_PORT"
    "$agent_bin" &
    set -g agent_pid $last_pid
    echo "Local agent connected ($SYSTEM_NAME -> http://127.0.0.1:$HUB_PORT)"
else
    echo "Warning: could not fetch hub public key; local agent was not started."
end

wait $hub_pid
