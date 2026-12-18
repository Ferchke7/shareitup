# ShareItUp 실행 및 배포 가이드 (교수님 평가용)

라이브 데모(설치 없이 즉시 확인): **https://progress.duda.uz**

---

## 방법 1. Docker 없이 로컬 PC에서 바로 실행하기 (Go + Node.js + PostgreSQL)

### 1) 사전 준비
- **Go 1.24+** (`https://go.dev/dl/`)
- **Node.js 20+** (`https://nodejs.org/`)
- **PostgreSQL 16** 실행 후 빈 데이터베이스 1개 생성:
  ```sql
  CREATE DATABASE shareitup;
  ```
  *(테이블 마이그레이션은 각 Go 서비스 시작 시 자동으로 생성됩니다.)*

### 2) 원클릭 실행
- **Windows**: `scripts\run-local.bat` 더블 클릭 (또는 터미널에서 실행)
  - 비밀번호가 기본값(`postgres`)과 다르면 실행 전 `set DATABASE_URL=postgres://postgres:비밀번호@localhost:5432/shareitup?sslmode=disable` 입력
- **macOS / Linux**:
  ```bash
  chmod +x scripts/run-local.sh
  ./scripts/run-local.sh
  ```
- 실행이 끝나면 브라우저에서 **`http://localhost:8080`** 으로 접속합니다.

---

## 방법 2. Docker Compose로 한 번에 실행하기 (가장 간단)

PostgreSQL까지 자동으로 실행되며 별도 DB 설정이 필요 없습니다.
```bash
docker compose up -d --build
```
- 접속 주소: **`http://localhost:8080`**
- 종료: `docker compose down`

---

## 방법 3. 운영 서버 배포 과정 (https://progress.duda.uz)

1. 코드 변경 후 단위 테스트 및 프론트엔드 빌드 검증:
   ```bash
   go test ./services/notes/... ./services/aps/... ./services/gateway/...
   cd web && npm run build
   ```
2. 운영 VPS 서버로 소스 동기화 (`rsync`) 후 무중단 컨테이너 재빌드:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
   ```
3. 배포 확인:
   - `https://progress.duda.uz/` → HTTP 200
   - `https://progress.duda.uz/api/v1/health` → `{"service":"gateway","status":"ok"}`
