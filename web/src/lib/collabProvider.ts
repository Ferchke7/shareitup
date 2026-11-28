import * as Y from 'yjs'
import * as awarenessProtocol from 'y-protocols/awareness'

const MSG_YJS_UPDATE = 0x01
const MSG_AWARENESS = 0x02
const MSG_SEED_STATE = 0x03

export interface CollabPeer {
  clientId: string
  userId: string
  name: string
  color: string
}

export interface CollabSavedEvent {
  revNum: number
  added: number
  removed: number
  commitMsg: string
  by: string
}

export type CollabStatus = 'connecting' | 'connected' | 'offline'

export interface CollabCallbacks {
  onStatus?: (status: CollabStatus) => void
  onPeers?: (peers: CollabPeer[]) => void
  onSeedNeeded?: () => void
  onSynced?: () => void
  onMeta?: (meta: { title?: string; visibility?: string; userId?: string; userName?: string }) => void
  onSaved?: (ev: CollabSavedEvent) => void
  onMyColor?: (color: string) => void
}

/**
 * Lightweight, React-19-safe Yjs WebSocket + Awareness provider compatible with
 * @tiptap/extension-collaboration-cursor and our Go notes-service collab hub.
 */
export class CollabProvider {
  public readonly doc: Y.Doc
  public readonly awareness: awarenessProtocol.Awareness
  private readonly noteId: string
  private cbs: CollabCallbacks
  private ws: WebSocket | null = null
  private active = false
  private reconnectDelay = 900
  private reconnectTimer: number | null = null
  public seededOrSynced = false

  constructor(noteId: string, doc: Y.Doc, cbs: CollabCallbacks = {}) {
    this.noteId = noteId
    this.doc = doc
    this.awareness = new awarenessProtocol.Awareness(doc)
    this.cbs = cbs
  }

  public setCallbacks(cbs: CollabCallbacks) {
    this.cbs = cbs
  }

  private wsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    return `${proto}//${window.location.host}/api/v1/notes/${encodeURIComponent(this.noteId)}/ws`
  }

  public connect() {
    if (this.active) return
    this.active = true
    this.doc.on('update', this.handleDocUpdate)
    this.awareness.on('update', this.handleAwarenessUpdate)
    this.openSocket()
  }

  private openSocket() {
    if (!this.active) return
    this.cbs.onStatus?.('connecting')
    try {
      const ws = new WebSocket(this.wsUrl())
      ws.binaryType = 'arraybuffer'
      this.ws = ws

      ws.onopen = () => {
        if (!this.active) {
          ws.close()
          return
        }
        this.reconnectDelay = 900
        this.cbs.onStatus?.('connected')
        const aw = awarenessProtocol.encodeAwarenessUpdate(this.awareness, [this.doc.clientID])
        this.sendBinary(MSG_AWARENESS, aw)
      }

      ws.onmessage = (ev) => {
        if (!this.active) return
        if (ev.data instanceof ArrayBuffer) {
          const bytes = new Uint8Array(ev.data)
          if (bytes.length < 2) return
          const kind = bytes[0]
          const payload = bytes.subarray(1)
          if (kind === MSG_YJS_UPDATE) {
            Y.applyUpdate(this.doc, payload, 'remote')
          } else if (kind === MSG_AWARENESS) {
            awarenessProtocol.applyAwarenessUpdate(this.awareness, payload, 'remote')
          }
        } else if (typeof ev.data === 'string') {
          try {
            const msg = JSON.parse(ev.data)
            if (msg.type === 'init') {
              if (msg.color) this.cbs.onMyColor?.(msg.color)
              if (Array.isArray(msg.peers)) this.cbs.onPeers?.(msg.peers)
              if (msg.title || msg.visibility) {
                this.cbs.onMeta?.({ title: msg.title, visibility: msg.visibility })
              }
              if (msg.role === 'seeder' && !this.seededOrSynced) {
                this.seededOrSynced = true
                this.cbs.onSeedNeeded?.()
              } else {
                this.seededOrSynced = true
                this.cbs.onSynced?.()
              }
            } else if (msg.type === 'peers' && Array.isArray(msg.peers)) {
              this.cbs.onPeers?.(msg.peers)
              // Re-broadcast our cursor/awareness so newly joined peers see our live cursor immediately
              const aw = awarenessProtocol.encodeAwarenessUpdate(this.awareness, [this.doc.clientID])
              this.sendBinary(MSG_AWARENESS, aw)
            } else if (msg.type === 'meta') {
              this.cbs.onMeta?.(msg)
            } else if (msg.type === 'saved') {
              this.cbs.onSaved?.({
                revNum: msg.revNum,
                added: msg.added,
                removed: msg.removed,
                commitMsg: msg.commitMsg,
                by: msg.by,
              })
            }
          } catch {
            // ignore malformed frames
          }
        }
      }

      ws.onclose = () => {
        if (this.ws === ws) this.ws = null
        if (!this.active) return
        this.cbs.onStatus?.('offline')
        this.reconnectTimer = window.setTimeout(() => {
          this.reconnectDelay = Math.min(5000, Math.round(this.reconnectDelay * 1.5))
          this.openSocket()
        }, this.reconnectDelay)
      }

      ws.onerror = () => {
        ws.close()
      }
    } catch {
      this.cbs.onStatus?.('offline')
    }
  }

  private sendBinary(kind: number, payload: Uint8Array) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return
    const frame = new Uint8Array(payload.length + 1)
    frame[0] = kind
    frame.set(payload, 1)
    this.ws.send(frame)
  }

  public sendInitialSeed() {
    const state = Y.encodeStateAsUpdate(this.doc)
    this.sendBinary(MSG_SEED_STATE, state)
  }

  public sendMeta(meta: { title?: string; visibility?: string }) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return
    this.ws.send(JSON.stringify({ type: 'meta', ...meta }))
  }

  private handleDocUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === 'remote' || origin === 'seed') return
    this.sendBinary(MSG_YJS_UPDATE, update)
  }

  private handleAwarenessUpdate = (
    { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown
  ) => {
    if (origin === 'remote') return
    const changed = added.concat(updated).concat(removed)
    const encoded = awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed)
    this.sendBinary(MSG_AWARENESS, encoded)
  }

  public disconnect() {
    this.active = false
    if (this.reconnectTimer) {
      window.clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    this.doc.off('update', this.handleDocUpdate)
    this.awareness.off('update', this.handleAwarenessUpdate)
    try {
      awarenessProtocol.removeAwarenessStates(this.awareness, [this.doc.clientID], 'local')
    } catch {
      // ignore
    }
    if (this.ws) {
      this.ws.close()
      this.ws = null
    }
  }
}
