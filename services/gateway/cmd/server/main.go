package main

import (
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/shareitup/pkg/config"
	"github.com/shareitup/pkg/httpx"
)

type verifiedUser struct {
	ID       string `json:"id"`
	Username string `json:"username"`
	Email    string `json:"email"`
	Name     string `json:"name"`
}

type cachedSession struct {
	user      verifiedUser
	expiresAt time.Time
}

type sessionCache struct {
	mu    sync.RWMutex
	items map[string]cachedSession
}

func newSessionCache() *sessionCache {
	sc := &sessionCache{items: make(map[string]cachedSession)}
	go func() {
		t := time.NewTicker(60 * time.Second)
		defer t.Stop()
		for range t.C {
			now := time.Now()
			sc.mu.Lock()
			for k, v := range sc.items {
				if now.After(v.expiresAt) {
					delete(sc.items, k)
				}
			}
			sc.mu.Unlock()
		}
	}()
	return sc
}

func (sc *sessionCache) key(cookie string) string {
	sum := sha256.Sum256([]byte(cookie))
	return hex.EncodeToString(sum[:])
}

func (sc *sessionCache) get(cookie string) (verifiedUser, bool) {
	k := sc.key(cookie)
	sc.mu.RLock()
	v, ok := sc.items[k]
	sc.mu.RUnlock()
	if !ok || time.Now().After(v.expiresAt) {
		return verifiedUser{}, false
	}
	return v.user, true
}

func (sc *sessionCache) set(cookie string, u verifiedUser, ttl time.Duration) {
	k := sc.key(cookie)
	sc.mu.Lock()
	sc.items[k] = cachedSession{user: u, expiresAt: time.Now().Add(ttl)}
	sc.mu.Unlock()
}

func (sc *sessionCache) invalidate(cookie string) {
	if cookie == "" {
		return
	}
	k := sc.key(cookie)
	sc.mu.Lock()
	delete(sc.items, k)
	sc.mu.Unlock()
}

func main() {
	port := config.Env("PORT", "8080")
	authURL := config.Env("AUTH_SERVICE_URL", "http://localhost:8081")
	trackURL := config.Env("TRACK_SERVICE_URL", "http://localhost:8082")
	apsURL := config.Env("APS_SERVICE_URL", "http://localhost:8083")
	notesURL := config.Env("NOTES_SERVICE_URL", "http://localhost:8084")
	secret := config.Env("INTERNAL_SECRET", "")
	staticDir := config.Env("STATIC_DIR", "/app/web/dist")

	// Shared high-throughput HTTP/2 + Keep-Alive transport pool across all upstream microservices
	sharedTransport := &http.Transport{
		MaxIdleConns:        256,
		MaxIdleConnsPerHost: 128,
		IdleConnTimeout:     90 * time.Second,
		ForceAttemptHTTP2:   true,
	}

	authProxy := mustProxy(authURL, sharedTransport)
	trackProxy := mustProxy(trackURL, sharedTransport)
	apsProxy := mustProxy(apsURL, sharedTransport)
	notesProxy := mustProxy(notesURL, sharedTransport)

	httpClient := &http.Client{Timeout: 5 * time.Second, Transport: sharedTransport}
	sessCache := newSessionCache()

	extractCredential := func(r *http.Request) string {
		if authz := strings.TrimSpace(r.Header.Get("Authorization")); authz != "" {
			return "auth:" + authz
		}
		if xtok := strings.TrimSpace(r.Header.Get("X-Session-Token")); xtok != "" {
			return "xtok:" + xtok
		}
		return r.Header.Get("Cookie")
	}

	// Evict gateway session cache immediately whenever auth state/profile/avatar mutates
	authWithCacheInvalidation := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			sessCache.invalidate(extractCredential(r))
		}
		authProxy.ServeHTTP(w, r)
	})

	verifyAndForward := func(target http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			cred := extractCredential(r)
			if cred == "" {
				httpx.Error(w, http.StatusUnauthorized, "authentication required")
				return
			}
			u, hit := sessCache.get(cred)
			if !hit {
				req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, authURL+"/internal/verify", nil)
				if err != nil {
					httpx.Error(w, http.StatusInternalServerError, "gateway error")
					return
				}
				if c := r.Header.Get("Cookie"); c != "" {
					req.Header.Set("Cookie", c)
				}
				if authz := r.Header.Get("Authorization"); authz != "" {
					req.Header.Set("Authorization", authz)
				}
				if xtok := r.Header.Get("X-Session-Token"); xtok != "" {
					req.Header.Set("X-Session-Token", xtok)
				}
				resp, err := httpClient.Do(req)
				if err != nil || resp.StatusCode != http.StatusOK {
					if resp != nil {
						_ = resp.Body.Close()
					}
					httpx.Error(w, http.StatusUnauthorized, "authentication required")
					return
				}
				err = json.NewDecoder(resp.Body).Decode(&u)
				_ = resp.Body.Close()
				if err != nil || u.ID == "" {
					httpx.Error(w, http.StatusUnauthorized, "invalid session")
					return
				}
				// Cache verified session for 20s -> cuts 95%+ of internal auth DB roundtrips
				sessCache.set(cred, u, 20*time.Second)
			}
			r.Header.Set("X-Internal-Secret", secret)
			r.Header.Set("X-User-ID", u.ID)
			r.Header.Set("X-User-Username", u.Username)
			r.Header.Set("X-User-Email", u.Email)
			r.Header.Set("X-User-Name", u.Name)
			target.ServeHTTP(w, r)
		})
	}

	r := chi.NewRouter()
	r.Use(httpx.Logger)
	r.Use(securityHeaders)
	r.Use(gzipMiddleware)

	r.Get("/api/v1/health", func(w http.ResponseWriter, r *http.Request) {
		httpx.JSON(w, http.StatusOK, map[string]string{"status": "ok", "service": "gateway"})
	})

	// Auth & Teams -> auth-service directly (with instant session-cache invalidation on writes)
	r.Handle("/api/v1/auth/*", authWithCacheInvalidation)
	r.Handle("/api/v1/teams", authProxy)
	r.Handle("/api/v1/teams/*", authProxy)

	// Tracks, Invites, Activity, Notifications, Live SSE Events -> track-service
	r.Handle("/api/v1/tracks", verifyAndForward(trackProxy))
	r.Handle("/api/v1/tracks/*", verifyAndForward(trackProxy))
	r.Handle("/api/v1/invites", verifyAndForward(trackProxy))
	r.Handle("/api/v1/invites/*", verifyAndForward(trackProxy))
	r.Handle("/api/v1/activity", verifyAndForward(trackProxy))
	r.Handle("/api/v1/notifications", verifyAndForward(trackProxy))
	r.Handle("/api/v1/notifications/*", verifyAndForward(trackProxy))
	r.Handle("/api/v1/events", verifyAndForward(trackProxy))

	// APS Planning -> aps-service
	r.Handle("/api/v1/aps/*", verifyAndForward(apsProxy))

	// Notes, Categories, Graph, Vault Export -> notes-service
	r.Handle("/api/v1/notes", verifyAndForward(notesProxy))
	r.Handle("/api/v1/notes/*", verifyAndForward(notesProxy))
	r.Handle("/api/v1/categories", verifyAndForward(notesProxy))
	r.Handle("/api/v1/categories/*", verifyAndForward(notesProxy))
	r.Handle("/api/v1/folders", verifyAndForward(notesProxy))
	r.Handle("/api/v1/folders/*", verifyAndForward(notesProxy))
	r.Handle("/api/v1/publications", verifyAndForward(notesProxy))
	r.Handle("/api/v1/publications/*", verifyAndForward(notesProxy))
	r.Handle("/api/v1/search", verifyAndForward(notesProxy))
	r.Handle("/api/v1/graph", verifyAndForward(notesProxy))
	r.Handle("/api/v1/vault/*", verifyAndForward(notesProxy))

	// Static SPA fallback
	r.Get("/*", func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			httpx.Error(w, http.StatusNotFound, "not found")
			return
		}
		clean := filepath.Clean(r.URL.Path)
		full := filepath.Join(staticDir, clean)
		if info, err := os.Stat(full); err == nil && !info.IsDir() {
			if strings.HasPrefix(r.URL.Path, "/assets/") {
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			} else {
				w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
			}
			http.ServeFile(w, r, full)
			return
		}
		w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
		http.ServeFile(w, r, filepath.Join(staticDir, "index.html"))
	})

	slog.Info("gateway listening", "port", port, "static", staticDir)
	if err := http.ListenAndServe(":"+port, r); err != nil {
		slog.Error("gateway error", "err", err)
		os.Exit(1)
	}
}

