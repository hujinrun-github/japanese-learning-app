#!/usr/bin/env bash
# Repeat the coastal-site checks on disposable schemas and loopback HTTP servers.
set -euo pipefail
cd "$(dirname "$0")/../../.."
export PATH="$PWD/tmp/npm/bin:$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin:$PATH"
pg=${PG_BIN:-"$PWD/tmp/node_modules/@embedded-postgres/darwin-arm64/native/bin"}
if [[ ! -x "$pg/initdb" ]]; then pg=$(dirname "$(command -v initdb)"); fi
stage=${1:-all}
case "$stage" in all|grid|paths|review|off) ;; *) echo "Expected all, grid, paths, review or off" >&2; exit 2;; esac
mkdir -p tmp
out=$(mktemp -d "$PWD/tmp/coast-review.XXXXXXXX")
echo "Evidence $out"
sandbox=$(mktemp -d /tmp/coastdb.XXXXXXXX)
cleanup() {
  if [[ -f "$sandbox/pg/postmaster.pid" ]];then
    "$pg/pg_ctl" -D "$sandbox/pg" -m fast -w stop || return 1
  fi
  rm -rf "$sandbox"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
unset PGHOST PGHOSTADDR PGPORT PGSERVICE PGOPTIONS PGPASSFILE PGPASSWORD COAST_RECHECK COAST_STEPS COAST_GRID COAST_HOME_OFF
"$pg/initdb" -D "$sandbox/pg" -U coast -A trust -E UTF8 --locale=C > "$sandbox/init.log"
"$pg/pg_ctl" -D "$sandbox/pg" -l "$sandbox/postgres.log" -o "-c listen_addresses='' -k $sandbox" -w start
export DATABASE_URL="postgres://coast@/postgres?host=$sandbox&sslmode=disable"
export DATABASE_URL_TEST="postgres://coast@/coast_test?host=$sandbox&sslmode=disable"
export APP_TIMEZONE=Asia/Shanghai REQUIRE_TEST_DATABASE=1 STUDY_V2=on VITE_STUDY_V2=on VITE_STUDY_HOME=on
make -e test-db >/dev/null
run_coast_browser() {
  local name=$1
  shift
  if [[ "$stage" == all || "$stage" == "$name" ]]; then
    env COAST_OUT="$out/$name" "$@" go test -tags studybrowser -run '^TestCoastBrowser$' -count=1 -timeout 30m -v ./backend/cmd/server | tee "$out/$name.log"
  fi
}
run_coast_browser review COAST_RECHECK=all
run_coast_browser paths COAST_STEPS=all
run_coast_browser grid COAST_GRID=1
run_coast_browser off COAST_STEPS=off COAST_HOME_OFF=1
