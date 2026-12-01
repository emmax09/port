#!/usr/bin/env bash
# One auto-blog session: Codex researches, writes and publishes a batch of articles through this
# site's MCP connection. Run it by hand, or on a schedule (see Admin → Auto-blog → Connect).
#
# Needs: the site running, Codex signed in, `codex mcp add codecstudio …` done once, and
# AUTOBLOG_MCP_TOKEN=<your access key> in the project's .env file.
set -euo pipefail
cd "$(dirname "$0")/.."
# A scheduler (cron) starts with a short search path, so add the usual places Codex and Node are installed.
export PATH="$PATH:/usr/local/bin:/opt/homebrew/bin:$HOME/.local/bin:$HOME/.npm-global/bin:$HOME/bin"

if [ -f .env ]; then
  token_line="$(grep -E '^AUTOBLOG_MCP_TOKEN=' .env | tail -n 1 || true)"
  if [ -n "$token_line" ]; then
    value="${token_line#AUTOBLOG_MCP_TOKEN=}"; value="${value%\"}"; value="${value#\"}"
    export AUTOBLOG_MCP_TOKEN="$value"
  fi
fi
if [ -z "${AUTOBLOG_MCP_TOKEN:-}" ]; then
  echo "AUTOBLOG_MCP_TOKEN is not set. Create an access key in Admin → Auto-blog → Connect and add it to .env." >&2
  exit 1
fi
if ! command -v codex >/dev/null 2>&1; then
  echo "The codex command was not found. Install Codex and sign in first." >&2
  exit 1
fi

# Where the site is. On the same computer this is the local address; set AUTOBLOG_SITE_URL in .env
# (for example https://codecstudio.xyz) when Codex runs somewhere else.
site_url="${AUTOBLOG_SITE_URL:-}"
if [ -z "$site_url" ] && [ -f .env ]; then
  site_url="$(grep -E '^AUTOBLOG_SITE_URL=' .env | tail -n 1 | cut -d= -f2- | tr -d '"' || true)"
  [ -n "$site_url" ] || site_url="$(grep -E '^APP_ORIGIN=' .env | tail -n 1 | cut -d= -f2- | tr -d '"' || true)"
fi
site_url="${site_url:-http://localhost:5100}"; site_url="${site_url%/}"

echo "== Auto-blog run: $(date '+%Y-%m-%d %H:%M') =="
transcript="$(mktemp)"
trap 'rm -f "$transcript"' EXIT
# Read-only sandbox: this run may browse, make images and call the site's tools, but not change files here.
# An unattended run cannot stop to ask, so this site's own tools are approved for this run only.
codex exec --sandbox read-only \
  -c 'mcp_servers.codecstudio.default_tools_approval_mode="approve"' \
  "$(cat scripts/autoblog-prompt.md)${AUTOBLOG_EXTRA:+

$AUTOBLOG_EXTRA}" 2>&1 | tee "$transcript"

# Codex cannot send files itself, so the banners it made are attached here. Each is listed by Codex
# on a line of the form COVER|<article id>|<image file>|<inscription>|<description>.
urlencode() { python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1]))' "$1"; }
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
