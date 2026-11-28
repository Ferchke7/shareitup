package collab

import (
	"encoding/json"
	"hash/fnv"
	"net/http"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/gorilla/websocket"
)

const (
	MsgYjsUpdate byte = 0x01
	MsgAwareness byte = 0x02
	MsgSeedState byte = 0x03
)

var peerPalette = []string{
	"#0b6bde",
	"#14a44d",
	"#7c4ddb",
	"#d97706",
	"#db2777",
	"#0891b2",
	"#dc2626",
	"#4f46e5",
}

func ColorForUser(userID string) string {
	h := fnv.New32a()
	_, _ = h.Write([]byte(userID))
	return peerPalette[int(h.Sum32())%len(peerPalette)]
}

type PeerInfo struct {
	ClientID string `json:"clientId"`
	UserID   string `json:"userId"`
	Name     string `json:"name"`
	Color    string `json:"color"`
}

type wsFrame struct {
	msgType int
	data    []byte
}

type Client struct {
	id     string
	userID string
	name   string
	color  string
	room   *Room
	conn   *websocket.Conn
	send   chan wsFrame
}

type Room struct {
	noteID      string
	mu          sync.Mutex
	clients     map[*Client]bool
	updates     [][]byte
	hasState    bool
	seederID    string
	title       string
	visibility  string
	cleanupStop chan struct{}
}

type Hub struct {
	mu       sync.Mutex
	rooms    map[string]*Room
	upgrader websocket.Upgrader
}

func NewHub() *Hub {
	return &Hub{
		rooms: make(map[string]*Room),
		upgrader: websocket.Upgrader{
			ReadBufferSize:  8192,
			WriteBufferSize: 8192,
			CheckOrigin:     func(r *http.Request) bool { return true },
		},
	}
}

func (h *Hub) getOrCreateRoom(noteID, title, visibility string) *Room {
	h.mu.Lock()
	defer h.mu.Unlock()
	if rm, ok := h.rooms[noteID]; ok {
		rm.mu.Lock()
		if rm.cleanupStop != nil {
			close(rm.cleanupStop)
			rm.cleanupStop = nil
		}
		if rm.title == "" {
			rm.title = title
		}
		if rm.visibility == "" {
			rm.visibility = visibility
		}
		rm.mu.Unlock()
		return rm
	}
	rm := &Room{
		noteID:     noteID,
		clients:    make(map[*Client]bool),
		title:      title,
		visibility: visibility,
	}
	h.rooms[noteID] = rm
	return rm
}

func (h *Hub) scheduleCleanup(rm *Room) {
	rm.mu.Lock()
	if len(rm.clients) > 0 {
		rm.mu.Unlock()
		return
	}
	stop := make(chan struct{})
	rm.cleanupStop = stop
	rm.mu.Unlock()

	go func() {
		select {
		case <-stop:
			return
		case <-time.After(10 * time.Second):
			h.mu.Lock()
			rm.mu.Lock()
			if len(rm.clients) == 0 && rm.cleanupStop == stop {
				delete(h.rooms, rm.noteID)
			}
			rm.mu.Unlock()
			h.mu.Unlock()
		}
	}()
}

// BroadcastSaved notifies all active editors in a note room that a revision was persisted.
func (h *Hub) BroadcastSaved(noteID string, revNum, added, removed int, commitMsg, by string) {
	h.mu.Lock()
	rm, ok := h.rooms[noteID]
	h.mu.Unlock()
	if !ok {
		return
	}
	payload, _ := json.Marshal(map[string]any{
		"type":      "saved",
		"revNum":    revNum,
		"added":     added,
		"removed":   removed,
		"commitMsg": commitMsg,
		"by":        by,
	})
	rm.mu.Lock()
	defer rm.mu.Unlock()
	for cl := range rm.clients {
		select {
		case cl.send <- wsFrame{msgType: websocket.TextMessage, data: payload}:
		default:
		}
	}
}

func (h *Hub) ServeWS(w http.ResponseWriter, r *http.Request, noteID, title, visibility, userID, userName string) {
	conn, err := h.upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	rm := h.getOrCreateRoom(noteID, title, visibility)
	cl := &Client{
		id:     uuid.NewString(),
		userID: userID,
		name:   userName,
		color:  ColorForUser(userID),
		room:   rm,
		conn:   conn,
		send:   make(chan wsFrame, 256),
	}

	rm.mu.Lock()
	rm.clients[cl] = true

	// Send existing Yjs state updates BEFORE init control message
	var role string
	if rm.hasState {
		role = "sync"
		for _, upd := range rm.updates {
			frame := make([]byte, len(upd)+1)
			frame[0] = MsgYjsUpdate
			copy(frame[1:], upd)
			cl.send <- wsFrame{msgType: websocket.BinaryMessage, data: frame}
		}
	} else if rm.seederID == "" {
		rm.seederID = cl.id
		role = "seeder"
	} else {
		role = "sync"
	}

	peers := rm.peersLocked()
	initMsg, _ := json.Marshal(map[string]any{
		"type":       "init",
		"role":       role,
		"clientId":   cl.id,
		"color":      cl.color,
		"peers":      peers,
		"title":      rm.title,
		"visibility": rm.visibility,
	})
	cl.send <- wsFrame{msgType: websocket.TextMessage, data: initMsg}

	rm.broadcastPeersLocked()
	rm.mu.Unlock()

	go cl.writePump()
	cl.readPump(h)
}