func mustProxy(raw string, tr *http.Transport) *httputil.ReverseProxy {
	u, err := url.Parse(raw)
	if err != nil {
		panic(err)
	}
	p := httputil.NewSingleHostReverseProxy(u)
	p.Transport = tr
	// Flush immediately for SSE and streaming responses; WebSockets upgrade natively in Go 1.24.
	p.FlushInterval = -1
	return p
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
		next.ServeHTTP(w, r)
	})
}

type gzipResponseWriter struct {
	io.Writer
	http.ResponseWriter
}

func (w gzipResponseWriter) WriteHeader(code int) {
	w.ResponseWriter.Header().Del("Content-Length")
	w.ResponseWriter.WriteHeader(code)
}

func (w gzipResponseWriter) Write(b []byte) (int, error) {
	w.ResponseWriter.Header().Del("Content-Length")
	return w.Writer.Write(b)
}

func (w gzipResponseWriter) Flush() {
	if gz, ok := w.Writer.(*gzip.Writer); ok {
		_ = gz.Flush()
	}
	if f, ok := w.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

func gzipMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Never wrap WebSocket upgrades, SSE streams, binary images, or zip downloads
		if !strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") ||
			strings.EqualFold(r.Header.Get("Upgrade"), "websocket") ||
			r.URL.Path == "/api/v1/events" ||
			strings.HasSuffix(r.URL.Path, "/ws") ||
			strings.HasPrefix(r.URL.Path, "/api/v1/auth/avatars/") ||
			strings.HasPrefix(r.URL.Path, "/api/v1/vault/") {
			next.ServeHTTP(w, r)
			return
		}
		w.Header().Add("Vary", "Accept-Encoding")
		w.Header().Set("Content-Encoding", "gzip")
		w.Header().Del("Content-Length")
		gz, err := gzip.NewWriterLevel(w, gzip.BestSpeed)
		if err != nil {
			next.ServeHTTP(w, r)
			return
		}
		defer gz.Close()
		next.ServeHTTP(gzipResponseWriter{Writer: gz, ResponseWriter: w}, r)
	})
}
