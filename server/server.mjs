// Ember Shores public-room server.
//
// A tiny, persistent switchboard: it holds rooms open 24/7 (listed public
// rooms anyone can browse + unlisted code rooms for friends), tracks who
// is in each, and relays position snapshots and chat between them. It
// never simulates gameplay — like the PeerJS host it replaces, every
// player stays authoritative for their own body — it just stays online
// when nobody is playing, so "quick play" always finds a room.
//
// Run anywhere Node >= 20 runs:  npm install && PORT=8080 node server.mjs
// Health check: GET /health

import { createServer } from 'http'
import { WebSocketServer } from 'ws'

const PORT = Number(process.env.PORT || 8080)
const HOST = process.env.HOST || '0.0.0.0'
const MAX_PLAYERS = 12
const COLORS = [
  0xff5e7a, 0x37c8ff, 0xffb02e, 0x2fe6a8, 0xb47aff, 0xff8a3d,
  0x4dd0e1, 0xf2e14c, 0x7ee787, 0xff6b9d, 0x6ea8ff, 0xe8e3d3,
]
const MODES = new Set(['foot', 'car', 'bike', 'heli', 'surf'])

const cleanName = (raw, fallback) => {
  const name = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 18)
  return name || fallback
}
const cleanChat = raw => String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 240)
const roomCodeOf = raw => String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)
const slug = raw => String(raw ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24)
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

function sanitizeSnapshot(raw) {
  if (!raw || typeof raw !== 'object' || raw.v !== 1 || !MODES.has(raw.mode)) return null
  const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0)
  const snap = {
    v: 1, mode: raw.mode,
    x: num(raw.x, -500, 2000), y: num(raw.y, -20, 400), z: num(raw.z, -1000, 1200), h: num(raw.h, -20, 20),
    vx: num(raw.vx, -120, 120), vy: num(raw.vy, -80, 80), vz: num(raw.vz, -120, 120),
    speed: num(raw.speed, 0, 120), stride: num(raw.stride, -10000, 10000),
    swimming: raw.swimming === true, grounded: raw.grounded !== false, brake: raw.brake === true,
  }
  for (const f of ['color', 'steer', 'wheel', 'roll', 'pitch', 'lean', 'bank', 'rotor', 'fan', 'rpm', 'spin', 'mph', 'clock']) {
    if (typeof raw[f] === 'number') snap[f] = num(raw[f], -10000, 10000)
  }
  if (typeof raw.kind === 'string') snap.kind = raw.kind.slice(0, 20)
  if (raw.bikeKind === 'cruiser' || raw.bikeKind === 'sport') snap.bikeKind = raw.bikeKind
  if (typeof raw.bikeColour === 'number') snap.bikeColour = Math.min(3, Math.max(0, Math.round(raw.bikeColour)))
  return snap
}

/** id -> {id, name, listed, hostName, createdAt, members: Map<clientId, member>} */
const rooms = new Map()
/** clientId -> member {id, name, ws, roomId, color, lastSnap, stateAt[]} */
const clients = new Map()

const roomList = () => [...rooms.values()]
  .filter(r => r.listed)
  .map(r => ({
    id: r.id, name: r.name, players: r.members.size, max: MAX_PLAYERS,
    hostName: r.hostName, createdAt: r.createdAt,
  }))
  .sort((a, b) => b.players - a.players || a.createdAt - b.createdAt)

function send(ws, msg) {
  try { if (ws.readyState === 1) ws.send(JSON.stringify(msg)) } catch { /* gone */ }
}
function broadcastRooms() {
  const list = roomList()
  for (const c of clients.values()) send(c.ws, { type: 'rooms', rooms: list })
}
function rosterOf(room) {
  return [...room.members.values()].map(m => ({
    id: m.id, name: m.name, color: m.color, host: m.id === room.hostId,
  }))
}
function broadcastRoster(room) {
  const roster = rosterOf(room)
  for (const m of room.members.values()) send(m.ws, { type: 'roster', roster })
  broadcastRooms()
}
function detach(member) {
  if (!member.roomId) return
  const room = rooms.get(member.roomId)
  member.roomId = null
  member.color = COLORS[0]
  if (!room) return
  room.members.delete(member.id)
  if (!room.members.size) {
    rooms.delete(room.id)
  } else {
    if (room.hostId === member.id) room.hostId = room.members.keys().next().value
    broadcastRoster(room)
  }
  broadcastRooms()
}

function joinRoom(member, room) {
  if (room.members.size >= MAX_PLAYERS) {
    send(member.ws, { type: 'error', message: 'That room is full (12 players max).' })
    return false
  }
  detach(member)
  member.roomId = room.id
  member.color = COLORS[[...room.members.values()].length % COLORS.length]
  room.members.set(member.id, member)
  send(member.ws, {
    type: 'joined', roomId: room.id, roomName: room.name, listed: room.listed,
    you: { id: member.id, name: member.name, color: member.color }, roster: rosterOf(room),
  })
  // New arrivals pop in where everyone already is.
  for (const other of room.members.values()) {
    if (other !== member && other.lastSnap) {
      send(member.ws, { type: 'state', id: other.id, name: other.name, color: other.color, snap: other.lastSnap })
    }
  }
  broadcastRoster(room)
  return true
}