func (rm *Room) peersLocked() []PeerInfo {
	out := make([]PeerInfo, 0, len(rm.clients))
	for c := range rm.clients {
		out = append(out, PeerInfo{
			ClientID: c.id,
			UserID:   c.userID,
			Name:     c.name,
			Color:    c.color,
		})
	}
	return out
}

func (rm *Room) broadcastPeersLocked() {
	msg, _ := json.Marshal(map[string]any{
		"type":  "peers",
		"peers": rm.peersLocked(),
	})
	for c := range rm.clients {
		select {
		case c.send <- wsFrame{msgType: websocket.TextMessage, data: msg}:
		default:
		}
	}
}

func (c *Client) readPump(h *Hub) {
	defer func() {
		rm := c.room
		rm.mu.Lock()
		delete(rm.clients, c)
		// If the seeder left before seeding, promote another connected client
		if rm.seederID == c.id && !rm.hasState {
			rm.seederID = ""
			for other := range rm.clients {
				rm.seederID = other.id
				promote, _ := json.Marshal(map[string]any{
					"type":       "init",
					"role":       "seeder",
					"clientId":   other.id,
					"color":      other.color,
					"peers":      rm.peersLocked(),
					"title":      rm.title,
					"visibility": rm.visibility,
				})
				select {
				case other.send <- wsFrame{msgType: websocket.TextMessage, data: promote}:
				default:
				}
				break
			}
		}
		rm.broadcastPeersLocked()
		empty := len(rm.clients) == 0
		rm.mu.Unlock()

		close(c.send)
		_ = c.conn.Close()
		if empty {
			h.scheduleCleanup(rm)
		}
	}()

	c.conn.SetReadLimit(4 * 1024 * 1024)
	_ = c.conn.SetReadDeadline(time.Now().Add(70 * time.Second))
	c.conn.SetPongHandler(func(string) error {
		_ = c.conn.SetReadDeadline(time.Now().Add(70 * time.Second))
		return nil
	})

	for {
		mt, msg, err := c.conn.ReadMessage()
		if err != nil {
			return
		}
		_ = c.conn.SetReadDeadline(time.Now().Add(70 * time.Second))

		if mt == websocket.BinaryMessage && len(msg) > 1 {
			kind := msg[0]
			body := msg[1:]
			rm := c.room
			rm.mu.Lock()
			switch kind {
			case MsgSeedState:
				if !rm.hasState {
					cp := make([]byte, len(body))
					copy(cp, body)
					rm.updates = append(rm.updates, cp)
					rm.hasState = true
					rm.seederID = ""
					out := make([]byte, len(body)+1)
					out[0] = MsgYjsUpdate
					copy(out[1:], body)
					for other := range rm.clients {
						if other == c {
							continue
						}
						select {
						case other.send <- wsFrame{msgType: websocket.BinaryMessage, data: out}:
						default:
						}
					}
				}
			case MsgYjsUpdate:
				cp := make([]byte, len(body))
				copy(cp, body)
				rm.updates = append(rm.updates, cp)
				rm.hasState = true
				// Cap stored incremental updates to avoid unbounded growth in ultra-long sessions
				if len(rm.updates) > 4000 {
					rm.updates = rm.updates[len(rm.updates)-4000:]
				}
				for other := range rm.clients {
					if other == c {
						continue
					}
					select {
					case other.send <- wsFrame{msgType: websocket.BinaryMessage, data: msg}:
					default:
					}
				}
			case MsgAwareness:
				for other := range rm.clients {
					if other == c {
						continue
					}
					select {
					case other.send <- wsFrame{msgType: websocket.BinaryMessage, data: msg}:
					default:
					}
				}
			}
			rm.mu.Unlock()
		} else if mt == websocket.TextMessage {
			var ctrl map[string]any
			if json.Unmarshal(msg, &ctrl) != nil {
				continue
			}
			if ctrl["type"] == "meta" {
				rm := c.room
				rm.mu.Lock()
				if t, ok := ctrl["title"].(string); ok {
					rm.title = t
				}
				if v, ok := ctrl["visibility"].(string); ok && v != "" {
					rm.visibility = v
				}
				ctrl["userId"] = c.userID
				ctrl["userName"] = c.name
				out, _ := json.Marshal(ctrl)
				for other := range rm.clients {
					if other == c {
						continue
					}
					select {
					case other.send <- wsFrame{msgType: websocket.TextMessage, data: out}:
					default:
					}
				}
				rm.mu.Unlock()
			}
		}
	}
}

func (c *Client) writePump() {
	ticker := time.NewTicker(25 * time.Second)
	defer func() {
		ticker.Stop()
		_ = c.conn.Close()
	}()
	for {
		select {
		case frame, ok := <-c.send:
			_ = c.conn.SetWriteDeadline(time.Now().Add(15 * time.Second))
			if !ok {
				_ = c.conn.WriteMessage(websocket.CloseMessage, []byte{})
				return
			}
			if err := c.conn.WriteMessage(frame.msgType, frame.data); err != nil {
				return
			}
		case <-ticker.C:
			_ = c.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
			if err := c.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}
