#!/usr/bin/env bash
# ShareItUp 로컬 실행 스크립트 (Docker 없이 Go + Node.js + PostgreSQL로 직접 실행)
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
export DATABASE_URL="${DATABASE_URL:-postgres://postgres:postgres@localhost:5432/shareitup?sslmode=disable}"
export INTERNAL_SECRET="${INTERNAL_SECRET:-shareitup-local-secret}"
export AUTH_SERVICE_URL="http://localhost:8081"
export TRACK_SERVICE_URL="http://localhost:8082"
export APS_SERVICE_URL="http://localhost:8083"
export NOTES_SERVICE_URL="http://localhost:8084"
export STATIC_DIR="$ROOT_DIR/web/dist"

echo "=== [1/4] 사전 도구 확인 (Go, Node.js, npm) ==="
command -v go >/dev/null || { echo "[오류] Go 1.24 이상을 설치해 주세요: https://go.dev/dl/"; exit 1; }
command -v npm >/dev/null || { echo "[오류] Node.js 20 이상을 설치해 주세요: https://nodejs.org/"; exit 1; }

echo "=== [2/4] 프론트엔드(React) 빌드 ==="
cd "$ROOT_DIR/web"
if [ ! -d node_modules ]; then
  npm install --legacy-peer-deps
fi
npm run build

echo "=== [3/4] Go 5개 마이크로서비스 실행 ==="
PIDS=()
cleanup() {
  echo ""
  echo "서비스를 종료합니다..."
  for pid in "${PIDS[@]}"; do
    kill "$pid" 2>/dev/null || true
  done
}
trap cleanup EXIT INT TERM

(cd "$ROOT_DIR/services/auth"    && PORT=8081 go run ./cmd/server) & PIDS+=($!)
(cd "$ROOT_DIR/services/track"   && PORT=8082 go run ./cmd/server) & PIDS+=($!)
(cd "$ROOT_DIR/services/aps"     && PORT=8083 go run ./cmd/server) & PIDS+=($!)
(cd "$ROOT_DIR/services/notes"   && PORT=8084 go run ./cmd/server) & PIDS+=($!)
sleep 2
(cd "$ROOT_DIR/services/gateway" && PORT=8080 go run ./cmd/server) & PIDS+=($!)

echo ""
echo "=== [4/4] 실행 완료! ==="
echo "브라우저에서 접속하세요: http://localhost:8080"
echo "종료하려면 Ctrl+C 를 누르세요."
wait
