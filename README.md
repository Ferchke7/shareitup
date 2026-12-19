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
- **Deterministic APS Scheduling, Book Blueprints & Concrete Daily Targets**
  - Pure Go **APS (Advanced Planning & Scheduling)** engine: DAG topological sort, CPM critical path, resource balance, RCPSP calendar packing, concrete daily unit slicing (`0 → 28 / 42 pages · ~2.0h`), and team bottleneck detection.
  - **3-Way Book & Syllabus Blueprint Importer**: 1-click curated blueprints (*DDIA*, *OSTEP*, *Go Concurrency*, *Algorithms 75*, *TOPIK II*, *Ship MVP*), raw Table-of-Contents / syllabus line parser, and automatic page/chapter splitter.
  - Flexibly edit track deadlines, per-item hours / priority / pinned start dates / custom due dates, weekly study hours (`Mon–Sun`), WIP limits, safety buffer, and days off right from **Schedule** and **Pace Board**.
- **Real-Time Collaborative Knowledge Base (Outline-Style + Obsidian Export)**
  - Real-time multi-cursor editing via **Yjs CRDT** over persistent binary WebSockets + instant autosave + **Git-style revision history, LCS line-by-line diff (`+ / -`), and 1-click restore**.
  - **Custom Library Categories** (create, color-code, rename with atomic note migration, delete), full-text search across notes & commands, quick **Bash / Pentest templates**, and a **1-click Copy Commands** inspector sidebar.
  - Obsidian-compatible `[[wikilinks]]`, backlinks, interactive knowledge graph, and 1-click `.zip` Markdown vault export.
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
