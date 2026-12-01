#!/usr/bin/env bash
# One-time set-up of the auto-blog writer on this machine (the server's host, or your own computer).
# It checks what is needed, connects Codex to the site, and can install the daily schedule.
# Safe to run again: it only adds what is missing.
#
#   ./scripts/autoblog-setup.sh              check and connect
#   ./scripts/autoblog-setup.sh --schedule   also install the schedule (08:00, 13:00 and 18:00)
#   ./scripts/autoblog-setup.sh --unschedule remove the schedule
#
# Like the run script, this is only a client of the site: it talks to it over HTTP. It never
# starts the application, never opens its database, and changes nothing outside this user's own
# Codex settings and crontab. In production the site stays the single process inside its Docker
# container; this script does not create, restart or alter any container.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$PATH:/usr/local/bin:/opt/homebrew/bin:$HOME/.local/bin:$HOME/.npm-global/bin:$HOME/bin"
. scripts/autoblog-lib.sh
project="$(pwd)"
ok() { echo "  ok    $1"; }
bad() { echo "  FIX   $1"; problems=$((problems + 1)); }
problems=0
marker="# codecstudio-autoblog"

if [ "${1:-}" = "--unschedule" ]; then
  { crontab -l 2>/dev/null | grep -v "$marker" || true; } | crontab -
  echo "The auto-blog schedule has been removed."
  exit 0
fi

settings_file="$(autoblog_env_file)"
case "$settings_file" in /*) ;; *) settings_file="$project/$settings_file" ;; esac

echo "Auto-blog set-up"
command -v curl >/dev/null 2>&1 && ok "curl" || bad "curl is not installed."
if command -v codex >/dev/null 2>&1; then
  ok "Codex $(codex --version 2>/dev/null | head -n 1)"
  if codex login status >/dev/null 2>&1; then ok "Codex is signed in"; else bad "Codex is not signed in. Run: codex login   (on a server without a browser: codex login --device-auth)"; fi
else
  bad "Codex is not installed for this user. See https://developers.openai.com/codex/cli for how to install it."
fi
if [ -r "$settings_file" ]; then ok "Settings file: $settings_file"; else bad "The settings file $settings_file cannot be read. Create it, or point AUTOBLOG_ENV_FILE at the right file."; fi
token="$(setting AUTOBLOG_MCP_TOKEN)"
[ -n "$token" ] && ok "Access key found" || bad "AUTOBLOG_MCP_TOKEN is missing from $settings_file. Use the key from Admin → Auto-blog → Connect."

site_url="$(site_address)"
if answers "$site_url"; then ok "The site answers at $site_url"; else bad "The site does not answer at $site_url. Set AUTOBLOG_SITE_URL in $settings_file to the address it listens on."; fi

if [ "$problems" -gt 0 ]; then
  echo; echo "$problems thing(s) to fix above, then run this again."
  exit 1
fi

# Prove the key is accepted before anything is connected or scheduled. This only reads the tool list.
status="$(curl -sS -m 15 -o /dev/null -w '%{http_code}' -X POST "$site_url/mcp" -H "Authorization: Bearer $token" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' || true)"
if [ "$status" = "200" ]; then ok "The site accepted the access key"; else echo "  FIX   The site refused the access key (status $status). Check AUTOBLOG_MCP_TOKEN matches the key shown in Admin → Auto-blog → Connect. Do not create a new key unless you mean to replace the old one."; exit 1; fi

# Connect Codex to this site (replacing an older entry, so the address is always right).
codex mcp remove codecstudio >/dev/null 2>&1 || true
codex mcp add codecstudio --url "$site_url/mcp" --bearer-token-env-var AUTOBLOG_MCP_TOKEN >/dev/null
ok "Codex is connected to $site_url/mcp"

if [ "${1:-}" = "--schedule" ]; then
  log="$(setting AUTOBLOG_LOG)"; log="${log:-$HOME/.local/state/codecstudio/autoblog.log}"
  mkdir -p "$(dirname "$log")"
  line="0 8,13,18 * * * cd \"$project\" && AUTOBLOG_ENV_FILE=\"$settings_file\" ./scripts/autoblog-run.sh >> \"$log\" 2>&1 $marker"
  { crontab -l 2>/dev/null | grep -v "$marker" || true; echo "$line"; } | crontab -
  ok "Scheduled for this user: every day at 08:00, 13:00 and 18:00 (this machine's clock)"
  ok "Output goes to $log"
  echo; echo "Ready. To stop it later: ./scripts/autoblog-setup.sh --unschedule"
else
  echo; echo "Ready. Try one session now:   ./scripts/autoblog-run.sh"
  echo "Then make it automatic:       ./scripts/autoblog-setup.sh --schedule"
fi
