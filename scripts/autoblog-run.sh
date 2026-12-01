#!/usr/bin/env bash
# One auto-blog session: Codex researches, writes and publishes a batch of articles through this
# site's MCP connection. Run it by hand, or on a schedule (./scripts/autoblog-setup.sh --schedule).
#
# This script is only a client of the site. It talks to it over HTTP and never starts the
# application or opens its database, so it is safe to run beside the live site (including the
# production Docker container).
#
# Needs: the site running, Codex signed in, ./scripts/autoblog-setup.sh run once, and
# AUTOBLOG_MCP_TOKEN in the writer's settings file (.env here, or the file in AUTOBLOG_ENV_FILE).
set -euo pipefail
cd "$(dirname "$0")/.."
# A scheduler (cron) starts with a short search path, so add the usual places Codex is installed.
export PATH="$PATH:/usr/local/bin:/opt/homebrew/bin:$HOME/.local/bin:$HOME/.npm-global/bin:$HOME/bin"
. scripts/autoblog-lib.sh

AUTOBLOG_MCP_TOKEN="$(setting AUTOBLOG_MCP_TOKEN)"; export AUTOBLOG_MCP_TOKEN
if [ -z "$AUTOBLOG_MCP_TOKEN" ]; then
  echo "AUTOBLOG_MCP_TOKEN is not set. Create an access key in Admin → Auto-blog → Connect and add it to $(autoblog_env_file)." >&2
  exit 1
fi
if ! command -v codex >/dev/null 2>&1; then
  echo "The codex command was not found. Install Codex and sign in first." >&2
  exit 1
fi

# Where the site is. Banners are sent straight to it (see site_address in autoblog-lib.sh).
site_url="$(site_address)"

# Only one session at a time: a scheduled run that starts while another is still writing steps aside.
lock="${TMPDIR:-/tmp}/codecstudio-autoblog.lock"
if ! mkdir "$lock" 2>/dev/null; then
  # A lock older than three hours is left over from a run that was cut off.
  if [ -n "$(find "$lock" -maxdepth 0 -mmin +180 2>/dev/null)" ]; then rmdir "$lock" 2>/dev/null || true; mkdir "$lock"; else echo "Another auto-blog session is still running. Skipping this one."; exit 0; fi
fi
transcript="$(mktemp)"
trap 'rm -f "$transcript"; rmdir "$lock" 2>/dev/null || true' EXIT

# The site must be up before anything is written.
if ! curl -fsS -m 10 -o /dev/null "$site_url/api/health"; then
  echo "The site did not answer at $site_url. Start it (or set AUTOBLOG_SITE_URL) and try again." >&2
  exit 1
fi

echo "== Auto-blog run: $(date '+%Y-%m-%d %H:%M') =="
# Read-only sandbox: this run may browse, make images and call the site's tools, but not change files here.
# An unattended run cannot stop to ask, so this site's own tools are approved for this run only.
# The model that writes: GPT-6 Luna at its highest reasoning setting. Change either with
# AUTOBLOG_MODEL / AUTOBLOG_EFFORT (in the settings file or the environment).
model="$(setting AUTOBLOG_MODEL)"; effort="$(setting AUTOBLOG_EFFORT)"
model="${model:-gpt-6-luna}"; effort="${effort:-max}"
echo "Writer: $model ($effort reasoning)"
limit=""; command -v timeout >/dev/null 2>&1 && limit="timeout 90m"
$limit codex exec --sandbox read-only \
  --model "$model" -c "model_reasoning_effort=\"$effort\"" \
  -c 'mcp_servers.codecstudio.default_tools_approval_mode="approve"' \
  "$(cat scripts/autoblog-prompt.md)${AUTOBLOG_EXTRA:+

$AUTOBLOG_EXTRA}" < /dev/null 2>&1 | tee "$transcript" || echo "The writing session ended early (see above). Any finished banners are still attached below."

# Codex cannot send files itself, so the banners it made are attached here. Each is listed by Codex
# on a line of the form COVER|<article id>|<image file>|<inscription>|<description>.
{ grep -E '^COVER\|' "$transcript" || true; } | sort -u | while IFS='|' read -r _ article_id image_path image_label image_alt; do
  article_id="$(printf '%s' "$article_id" | tr -d '[:space:]')"
  image_path="$(printf '%s' "$image_path" | sed 's/^ *//; s/ *$//')"
  if [ -z "$article_id" ] || [ ! -f "$image_path" ]; then echo "Banner skipped (file not found): $image_path"; continue; fi
  case "$image_path" in *.jpg|*.jpeg) kind=image/jpeg ;; *.webp) kind=image/webp ;; *) kind=image/png ;; esac
  status="$(curl -sS -o /dev/null -w '%{http_code}' -X POST \
    -H "Authorization: Bearer $AUTOBLOG_MCP_TOKEN" -H "Content-Type: $kind" \
    --data-binary "@$image_path" "$site_url/mcp/cover/$article_id?label=$(urlencode "$image_label")&alt=$(urlencode "$image_alt")" || true)"
  if [ "$status" = "201" ]; then echo "Banner attached to article $article_id"; else echo "Banner for article $article_id was not accepted (status $status)"; fi
done
echo "== Finished: $(date '+%Y-%m-%d %H:%M') =="
