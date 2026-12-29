import { MAX_PLAYERS, sanitizeSnapshot } from './protocol'
import type { Snapshot } from './protocol'
import { PUBLIC_CODE, cleanChat, cleanName, defaultName, randomRoomCode, roomCodeOf } from './session'
import type { NetStatus, PublicRoom, RosterEntry, SessionTransport } from './session'

/**
 * Persistent public-server transport: one WebSocket to a relay server
 * (see server/server.mjs) that holds rooms open 24/7 and lists them for
 * browsing. Same client-authoritative model as the peer-to-peer
 * transport — the server just replaces the friend-as-host relay, so
 * rooms survive their creator and Quick Play always has somewhere to go.
 */

type ServerMsg =
  | { type: 'hello-ok'; id: string }
  | { type: 'rooms'; rooms: PublicRoom[] }
  | { type: 'joined'; roomId: string; roomName: string; listed: boolean; you: { id: string; name: string; color: number }; roster: RosterEntry[] }
  | { type: 'roster'; roster: RosterEntry[] }
  | { type: 'state'; id: string; name: string; color: number; snap: Snapshot }
  | { type: 'chat'; id: string; name: string; text: string }
  | { type: 'left' }
  | { type: 'error'; message: string }
  | { type: 'pong' }

export function normalizeServerUrl(raw: string): string {
  let url = raw.trim()
  if (!url) return ''
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + url
  try {
    const u = new URL(url)
    if (u.protocol === 'http:') u.protocol = 'ws:'
    if (u.protocol === 'https:') u.protocol = 'wss:'
    if (u.pathname === '' || u.pathname === '/') u.pathname = '/ws'
    return u.toString()
  } catch {
    return url
  }
}

export class ServerSession implements SessionTransport {
  status: NetStatus = 'offline'
  roomCode = ''
  selfId = ''
  selfName = ''
  selfColor = 0xff5e7a
  roster: RosterEntry[] = []
  isHost = false
  rooms: PublicRoom[] = []
  serverConnected = false
  serverUrl = ''

  onStatus: (status: NetStatus, message: string) => void = () => {}
  onRoster: () => void = () => {}
  onRooms: () => void = () => {}
  onChat: (id: string, name: string, text: string) => void = () => {}
  onJoin: (entry: RosterEntry) => void = () => {}
  onLeave: (id: string, name: string) => void = () => {}
  onRemoteState: (id: string, name: string, color: number, snap: Snapshot) => void = () => {}
  onRemoteGone: (id: string) => void = () => {}

  private ws: WebSocket | null = null
  private intentionalClose = false
  private reconnectTimer = 0
  private pingTimer = 0
  private reconnects = 0
  private settleConnect: (() => void) | null = null
  private failConnect: ((message: string) => void) | null = null
  private settleJoin: (() => void) | null = null
  private failJoin: ((message: string) => void) | null = null
  private listedRoom = false

  private setStatus(status: NetStatus, message = '') {
    this.status = status
    this.onStatus(status, message)
  }

  /** Connect (or reconnect) to the public server. Resolves in the lobby. */
  async connect(url: string, name = ''): Promise<void> {
    this.disconnectSocket()
    this.serverUrl = normalizeServerUrl(url)
    if (!this.serverUrl) throw new Error('Type a server address first — e.g. wss://your-server.example.com')
    this.selfName = cleanName(name, this.selfName || defaultName())
    this.intentionalClose = false
    this.setStatus('connecting', `Connecting to ${this.serverUrl}…`)
    await new Promise<void>((resolve, reject) => {
      this.settleConnect = resolve
      this.failConnect = message => reject(new Error(message))
      this.openSocket()
      window.setTimeout(() => {
        if (this.failConnect) { const fail = this.failConnect; this.settleConnect = null; this.failConnect = null; fail('Server did not answer. Check the address and that the server is awake.') }
      }, 15000)
    })
  }

  private openSocket() {
    let ws: WebSocket
    try {
      ws = new WebSocket(this.serverUrl)
    } catch {
      this.onSocketDead('That server address does not look right.')
      return
    }
    this.ws = ws
    ws.onopen = () => {
      this.reconnects = 0
      this.serverConnected = true
      this.send({ type: 'hello', name: this.selfName })
      this.startPing()
    }
    ws.onmessage = event => {
      let msg: ServerMsg
      try { msg = JSON.parse(String(event.data)) as ServerMsg } catch { return }
      this.onWire(msg)
    }
    ws.onclose = () => this.onSocketDead('Lost the connection to the public server.')
    ws.onerror = () => this.onSocketDead('Could not reach that server.')
  }

