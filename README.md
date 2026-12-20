# ShareItUp

**Self-hosted team learning, task tracking, and collaborative knowledge base** built for focused 2–10 person study groups, engineering teams, and security/pentest labs.

No bloated enterprise SaaS, no third-party cloud lock-in, and no losing Bash commands in chat DMs — deploy on your own VPS in 1 minute with Docker Compose.

> **Live Demo:** https://progress.duda.uz  
> **Native Desktop & Mobile Apps (Android, iOS, macOS, Windows, Linux):** https://github.com/Ferchke7/ShareItUp-Native/releases  
> **UI Languages:** 한국어 (`ko`) · English (`en`) · Русский (`ru`) · Minimalist Obsidian Dark & Paper Light themes

---

## Key Features

- **Username-First Auth & Security**
  - Sign up and sign in with `@username` + password (Argon2id hashed, HttpOnly session cookies, legacy email login supported).
  - **Google Authenticator 2FA (RFC 6238 TOTP)** with QR setup, 8 one-time backup recovery codes, and active device session management.
  - **Photo Avatar Upload** (client-side 256×256 square crop & compression, cached HTTP image serving).
- **Three-Role RBAC (`Admin` / `Editor` / `Guest`)**
  - Strict multi-tenant isolation enforced on both backend SQL queries and UI.
  - **Admin** — manage team/track members, roles, invite links, deadlines, and full creator event logs.
  - **Editor** — create/edit subjects, tasks, progress, documents, categories, and personal schedules.
  - **Guest** — read-only viewer across tracks and the shared knowledge base (including 1-click copy for code/bash snippets; all writes blocked with `HTTP 403`).
- **Dual-Mode Tracks (`Study Together 0–100%` + `Jira-Style Assigned Tasks`)**
  - Mix shared learning items (everyone tracks honest `0–100%` with weighted checklist bundles) and assignable tasks (`Todo → In Progress → In Review → Done`) inside the same track.
  - **Full Creator Event History** (`track_events`) with category & participant filters covering every track, deadline, plan, item, progress, role, invite, and document event.
- **Human-Centric APS Scheduling, Book Blueprints & Concrete Daily Page Slices (ShareItUp 3.0)**
  - Pure Go **APS (Advanced Planning & Scheduling)** engine: DAG topological sort, CPM critical path, resource balance, RCPSP calendar packing, cumulative chapter page offsets (`p. 69–96 · ~1h 15m`), per-day concrete `day_slices`, and human-readable overload resolution.
  - **Unified Minimalist Workspace (`264px` Single Sidebar)**: calm **Today Cockpit** (`Сегодня` / `오늘 집중`) with 3-zone book progress bar (`Already read` · `Today's slice` · `Remaining`), **Plan & Time** with 7-day desktop slice matrix & mobile 7-day horizontal date strip, and **All Books, Goals & Weekly Rhythm** with interactive 7-day free-time bar editor.
  - **Two-Column Blueprint Studio & Live APS Forecast**: 1-click curated blueprints (*DDIA*, *OSTEP*, *Go Concurrency*, *Algorithms 75*, *TOPIK II*, *Ship MVP*), trilingual (`ko`/`ru`/`en`) Table-of-Contents parser (including page ranges like `p. 39–68` / `стр. 39–68`), and automatic page splitter paired with an instant **Live Schedule Forecast** before creating/importing.
- **Split Focus Mode & Real-Time Collaborative Knowledge Base (Obsidian + Yjs)**
  - **Split Focus Mode**: pair any collaborative Markdown note with a closable right-hand **Focus & Page Progress Companion Drawer** (`25:00` Pomodoro timer + tactile page tracker `p. 88 / 110` with `-5 / +5 / target` pills and sticky mobile reader bar).
  - Real-time multi-cursor editing via **Yjs CRDT** over persistent binary WebSockets + instant autosave + **Git-style revision history, LCS line-by-line diff (`+ / -`), and 1-click restore**.
  - **Custom Library Categories** (create, color-code, rename with atomic note migration, delete), full-text search across notes & commands, quick **Bash / Pentest templates**, Obsidian `[[wikilinks]]`, backlinks, interactive knowledge graph, and 1-click `.zip` Markdown vault export.
- **Native Desktop & Mobile Companion Apps (`ShareItUp-Native v2.0.1`)**
  - Kotlin Multiplatform + Compose Multiplatform client for **Android (`.apk`), iOS (`Arm64`), macOS (`.dmg`), Windows (`.msi`), and Linux (`.deb` / `.jar`)** with offline-first `~/.shareitup` workspace, live sync with `https://progress.duda.uz`, and a **Desktop System Tray + Always-on-Top Floating Focus Widget (`⌘⇧Space` / `Ctrl+Shift+Space`)**.
- **Fast Real-Time Architecture**
  - `<50ms` live notifications via PostgreSQL `LISTEN/NOTIFY` → Server-Sent Events (SSE) with toast popups and bell center.
  - Gateway in-memory TTL session cache, keep-alive HTTP/2 upstream pooling, Gzip response compression, and optimistic `0ms` UI updates.

---

## Architecture

```text
Browser (React 19 + Vite + Tailwind v4 + TipTap/Yjs)
   │  HTTPS / REST / SSE / Binary WebSocket
   ▼
services/gateway (:8080)  ── Session Cache + Gzip + Reverse Proxy + SPA
   ├── services/auth  (:8081)  ── Users (@username), Argon2id, 2FA TOTP, Avatars, Teams & RBAC
   ├── services/track (:8082)  ── Tracks, Items, Progress, Invites, Track Events, SSE Broker
   ├── services/aps   (:8083)  ── Deterministic CPM / RCPSP Scheduler, Pace Board, Calendars
   └── services/notes (:8084)  ── Yjs WS Hub, Markdown Notes, Git Diffs, Custom Categories, Vault
            │
            ▼
      PostgreSQL 16  (Auto-migrations on startup + LISTEN/NOTIFY event bus)
```

---

## Quick Start (Self-Hosting)

Full production, Nginx, Caddy, backup, and local dev instructions are in **[DEPLOY.md](DEPLOY.md)**.

### 1. Local / Behind Existing Reverse Proxy

```bash
git clone https://github.com/Ferchke7/shareitup.git
cd shareitup
cp .env.example .env
# For plain http://localhost:8080, set SESSION_COOKIE_SECURE=false in .env
docker compose up -d --build
```

Open **http://localhost:8080**.

### 2. Production VPS with Automatic HTTPS (Caddy)

Point your domain's DNS `A` record to your VPS IP, then run:

```bash
git clone https://github.com/Ferchke7/shareitup.git
cd shareitup
bash deploy/install.sh yourdomain.com
```

Caddy automatically obtains and renews Let's Encrypt TLS certificates, and PostgreSQL migrations run automatically on first boot.

---

## License

MIT
