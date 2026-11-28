# ShareItUp — Deployment & Self-Hosting Guide

Подробная инструкция по развёртыванию **ShareItUp** на собственном VPS (Ubuntu / Debian) или локально через Docker Compose.

---

## Требования к серверу

- **OS:** Linux (Ubuntu 22.04 / 24.04, Debian 12+) или Windows/macOS для локального запуска
- **CPU / RAM:** от 1 vCPU и 1 GB RAM (рекомендуется 2 GB RAM для быстрой сборки фронтенда)
- **Software:** Docker `24+` и Docker Compose v2 (`docker compose version`)
- **Ports:** `80` и `443` (если используется встроенный Caddy TLS) либо любой внутренний порт (например `127.0.0.1:8080`) за существующим Nginx

Установка Docker на чистый Ubuntu/Debian VPS:

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
# Перелогиньтесь или выполните: newgrp docker
```

---

## Вариант 1 — Быстрый деплой на VPS с автоматическим HTTPS (Caddy)

Рекомендуемый способ для чистого сервера. Caddy сам выпустит и будет обновлять бесплатный SSL-сертификат Let's Encrypt.

1. Направьте DNS `A`-запись вашего домена (например `study.example.com`) на IP сервера.
2. Склонируйте репозиторий и запустите скрипт установки:

```bash
git clone https://github.com/Ferchke7/shareitup.git
cd shareitup
bash deploy/install.sh study.example.com
```

Что делает `deploy/install.sh`:
- Генерирует `.env` с криптостойкими случайными `POSTGRES_PASSWORD` и `INTERNAL_SECRET`.
- Собирает Go-микросервисы (`auth`, `track`, `aps`, `notes`, `gateway`) и React-фронтенд.
- Запускает PostgreSQL 16, все 5 сервисов и Caddy (`--profile tls`).
- При старте все SQL-миграции применяются автоматически.

Проверка статуса:

```bash
docker compose --profile tls ps
curl -s https://study.example.com/api/v1/health
# Ожидаемый ответ: {"service":"gateway","status":"ok"}
```

---

## Вариант 2 — Деплой за существующим Nginx / Reverse Proxy

Если на сервере уже крутится Nginx (или `https-portal`, Traefik, Cloudflare Tunnel), запускайте стек **без** профиля `tls`.

1. Создайте `.env`:

```bash
git clone https://github.com/Ferchke7/shareitup.git
cd shareitup
cp .env.example .env
```

2. Отредактируйте `.env`:

```env
DOMAIN=study.example.com
APP_URL=https://study.example.com
APP_PORT=8089
POSTGRES_USER=shareitup
POSTGRES_PASSWORD=<сгенерируйте: openssl rand -hex 16>
POSTGRES_DB=shareitup
INTERNAL_SECRET=<сгенерируйте: openssl rand -hex 32>
SESSION_COOKIE_SECURE=true
```

3. Привяжите порт только к `127.0.0.1` (опционально создайте `docker-compose.prod.yml`):

```yaml
services:
  gateway:
    container_name: shareitup-gateway
    ports: !override
      - "127.0.0.1:${APP_PORT:-8089}:8080"
