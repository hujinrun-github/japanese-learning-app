#!/usr/bin/env bash
# 从仓库根执行。测试副本不携带 .env.local、预览数据或旧报告。
set -euo pipefail
suite=${1:-smoke}
case "$suite" in
  ui|api|browser|reference|smoke|repro|manual) ;;
  *) echo 'usage: bash docs/testing/japanese-study-v2/run.sh [ui|api|browser|reference|smoke|repro|manual]' >&2; exit 2 ;;
esac
[[ -f internal/module/study/catalog.json && -f front/react/package.json ]] || exit 2
run=$(mktemp -d /tmp/study-cases.XXXXXXXX)
echo "Output $run"
mkdir "$run/tree"
pg=${PG_BIN:-$(dirname "$(command -v initdb || echo /missing/initdb)")}

cleanup() {
  if [[ -f "$run/pg/postmaster.pid" ]]; then
    "$pg/pg_ctl" -D "$run/pg" -m fast -w stop || return 1
  fi
  rm -rf "$run/pg" "$run/tree"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
export COPYFILE_DISABLE=1
if [[ "$suite" != api && "$suite" != repro ]]; then
  node -v
  tar --exclude='.vite*' --exclude='.env*' -cf - node_modules package*.json \
    front/react/{src,scripts,public,node_modules,index.html,vite.config.ts,package*.json,tsconfig*.json} |
    tar -xf - -C "$run/tree"
fi
if [[ "$suite" != ui ]]; then
  pg=$(cd "$pg" && pwd)
  cp -R backend internal Makefile go.mod go.sum "$run/tree/"
  go version
  "$pg/postgres" -V
  unset PGHOST PGHOSTADDR PGPORT PGSERVICE PGOPTIONS PGPASSFILE PGPASSWORD
  "$pg/initdb" -D "$run/pg" -U case_owner -A trust -E UTF8 --locale=C > "$run/init.log"
  "$pg/pg_ctl" -D "$run/pg" -l "$run/pg.log" -o "-c listen_addresses='' -k $run" -w start
  export DATABASE_URL="postgres://case_owner@/postgres?host=$run&sslmode=disable"
  export DATABASE_URL_TEST="postgres://case_owner@/study_cases_test?host=$run&sslmode=disable"
  export REQUIRE_TEST_DATABASE=1 APP_TIMEZONE=UTC STUDY_V2=on
  (cd "$run/tree" && make test-db)
fi
cd "$run/tree"
unset CASE_MANUAL
export VITE_STUDY_V2=on VITE_STUDY_HOME=on
if [[ "$suite" == ui || "$suite" == smoke ]]; then
  (cd front/react && node_modules/.bin/tsc --noEmit --incremental false)
  npm --prefix front/react test -- --reporter=verbose src/pages/study src/pages/home src/pages/studyplan \
    src/components/studyplan src/pages/auth src/api/client.test.ts src/router/returnTo.test.ts \
    src/components/layout/navigation.test.ts src/pages/note/NoteListPage.test.tsx 2>&1 | tee "$run/ui.log"
fi
if [[ "$suite" == api || "$suite" == smoke ]]; then
  go test -v -count=1 ./internal/module/study 2>&1 | tee "$run/api.log"
  go test -v -count=1 ./internal/data/postgres ./internal/module/word ./internal/module/studyplan ./backend/cmd/server \
    -run '^Test(StudyUpgradeFrom031|ConcurrentRetryRating|RateRetry|StudyRollback|WordStoreListByLevelLoadsExamplesInBatch|PostgresLessonSentenceTranslation|MonthlyCheckInsHTTP|WordReviewPlanTracksRatingsAndChecksInAtTarget)$' 2>&1 | tee -a "$run/api.log"
fi
if [[ "$suite" == browser || "$suite" == smoke ]]; then
  go test -tags studybrowser -count=1 -timeout 5m -v ./backend/cmd/server -run '^TestV2Journeys$' 2>&1 | tee "$run/browser.log"
fi
if [[ "$suite" == reference ]]; then
  # 旧脚本写 ../../docs/study-v2/screens，在本次临时副本中接收。
  mkdir -p docs/study-v2
  ln -s "$run/screens" docs/study-v2/screens
  mkdir "$run/screens"
  go test -tags studybrowser -count=1 -timeout 8m -v ./backend/cmd/server -run '^TestStudyBrowser(Home)?$' 2>&1 | tee "$run/reference.log"
fi
if [[ "$suite" == repro ]]; then
  go test -tags studyrepro -count=1 -v ./internal/module/study -run '^TestV2Repro' 2>&1 | tee "$run/repro.log"
fi
if [[ "$suite" == manual ]]; then
  CASE_MANUAL=1 VITE_STUDY_HOME="${CASE_HOME:-on}" go test -tags studybrowser -count=1 -v -timeout 65m ./backend/cmd/server -run '^TestV2Journeys$'
fi
