@echo off
chcp 65001 >nul
REM ShareItUp 로컬 실행 스크립트 (Windows용 - Docker 없이 직접 실행)
setlocal

set ROOT_DIR=%~dp0..
if "%DATABASE_URL%"=="" set DATABASE_URL=postgres://postgres:postgres@localhost:5432/shareitup?sslmode=disable
if "%INTERNAL_SECRET%"=="" set INTERNAL_SECRET=shareitup-local-secret
set AUTH_SERVICE_URL=http://localhost:8081
set TRACK_SERVICE_URL=http://localhost:8082
set APS_SERVICE_URL=http://localhost:8083
set NOTES_SERVICE_URL=http://localhost:8084
set STATIC_DIR=%ROOT_DIR%\web\dist

echo === [1/3] 프론트엔드(React) 빌드 ===
cd /d "%ROOT_DIR%\web"
if not exist node_modules (
  call npm install --legacy-peer-deps
)
call npm run build

echo === [2/3] Go 5개 마이크로서비스 실행 (새 창) ===
start "ShareItUp-Auth"    cmd /k "cd /d %ROOT_DIR%\services\auth && set PORT=8081 && go run ./cmd/server"
start "ShareItUp-Track"   cmd /k "cd /d %ROOT_DIR%\services\track && set PORT=8082 && go run ./cmd/server"
start "ShareItUp-APS"     cmd /k "cd /d %ROOT_DIR%\services\aps && set PORT=8083 && go run ./cmd/server"
start "ShareItUp-Notes"   cmd /k "cd /d %ROOT_DIR%\services\notes && set PORT=8084 && go run ./cmd/server"
timeout /t 3 /nobreak >nul
start "ShareItUp-Gateway" cmd /k "cd /d %ROOT_DIR%\services\gateway && set PORT=8080 && go run ./cmd/server"

echo.
echo === [3/3] 실행 완료! ===
echo 브라우저에서 http://localhost:8080 으로 접속하세요.
echo (PostgreSQL에 shareitup 데이터베이스가 생성되어 있어야 합니다.)
pause