function createRoom(member, { listed, name, code }) {
  detach(member)
  let id, roomName
  if (listed) {
    roomName = cleanName(name, '') || `Vespera Public ${rooms.size + 1}`
    id = 'pub-' + (slug(roomName) || 'room') + '-' + uid().slice(0, 4)
    while (rooms.has(id)) id += 'x'
  } else {
    id = roomCodeOf(code)
    if (!id) { send(member.ws, { type: 'error', message: 'Type a room code first.' }); return null }
    roomName = `Room ${id}`
    const existing = rooms.get(id)
    if (existing) {
      send(member.ws, { type: 'error', message: `Room ${id} already exists — join it instead.` })
      return null
    }
  }
  const room = {
    id, name: roomName, listed: !!listed, hostId: member.id,
    hostName: member.name, createdAt: Date.now(), members: new Map(),
  }
  rooms.set(id, room)
  if (joinRoom(member, room)) return room
  rooms.delete(id)
  return null
}

function findJoinable(idOrCode) {
  const byId = rooms.get(String(idOrCode ?? ''))
  if (byId) return byId
  const code = roomCodeOf(idOrCode)
  return rooms.get(code) ?? null
}

function handle(member, msg) {
  switch (msg.type) {
    case 'hello': {
      member.name = cleanName(msg.name, member.name)
      send(member.ws, { type: 'hello-ok', id: member.id })
      send(member.ws, { type: 'rooms', rooms: roomList() })
      break
    }
    case 'rooms':
      send(member.ws, { type: 'rooms', rooms: roomList() })
      break
    case 'create':
      createRoom(member, { listed: msg.listed === true, name: msg.roomName, code: msg.code })
      break
    case 'join': {
      const room = findJoinable(msg.roomId)
      if (!room) send(member.ws, { type: 'error', message: 'No such room on this server. It may have closed.' })
      else joinRoom(member, room)
      break
    }
    case 'rename':
      member.name = cleanName(msg.name, member.name)
      if (member.roomId && rooms.has(member.roomId)) broadcastRoster(rooms.get(member.roomId))
      break
    case 'state': {
      if (!member.roomId) break
      const now = Date.now()
      member.stateAt = member.stateAt.filter(t => now - t < 1000)
      if (member.stateAt.length > 40) break
      member.stateAt.push(now)
      const snap = sanitizeSnapshot(msg.snap)
      if (!snap) break
      member.lastSnap = snap
      const room = rooms.get(member.roomId)
      if (!room) break
      const out = { type: 'state', id: member.id, name: member.name, color: member.color, snap }
      for (const other of room.members.values()) if (other !== member) send(other.ws, out)
      break
    }
    case 'chat': {
      if (!member.roomId) break
      const text = cleanChat(msg.text)
      if (!text) break
      const room = rooms.get(member.roomId)
      if (!room) break
      const out = { type: 'chat', id: member.id, name: member.name, text }
      for (const other of room.members.values()) if (other !== member) send(other.ws, out)
      break
    }
    case 'leave':
      detach(member)
      send(member.ws, { type: 'left' })
      break
    case 'ping':
      send(member.ws, { type: 'pong' })
      break
    default:
      break
  }
}

const http = createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/health' || url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      ok: true, service: 'ember-shores-net-server',
      rooms: roomList(), players: clients.size,
    }))
    return
  }
  res.writeHead(404, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ ok: false, error: 'not found — connect a game client over wss://' }))
})

const wss = new WebSocketServer({ noServer: true })
http.on('upgrade', (req, socket, head) => {
  wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req))
})

wss.on('connection', ws => {
  const member = {
    id: 'p' + uid(), name: 'Guest', ws, roomId: null,
    color: COLORS[0], lastSnap: null, stateAt: [], alive: true,
  }
  clients.set(member.id, member)
  ws.on('pong', () => { member.alive = true })
  ws.on('message', raw => {
    let msg
    try { msg = JSON.parse(String(raw)) } catch { return }
    if (msg && typeof msg === 'object' && typeof msg.type === 'string') handle(member, msg)
  })
  const drop = () => {
    if (!clients.has(member.id)) return
    clients.delete(member.id)
    detach(member)
  }
  ws.on('close', drop)
  ws.on('error', drop)
})

const heartbeat = setInterval(() => {
  for (const member of clients.values()) {
    if (!member.alive) { try { member.ws.terminate() } catch { /* gone */ } continue }
    member.alive = false
    try { member.ws.ping() } catch { /* gone */ }
  }
}, 30000)
heartbeat.unref()

http.listen(PORT, HOST, () => {
  console.log(`ember-shores net server listening on ws://${HOST}:${PORT} (rooms: ${rooms.size})`)
})