  private onSocketDead(message: string) {
    this.serverConnected = false
    window.clearInterval(this.pingTimer)
    if (this.ws) { try { this.ws.onclose = null; this.ws.close() } catch { /* down */ } this.ws = null }
    if (this.intentionalClose) return
    const failC = this.failConnect
    const failJ = this.failJoin
    this.settleConnect = null; this.failConnect = null; this.settleJoin = null; this.failJoin = null
    if (failC) failC(message)
    if (failJ) failJ(message)
    if (this.reconnects >= 6) {
      this.clearRemotes()
      this.setStatus('error', message + ' Reconnecting gave up — press Connect to try again.')
      return
    }
    this.reconnects++
    this.setStatus('connecting', `${message} Reconnecting…`)
    window.clearTimeout(this.reconnectTimer)
    this.reconnectTimer = window.setTimeout(() => {
      if (!this.intentionalClose) this.openSocket()
    }, Math.min(1000 * 2 ** this.reconnects, 8000))
  }

  private startPing() {
    window.clearInterval(this.pingTimer)
    this.pingTimer = window.setInterval(() => this.send({ type: 'ping' }), 25000)
  }

  private send(msg: unknown) {
    try { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg)) } catch { /* down */ }
  }

  private clearRemotes() {
    for (const entry of this.roster) if (entry.id !== this.selfId) this.onRemoteGone(entry.id)
    this.roster = []
    this.roomCode = ''
    this.isHost = false
  }

  private onWire(msg: ServerMsg) {
    switch (msg.type) {
      case 'hello-ok': {
        this.selfId = msg.id
        this.serverConnected = true
        this.setStatus('server', 'Connected to the public server — pick a room below or host your own.')
        this.send({ type: 'rooms' })
        const settle = this.settleConnect
        this.settleConnect = null; this.failConnect = null
        settle?.()
        // Back from a dropped socket mid-session: the server saw the old
        // socket leave, so rejoin the same room (it replays positions).
        if (this.roomCode && this.status !== 'connected' && this.status !== 'hosting') {
          this.send({ type: 'join', roomId: this.roomCode })
        }
        break
      }
      case 'rooms':
        this.rooms = Array.isArray(msg.rooms) ? msg.rooms : []
        this.onRooms()
        break
      case 'joined': {
        this.roomCode = msg.roomId
        this.listedRoom = msg.listed
        this.selfId = msg.you.id
        this.selfColor = msg.you.color
        this.isHost = msg.roster.some(r => r.id === this.selfId && r.host)
        this.applyRoster(msg.roster)
        this.setStatus(this.isHost ? 'hosting' : 'connected',
          this.listedRoom ? `Hosting “${msg.roomName}” — anyone can join from the list.` : `In room ${msg.roomId}.`)
        const settle = this.settleJoin
        this.settleJoin = null; this.failJoin = null
        settle?.()
        break
      }
      case 'roster':
        this.applyRoster(msg.roster)
        break
      case 'state': {
        const snap = sanitizeSnapshot(msg.snap)
        if (!snap || msg.id === this.selfId) break
        this.onRemoteState(msg.id, cleanName(msg.name, 'Guest'), msg.color, snap)
        break
      }
      case 'chat':
        this.onChat(msg.id, cleanName(msg.name, 'Guest'), cleanChat(String(msg.text ?? '')))
        break
      case 'left':
        this.clearRemotes()
        this.setStatus('server', 'Back in the server lobby.')
        this.send({ type: 'rooms' })
        this.onRoster()
        break
      case 'error': {
        const fail = this.failJoin
        this.settleJoin = null; this.failJoin = null
        if (fail) fail(msg.message)
        else this.setStatus('error', msg.message)
        break
      }
      default:
        break
    }
  }

  private applyRoster(next: RosterEntry[]) {
    const before = new Map(this.roster.map(r => [r.id, r]))
    for (const entry of next) {
      if (entry.id === this.selfId) continue
      if (!before.has(entry.id)) this.onJoin(entry)
    }
    for (const entry of this.roster) {
      if (!next.some(r => r.id === entry.id)) {
        this.onLeave(entry.id, entry.name)
        this.onRemoteGone(entry.id)
      }
    }
    this.roster = next
    const self = next.find(r => r.id === this.selfId)
    if (self) { this.selfColor = self.color; this.isHost = !!self.host || this.isHost }
    this.onRoster()
  }

  private joinRequest(roomId: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.settleJoin = resolve
      this.failJoin = message => reject(new Error(message))
      this.send({ type: 'join', roomId })
      window.setTimeout(() => {
        if (this.failJoin) { const fail = this.failJoin; this.settleJoin = null; this.failJoin = null; fail('The server took too long to answer.') }
      }, 10000)
    })
  }

  /** Create a room on the server. With an explicit code it stays unlisted. */
  async createRoom(name: string, code = ''): Promise<string> {
    if (!this.serverConnected) throw new Error('Connect to a public server first.')
    this.selfName = cleanName(name, this.selfName || defaultName())
    const clean = roomCodeOf(code) || randomRoomCode()
    this.setStatus('connecting', `Creating room ${clean} on the server…`)
    const joined = this.joinRequest(clean)
    this.send({ type: 'create', listed: false, code: clean })
    try { await joined } catch (e) {
      this.setStatus('error', e instanceof Error ? e.message : 'Could not create the room.')
      throw e
    }
    return this.roomCode
  }

  /** Create a room anyone can find in the public list. */
  async createPublicRoom(name: string, roomName = ''): Promise<string> {
    if (!this.serverConnected) throw new Error('Connect to a public server first.')
    this.selfName = cleanName(name, this.selfName || defaultName())
    this.setStatus('connecting', 'Opening a public room…')
    const joined = this.joinRequest('__public__')
    this.send({ type: 'create', listed: true, roomName: cleanName(roomName, '') || `Cruise with ${this.selfName}` })
    try { await joined } catch (e) {
      this.setStatus('error', e instanceof Error ? e.message : 'Could not open the public room.')
      throw e
    }
    return this.roomCode
  }

  async joinRoom(name: string, code: string, quickPlay = false): Promise<void> {
    if (!this.serverConnected) throw new Error('Connect to a public server first.')
    this.selfName = cleanName(name, this.selfName || defaultName())
    let target = code
    if (quickPlay || code === PUBLIC_CODE) {
      this.send({ type: 'rooms' })
      const open = this.rooms.filter(r => r.players < MAX_PLAYERS)
      target = open[0]?.id ?? ''
      if (!target) {
        await this.createPublicRoom(this.selfName)
        return
      }
    }
    this.setStatus('connecting', `Joining ${target}…`)
    try { await this.joinRequest(target) } catch (e) {
      this.setStatus('error', e instanceof Error ? e.message : 'Could not join that room.')
      throw e
    }
  }

  refreshRooms() {
    this.send({ type: 'rooms' })
  }

  sendState(snap: Snapshot) {
    if (!this.roomCode || this.status === 'offline' || this.status === 'connecting' || this.status === 'server') return
    this.send({ type: 'state', snap })
  }

  sendChat(text: string) {
    const clean = cleanChat(text)
    if (!clean || !this.roomCode) return
    this.onChat(this.selfId, this.selfName, clean)
    this.send({ type: 'chat', text: clean })
  }

  /** Leave the current room, staying connected to the server lobby. */
  leave(_silent = false) {
    if (this.roomCode) this.send({ type: 'leave' })
    this.clearRemotes()
    if (this.serverConnected) {
      this.setStatus('server', 'Back in the server lobby.')
      this.send({ type: 'rooms' })
    } else {
      this.setStatus('offline', 'Left the room.')
    }
    this.onRoster()
  }

  disconnect() {
    this.intentionalClose = true
    this.disconnectSocket()
    this.serverConnected = false
    this.clearRemotes()
    this.rooms = []
    this.setStatus('offline', 'Disconnected from the public server.')
    this.onRooms()
    this.onRoster()
  }

  private disconnectSocket() {
    window.clearInterval(this.pingTimer)
    window.clearTimeout(this.reconnectTimer)
    try { this.ws?.close() } catch { /* down */ }
    this.ws = null
    this.serverConnected = false
  }
}
