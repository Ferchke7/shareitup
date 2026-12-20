#!/usr/bin/env bash
# 제출용 ShareItUp_Project.zip 자동 패키징 스크립트 (node_modules, .git 제외)
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT_ZIP="$ROOT_DIR/docs/final-report/ShareItUp_Project.zip"
rm -f "$OUT_ZIP"
cd "$ROOT_DIR"
zip -rq "$OUT_ZIP" \
  README.md \
  README_KR.md \
  DEPLOY.md \
  .env.example \
  go.work \
  go.work.sum \
  docker-compose.yml \
  deploy \
  scripts/run-local.sh \
  scripts/run-local.bat \
  scripts/make-zip.sh \
  pkg \
  services \
  web/package.json \
  web/index.html \
  web/tsconfig.json \
  web/vite.config.ts \
  web/src \
  web/tests
ls -lh "$OUT_ZIP"
