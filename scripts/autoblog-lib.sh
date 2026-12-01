# Shared by autoblog-run.sh and autoblog-setup.sh. Sourced, not run.
#
# These scripts are clients of the site: they talk to it over HTTP and never start the
# application or open its database. The site keeps running as the one process that owns the
# SQLite file (in production, the codecstudio-app Docker container).

# The writer's settings file: AUTOBLOG_ENV_FILE if set, otherwise .env in the project folder.
autoblog_env_file() { echo "${AUTOBLOG_ENV_FILE:-.env}"; }

# A value from the environment first, then from the settings file. Never prints anything else.
setting() {
  local name="$1" current="${!1:-}" file
  if [ -n "$current" ]; then printf '%s' "$current"; return 0; fi
  file="$(autoblog_env_file)"
  [ -r "$file" ] || return 0
  { grep -E "^${name}=" "$file" || true; } | tail -n 1 | cut -d= -f2- | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'\$/\1/"
}

# Percent-encodes text for a web address using only the shell, so the host needs no Node or Python.
urlencode() {
  local LC_ALL=C text="$1" out="" char i
  for ((i = 0; i < ${#text}; i++)); do
    char="${text:i:1}"
    case "$char" in
      [a-zA-Z0-9.~_-]) out+="$char" ;;
      *) out+="$(printf '%%%02X' "$(( $(printf '%d' "'$char") & 255 ))")" ;;
    esac
  done
  printf '%s' "$out"
}

answers() { curl -fsS -m 10 -o /dev/null "$1/api/health" 2>/dev/null; }

# Where the site can be reached from this machine. AUTOBLOG_SITE_URL wins. Otherwise the first of
# these that answers: the app's own port on this machine, then its public address.
site_address() {
  local chosen origin port candidate
  chosen="$(setting AUTOBLOG_SITE_URL)"
  if [ -n "$chosen" ]; then printf '%s' "${chosen%/}"; return 0; fi
  origin="$(setting APP_ORIGIN)"; origin="${origin%/}"; port="$(setting PORT)"
  for candidate in ${port:+"http://127.0.0.1:$port"} "$origin" "http://127.0.0.1:3000" "http://localhost:5100"; do
    [ -n "$candidate" ] || continue
    if answers "$candidate"; then printf '%s' "$candidate"; return 0; fi
  done
  printf '%s' "${origin:-http://localhost:5100}"
}
