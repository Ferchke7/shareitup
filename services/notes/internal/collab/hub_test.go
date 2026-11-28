package collab

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func TestHubTwoUsersSeedAndSync(t *testing.T) {
	hub := NewHub()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		uid := r.URL.Query().Get("u")
		hub.ServeWS(w, r, "note-1", "Doc Title", "track", uid, "User "+uid)
	}))
	defer srv.Close()

	wsURL := "ws" + strings.TrimPrefix(srv.URL, "http")

	c1, _, err := websocket.DefaultDialer.Dial(wsURL+"?u=alice", nil)
	if err != nil {
		t.Fatalf("dial alice: %v", err)
	}
	defer c1.Close()

	// Alice should be designated seeder
	_, init1Raw, err := c1.ReadMessage()
	if err != nil {
		t.Fatalf("read alice init: %v", err)
	}
	var init1 map[string]any
	_ = json.Unmarshal(init1Raw, &init1)
	if init1["role"] != "seeder" {
		t.Fatalf("expected alice role=seeder, got %v", init1["role"])
	}
	// consume peers broadcast
	_, _, _ = c1.ReadMessage()

	// Alice seeds initial Yjs bytes
	seed := []byte{MsgSeedState, 10, 20, 30}
	if err := c1.WriteMessage(websocket.BinaryMessage, seed); err != nil {
		t.Fatalf("alice seed: %v", err)
	}
	time.Sleep(30 * time.Millisecond)

	// Bob joins and must receive the stored Yjs update BEFORE init(role=sync)
	c2, _, err := websocket.DefaultDialer.Dial(wsURL+"?u=bob", nil)
	if err != nil {
		t.Fatalf("dial bob: %v", err)
	}
	defer c2.Close()

	mt, bin, err := c2.ReadMessage()
	if err != nil || mt != websocket.BinaryMessage || len(bin) != 4 || bin[0] != MsgYjsUpdate || bin[1] != 10 {
		t.Fatalf("expected binary Yjs seed replay for bob, got mt=%d data=%v err=%v", mt, bin, err)
	}
	_, init2Raw, err := c2.ReadMessage()
	if err != nil {
		t.Fatalf("read bob init: %v", err)
	}
	var init2 map[string]any
	_ = json.Unmarshal(init2Raw, &init2)
	if init2["role"] != "sync" {
		t.Fatalf("expected bob role=sync, got %v", init2["role"])
	}
	// consume peers message on both
	_, _, _ = c2.ReadMessage()
	_, _, _ = c1.ReadMessage()

	// Bob sends a live Yjs edit -> Alice must receive it immediately
	edit := []byte{MsgYjsUpdate, 99, 88}
	if err := c2.WriteMessage(websocket.BinaryMessage, edit); err != nil {
		t.Fatalf("bob edit: %v", err)
	}
	_ = c1.SetReadDeadline(time.Now().Add(2 * time.Second))
	mt, got, err := c1.ReadMessage()
	if err != nil || mt != websocket.BinaryMessage || len(got) != 3 || got[1] != 99 {
		t.Fatalf("alice did not receive bob's live edit: mt=%d got=%v err=%v", mt, got, err)
	}
}
