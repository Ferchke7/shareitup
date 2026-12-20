# ShareItUp 3.0 실행 및 배포 가이드 (기말고사 대체 프로젝트 · 교수님 평가용)

- **작성자:** Majitov Ferdavs (학번: 266727, 전남대학교)
- **라이브 운영 서비스 (설치 없이 즉시 확인):** **https://progress.duda.uz**
- **인터랙티브 24개 화면 동작 가이드:** `docs/redesign/ShareItUp.html` (브라우저에서 더블 클릭하여 실행)
- **네이티브 데스크톱·모바일 릴리스 (`v2.0.1`):** **https://github.com/Ferchke7/ShareItUp-Native/releases/tag/v2.0.1**

---

## 방법 1. Docker 없이 일반 PC에서 바로 실행하기 (Go + Node.js + PostgreSQL)

### 1) 사전 준비
- **Go 1.24 이상** (`https://go.dev/dl/`)
- **Node.js 20 이상** (`https://nodejs.org/`)
- **PostgreSQL 16** 실행 후 빈 데이터베이스 1개 생성:
  ```sql
  CREATE DATABASE shareitup;
  ```
  *(11개 핵심 테이블과 인덱스는 각 Go 마이크로서비스 시작 시 자동으로 마이그레이션됩니다.)*

### 2) 원클릭 자동 실행 스크립트
- **Windows:**
  - 압축을 푼 폴더에서 `scripts\run-local.bat` 더블 클릭 (또는 명령 프롬프트에서 실행)
  - PostgreSQL 비밀번호가 기본값(`postgres`)과 다르면 실행 전 아래 환경변수 지정:
    `set DATABASE_URL=postgres://postgres:비밀번호@localhost:5432/shareitup?sslmode=disable`
- **macOS / Linux:**
  ```bash
  chmod +x scripts/run-local.sh
  ./scripts/run-local.sh
  ```
- 스크립트가 React 프로덕션 번들을 빌드하고 5개 Go 서비스(`auth :8081`, `track :8082`, `aps :8083`, `notes :8084`, `gateway :8080`)를 순서대로 띄웁니다.
- 실행 후 브라우저에서 **`http://localhost:8080`** 으로 접속합니다.

---

## 방법 2. Docker Compose로 한 번에 실행하기 (가장 간단)

PostgreSQL 16 컨테이너까지 자동으로 구성되므로 별도 DB 설치가 필요 없습니다.
```bash
docker compose up -d --build
```
- 접속 주소: **`http://localhost:8080`**
- 종료 명령: `docker compose down`

---

## 방법 3. 주요 기능 빠른 확인 순서 (약 2분 소요)

1. **회원가입 / 로그인 (`AuthPage`):** 우측 상단 `한국어 | EN | RU` 토글에서 `한국어` 확인 후 계정을 생성합니다.
2. **새 도서·목표 플랜 생성 (`블루프린트 스튜디오`):** 좌측 사이드바 하단 **「+ 새 도서·목표 플랜」** 클릭 → 추천 도서(『데이터 중심 애플리케이션 설계(DDIA)』 등) 선택 또는 목차 텍스트 붙여넣기 → 우측 **실시간 APS 완료일 예측** 확인 후 생성합니다.
3. **오늘 집중 & Split 집중 에디터:** **「오늘 집중」** 화면의 3구간 페이지 진행 바에서 **「▶ 25:00 집중 시작 + 노트 열기」** 클릭 → 마크다운·코드 블록 작성, 우측 `25:00` 포모도로 타이머 및 읽은 페이지 기록(`저장 ✓`), 상단 `410px` 팝오버(`문서 정보`, `활동 로그·Diff`, `연결`, `게시·공유`)를 확인합니다.
4. **주간 비중첩 일정표 & 통합 검색:** 좌측 **「일정·가용 시간」**에서 날짜 간 중복 없는 페이지 배정표와 마감 부족 3종 해결 카드를 확인하고, **`Ctrl+K` (`⌘K`)** 로 4단계 랭킹 검색 및 실시간 미리보기를 테스트합니다.

---

## 방법 4. 실제 운영 서버 배포 과정 (https://progress.duda.uz)

1. 백엔드 단위 테스트 및 프론트엔드 빌드 검증:
   ```bash
   go test ./...
   cd web && npm test && npm run build
   ```
2. 운영 리눅스 서버로 소스 동기화 (`rsync`) 후 멀티스테이지 컨테이너 무중단 재빌드:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
   ```
3. 헬스 체크 검증:
   - `https://progress.duda.uz/` → HTTP 200
   - `https://progress.duda.uz/api/v1/health` → `{"service":"gateway","status":"ok"}`