```

4. Запустите стек:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

5. **Конфиг Nginx** (критично важно включить WebSocket для совместного редактора Yjs и отключить буферизацию для SSE-уведомлений `/api/v1/events`!):

```nginx
server {
    listen 443 ssl http2;
    server_name study.example.com;

    # ssl_certificate /etc/letsencrypt/live/study.example.com/fullchain.pem;
    # ssl_certificate_key /etc/letsencrypt/live/study.example.com/privkey.pem;

    client_max_body_size 10M;

    # Real-time SSE уведомления (<50ms) — буферизацию нужно выключить!
    location /api/v1/events {
        proxy_pass http://127.0.0.1:8089;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 3600s;
    }

    # Real-time совместное редактирование (Yjs Binary WebSocket)
    location ~ ^/api/v1/notes/[^/]+/ws$ {
        proxy_pass http://127.0.0.1:8089;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
    }

    # Основной трафик (SPA + REST API + Avatars)
    location / {
        proxy_pass http://127.0.0.1:8089;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Перезагрузите Nginx:

```bash
sudo nginx -t && sudo systemctl reload nginx
```

---

## Вариант 3 — Локальный запуск (разработка и тесты)

### Через Docker (проще всего)

```bash
cp .env.example .env
```

В `.env` обязательно укажите:

```env
SESSION_COOKIE_SECURE=false
APP_PORT=8080
```

Запуск:

```bash
docker compose up -d --build
```

Откройте **http://localhost:8080**.

> **Важно:** Если оставить `SESSION_COOKIE_SECURE=true` на `http://localhost:8080`, браузер не будет отправлять HttpOnly cookie авторизации по HTTP (без HTTPS).

### Режим разработки (Hot-Reload)

Поднимите только PostgreSQL:

```bash
docker compose up -d postgres
```

Запустите Go-сервисы и Vite dev-сервер:

```bash
# В отдельных терминалах (Go 1.24+):
DATABASE_URL="postgres://shareitup:shareitup_secret@localhost:5432/shareitup?sslmode=disable" SESSION_COOKIE_SECURE=false go run ./services/auth/cmd/server
DATABASE_URL="postgres://shareitup:shareitup_secret@localhost:5432/shareitup?sslmode=disable" go run ./services/track/cmd/server
DATABASE_URL="postgres://shareitup:shareitup_secret@localhost:5432/shareitup?sslmode=disable" go run ./services/aps/cmd/server
DATABASE_URL="postgres://shareitup:shareitup_secret@localhost:5432/shareitup?sslmode=disable" go run ./services/notes/cmd/server
go run ./services/gateway/cmd/server

# Фронтенд:
cd web && npm install && npm run dev
```

---

## Переменные окружения (`.env`)

| Переменная | По умолчанию | Описание |
|---|---|---|
| `DOMAIN` | `yourdomain.com` | Домен для Caddy TLS |
| `APP_URL` | `https://yourdomain.com` | Публичный URL приложения |
| `APP_PORT` | `8080` | Порт `gateway` на хосте |
| `POSTGRES_USER` | `shareitup` | Пользователь PostgreSQL |
| `POSTGRES_PASSWORD` | `shareitup_secret` | Пароль БД (обязательно смените в проде!) |
| `POSTGRES_DB` | `shareitup` | Имя базы данных |
| `INTERNAL_SECRET` | `dev_internal_secret` | Общий секрет между `gateway` и микросервисами (`openssl rand -hex 32`) |
| `SESSION_COOKIE_SECURE` | `true` | `true` для HTTPS в проде, `false` только для локального `http://localhost` |

---

## Обновление на сервере

```bash
cd shareitup
git pull origin main
docker compose up -d --build
# (или с prod override: docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build)
```

Все новые миграции БД применяются автоматически при старте сервисов без потери данных.

---

## Бэкап и восстановление PostgreSQL

### Создать бэкап

```bash
docker compose exec -T postgres pg_dump -U shareitup shareitup | gzip > shareitup_backup_$(date +%F).sql.gz
```

### Восстановить из бэкапа

```bash
gunzip -c shareitup_backup_2026-11-28.sql.gz | docker compose exec -T postgres psql -U shareitup -d shareitup
```

---

## Диагностика проблем

- **Логи сервисов:**
  ```bash
  docker compose logs -f --tail=50 gateway auth-service track-service notes-service aps-service
  ```
- **502 Bad Gateway после пересборки за внешним Nginx/Docker-прокси:**
  Перезагрузите конфиг прокси (`docker exec <proxy> nginx -s reload` или `sudo systemctl reload nginx`), чтобы обновился кэш IP контейнера `gateway`.
- **Не сохраняется сессия при входе локально:**
  Проверьте, что в `.env` стоит `SESSION_COOKIE_SECURE=false` для `http://` и `SESSION_COOKIE_SECURE=true` для `https://`.
- **Уведомления приходят с задержкой или не работает совместный редактор:**
  Убедитесь, что в вашем прокси прописаны `proxy_buffering off;` для `/api/v1/events` и `Upgrade / Connection "upgrade"` для `/api/v1/notes/*/ws`.
