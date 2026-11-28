package realtime

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type subscriber struct {
	userID string
	email  string
	ch     chan string
}

// Broker fans out real-time Postgres LISTEN/NOTIFY events over SSE to connected users in <10ms.
type Broker struct {
	mu   sync.RWMutex
	subs map[*subscriber]bool
}

func NewBroker() *Broker {
	return &Broker{subs: make(map[*subscriber]bool)}
}

func (b *Broker) subscribe(userID, email string) *subscriber {
	s := &subscriber{
		userID: userID,
		email:  strings.ToLower(strings.TrimSpace(email)),
		ch:     make(chan string, 64),
	}
	b.mu.Lock()
	b.subs[s] = true
	b.mu.Unlock()
	return s
}

func (b *Broker) unsubscribe(s *subscriber) {
	b.mu.Lock()
	delete(b.subs, s)
	b.mu.Unlock()
	close(s.ch)
}

func (b *Broker) dispatch(rawPayload string) {
	var env struct {
		TargetUserID string `json:"target_user_id"`
		TargetEmail  string `json:"target_email"`
		BroadcastAll bool   `json:"broadcast_all"`
	}
	if err := json.Unmarshal([]byte(rawPayload), &env); err != nil {
		return
	}
	targetEmail := strings.ToLower(strings.TrimSpace(env.TargetEmail))

	b.mu.RLock()
	defer b.mu.RUnlock()
	for s := range b.subs {
		match := env.BroadcastAll ||
			(env.TargetUserID != "" && s.userID == env.TargetUserID) ||
			(targetEmail != "" && s.email == targetEmail)
		if !match {
			continue
		}
		select {
		case s.ch <- rawPayload:
		default:
		}
	}
}

// StartPGListener listens on Postgres channel "shareitup_events" and reconnects automatically on failure.
func (b *Broker) StartPGListener(ctx context.Context, pool *pgxpool.Pool) {
	go func() {
		for {
			if ctx.Err() != nil {
				return
			}
			conn, err := pool.Acquire(ctx)
			if err != nil {
				slog.Warn("sse pg listen acquire failed", "err", err)
				time.Sleep(2 * time.Second)
				continue
			}
			_, err = conn.Exec(ctx, "LISTEN shareitup_events")
			if err != nil {
				slog.Warn("sse LISTEN failed", "err", err)
				conn.Release()
				time.Sleep(2 * time.Second)
				continue
			}
			slog.Info("sse broker listening on shareitup_events")
			for {
				notif, err := conn.Conn().WaitForNotification(ctx)
				if err != nil {
					if ctx.Err() == nil {
						slog.Warn("sse pg notification wait error, reconnecting", "err", err)
					}
					break
				}
				b.dispatch(notif.Payload)
			}
			conn.Release()
			time.Sleep(1 * time.Second)
		}
	}()
}

// ServeSSE streams real-time JSON events to an authenticated client via Server-Sent Events.
func (b *Broker) ServeSSE(w http.ResponseWriter, r *http.Request, userID, email string) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache, no-transform")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")

	sub := b.subscribe(userID, email)
	defer b.unsubscribe(sub)

	// Send immediate ready event so EventSource transitions to OPEN right away
	_, _ = fmt.Fprintf(w, "event: connected\ndata: {\"ok\":true}\n\n")
	flusher.Flush()

	heartbeat := time.NewTicker(20 * time.Second)
	defer heartbeat.Stop()

	for {
		select {
		case <-r.Context().Done():
			return
		case payload, ok := <-sub.ch:
			if !ok {
				return
			}
			_, _ = fmt.Fprintf(w, "data: %s\n\n", payload)
			flusher.Flush()
		case <-heartbeat.C:
			_, _ = fmt.Fprintf(w, ": ping\n\n")
			flusher.Flush()
		}
	}
}
