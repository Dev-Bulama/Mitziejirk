#!/bin/bash
# Pulls the newest version from GitHub and restarts the site. Run from cron; does nothing when there is nothing new.
#   bash scripts/deploy.sh          deploy if there is a new version
#   bash scripts/deploy.sh --force  install and restart again, even without a new version
# The copy on the host always becomes what is on GitHub, so do not edit code here. .env and photos are never touched.
# If a new version does not start, the last one is put back and the broken one is not tried again.

main() {
  set -uo pipefail
  APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"; cd "$APP" || exit 1
  mkdir -p tmp storage
  exec 9> tmp/deploy.lock; flock -n 9 || exit 0
  [ -f .env ] || { echo "Run npm run begin first."; exit 1; }
  local force=0; [ "${1:-}" = "--force" ] && force=1

  # cPanel keeps Node in ~/nodevenv/<app folder>/<version>. Cron does not know that.
  local venv; venv="$(ls -d "$HOME/nodevenv/${APP#"$(cd "$HOME" && pwd -P)"/}"/*/bin/activate 2>/dev/null | sort -V | tail -1)"
  if [ -n "$venv" ]; then set +u; . "$venv"; set -u; cd "$APP" || exit 1; fi
  command -v node >/dev/null || { say "Node was not found. Create the app in Setup Node.js App first."; exit 1; }

  local branch old new site before
  branch="$(git rev-parse --abbrev-ref HEAD)"; old="$(git rev-parse HEAD)"
  git fetch -q --depth 1 origin "$branch" || { say "Could not reach GitHub. Will try again."; exit 1; }
  new="$(git rev-parse FETCH_HEAD)"
  if [ $force = 0 ]; then
    [ "$old" = "$new" ] && exit 0
    [ "$(cat storage/deploy-bad 2>/dev/null)" = "$new" ] && exit 0
  fi
  site="$(node -p "require('./config').siteUrl")"; before="$(health)"
  say "Deploying ${new:0:7} (was ${old:0:7})"
  put "$new" "$old" $force; local result=$?
  if [ $result = 0 ] && works; then rm -f storage/deploy-bad; say "Done"; exit 0; fi
  if [ $result = 2 ]; then git reset -q --hard "$old"; say "Packages did not download. Staying on ${old:0:7} and trying again next time."; exit 1; fi
  say "${new:0:7} does not work here. Putting ${old:0:7} back."
  echo "$new" > storage/deploy-bad
  put "$old" "$new" 1 && say "${old:0:7} is back" || say "Could not put ${old:0:7} back. Please look at the messages above."
  exit 1
}
say() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }
health() { curl -fsS -m 40 "$site/healthz" 2>/dev/null; }
# Only blames the new version if the address answered before it.
works() { [ "$before" = ok ] || return 0; for _ in 1 2 3 4 5; do sleep 3; [ "$(health)" = ok ] && return 0; done; return 1; }
# Returns 2 when only the package download failed, which may work next time.
# put <version> <version before> <install packages anyway>
put() {
  git reset -q --hard "$1" || return 1
  if [ "$3" = 1 ] || ! git diff --quiet "$2" "$1" -- package.json package-lock.json; then npm install --omit=dev --no-audit --no-fund --no-save || return 2; fi
  node scripts/migrate.js || return 1
  node -e "require('./app'); process.exit(0)" || return 1 # finds a version that cannot start before anyone sees it
  touch tmp/restart.txt
}
main "$@"
