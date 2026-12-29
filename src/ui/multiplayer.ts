import './multiplayer.css'
import type { Controls } from '../core/input'
import { PUBLIC_CODE, cleanName, defaultName, roomCodeOf } from '../net/session'
import type { Multiplayer } from '../net/multiplayer'
import { el } from './hud'

/**
 * The "Online" button, room panel and chat overlay. Two transports:
 * peer-to-peer rooms (no server, a friend hosts — see net/session.ts) and
 * persistent public servers (see net/server-session.ts + server/) whose
 * rooms stay listed 24/7 for anyone to browse and join.
 */
export class MultiplayerUI {
  private panel: HTMLElement
  private statusEl: HTMLElement
  private nameInput: HTMLInputElement
  private codeInput: HTMLInputElement
  private inviteEl: HTMLElement
  private playersEl: HTMLUListElement
  private logEl: HTMLElement
  private chatInput: HTMLInputElement
  private sendBtn: HTMLButtonElement
  private leaveBtn: HTMLButtonElement
  private copyBtn: HTMLButtonElement
  private createBtn: HTMLButtonElement
  private joinBtn: HTMLButtonElement
  private quickBtn: HTMLButtonElement
  private serverInput: HTMLInputElement
  private serverBtn: HTMLButtonElement
  private roomsEl: HTMLUListElement
  private hostPublicBtn: HTMLButtonElement
  private refreshRoomsBtn: HTMLButtonElement
  private roomNameInput: HTMLInputElement
  private btn: HTMLButtonElement
  private dot: HTMLSpanElement
  private toast: HTMLElement
  private toastTimers = new Map<HTMLElement, number>()

  constructor(
    private readonly session: Multiplayer,
    private readonly controls: Controls,
    private readonly isPaused: () => boolean,
    private readonly say: (title: string, sub?: string, life?: number) => void,
  ) {
    const host = el('bottomLeft')
    this.btn = document.createElement('button')
    this.btn.id = 'netBtn'
    this.btn.innerHTML = '<span class="dot"></span><span>Online</span>'
    this.dot = this.btn.querySelector('.dot') as HTMLSpanElement
    this.btn.onclick = () => this.open()
    host.prepend(this.btn)

    this.toast = document.createElement('div')
    this.toast.id = 'netToast'
    el('interface').append(this.toast)

    const panel = document.createElement('section')
    panel.id = 'netPanel'
    panel.hidden = true
    panel.setAttribute('aria-label', 'Online multiplayer')
    panel.innerHTML = `
      <div id="netCard">
        <header><h1>Online <span>Vespera</span></h1><button id="netClose" aria-label="Close">×</button></header>
        <p id="netStatus" role="status">Play together — no sign-up.</p>
        <label for="netName">Player name</label>
        <input type="text" id="netName" maxlength="18" autocomplete="off" spellcheck="false">
        <label for="netServer">Public server (optional — persistent rooms)</label>
        <input type="text" id="netServer" autocomplete="off" spellcheck="false" placeholder="wss://your-server.example.com">
        <div class="netRow"><button id="netServerBtn" class="secondary">Connect server</button></div>
        <label>Public rooms</label>
        <ul id="netRooms"></ul>
        <label for="netRoomName">New public room name</label>
        <input type="text" id="netRoomName" maxlength="18" autocomplete="off" spellcheck="false" placeholder="e.g. Friday cruise">
        <div class="netRow">
          <button id="netHostPublic" class="secondary" disabled>Host public room</button>
          <button id="netRefreshRooms" class="secondary" disabled>Refresh rooms</button>
        </div>
        <label for="netCode">Private room code</label>
        <input type="text" id="netCode" maxlength="12" autocomplete="off" spellcheck="false" placeholder="e.g. WAVE">
        <div class="netRow">
          <button id="netCreate">Create room</button>
          <button id="netJoin" class="secondary">Join room</button>
          <button id="netQuick" class="secondary">Quick play</button>
          <button id="netLeave" class="secondary" disabled>Leave</button>
        </div>
        <div class="netRow">
          <button id="netCopy" class="secondary" disabled>Copy invite link</button>
        </div>
        <p id="netInvite"></p>
        <label>Players</label>
        <ul id="netPlayers"></ul>
        <label>Vespera chat</label>
        <div id="netLog" aria-live="polite"></div>
        <div id="netChatRow">
          <input type="text" id="netChat" maxlength="240" autocomplete="off" spellcheck="false" placeholder="Message… (Enter to send)" disabled>
          <button id="netSend" disabled>Send</button>
        </div>
        <p id="netHint"><b>Private rooms</b> are peer-to-peer (WebRTC): the creator relays positions, no server needed.
        <b>Public servers</b> (<span class="mono">server/</span>) stay online around the clock and list their rooms above —
        connect one, host a room, and friends can drop in any time. Up to ~12 players a room.
        Press <b>Enter</b> in-game to chat, <b>Esc</b> to close this panel.</p>
      </div>`
    document.body.append(panel)
    this.panel = panel
    const q = <E extends HTMLElement>(id: string) => panel.querySelector<E>('#' + id)!
    this.statusEl = q('netStatus')
    this.nameInput = q<HTMLInputElement>('netName')
    this.codeInput = q<HTMLInputElement>('netCode')
    this.inviteEl = q('netInvite')
    this.playersEl = q<HTMLUListElement>('netPlayers')
    this.logEl = q('netLog')
    this.chatInput = q<HTMLInputElement>('netChat')
    this.sendBtn = q<HTMLButtonElement>('netSend')
    this.leaveBtn = q<HTMLButtonElement>('netLeave')
    this.copyBtn = q<HTMLButtonElement>('netCopy')
    this.createBtn = q<HTMLButtonElement>('netCreate')
    this.joinBtn = q<HTMLButtonElement>('netJoin')
    this.quickBtn = q<HTMLButtonElement>('netQuick')
    this.serverInput = q<HTMLInputElement>('netServer')
    this.serverBtn = q<HTMLButtonElement>('netServerBtn')
    this.roomsEl = q<HTMLUListElement>('netRooms')
    this.hostPublicBtn = q<HTMLButtonElement>('netHostPublic')
    this.refreshRoomsBtn = q<HTMLButtonElement>('netRefreshRooms')
    this.roomNameInput = q<HTMLInputElement>('netRoomName')
    this.nameInput.value = defaultName()
    this.serverInput.value = session.serverUrl || session.configuredServer()

    const invite = new URLSearchParams(location.search).get('room')
    if (invite && roomCodeOf(invite)) {
      this.codeInput.value = roomCodeOf(invite)
      this.statusEl.textContent = `Invite for room ${roomCodeOf(invite)} — press “Join room”.`
    }

    q('netClose').onclick = () => this.close()
    panel.addEventListener('mousedown', e => { if (e.target === panel) this.close() })
    panel.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close() }
    }, true)
    this.createBtn.onclick = () => void this.create()
    this.joinBtn.onclick = () => void this.join(roomCodeOf(this.codeInput.value))
    this.quickBtn.onclick = () => void this.join(PUBLIC_CODE, true)
    this.leaveBtn.onclick = () => { this.session.leave(); this.say('Left the room', 'Vespera is yours again', 2) }
    this.serverBtn.onclick = () => void this.toggleServer()
    this.hostPublicBtn.onclick = () => void this.hostPublic()
    this.refreshRoomsBtn.onclick = () => this.session.refreshRooms()
    this.copyBtn.onclick = () => void this.copyInvite()
    this.nameInput.onchange = () => this.rememberName()
    this.codeInput.oninput = () => { this.codeInput.value = roomCodeOf(this.codeInput.value) }
    this.sendBtn.onclick = () => this.sendChat()
    this.chatInput.onkeydown = e => {
      if (e.key !== 'Enter') return
      e.preventDefault(); e.stopPropagation()
      this.sendChat()
    }
    panel.addEventListener('focusin', () => { this.controls.chatTyping = true })
    panel.addEventListener('focusout', () => {
      window.setTimeout(() => {
        if (this.panel.hidden || !this.panel.contains(document.activeElement)) {
          if (this.panel.hidden) this.controls.chatTyping = false
        }
      }, 0)
    })

    window.addEventListener('keydown', e => {
      if (e.code !== 'Enter' || this.isPaused()) return
      if (!this.panel.hidden) return
      const t = e.target as HTMLElement | null
      if (t instanceof HTMLInputElement || t instanceof HTMLButtonElement || t instanceof HTMLTextAreaElement) return
      if (document.querySelector('dialog[open]')) return
      if (this.session.status !== 'hosting' && this.session.status !== 'connected') return
      e.preventDefault()
      this.open(true)
    })

    session.onStatus = (status, message) => {
      this.statusEl.textContent = message || defaultStatus(status)
      if (message) this.say(status === 'error' ? 'Online' : 'Online', message, 3)
      this.refresh()
    }
    session.onRoster = () => this.refresh()
    session.onRooms = () => this.refresh()
    session.onChat = (id, name, text) => {
      const color = session.roster.find(r => r.id === id)?.color
      this.log(`<b${color !== undefined ? ` style="color:#${color.toString(16).padStart(6, '0')}"` : ''}>${escapeHtml(name)}</b>: ${escapeHtml(text)}`)
      this.showToast(`<b>${escapeHtml(name)}:</b> ${escapeHtml(text)}`)
    }
    session.onJoin = entry => {
      this.log(`<span class="sys">${escapeHtml(entry.name)} joined Vespera.</span>`)
      this.showToast(`<b>${escapeHtml(entry.name)}</b> joined Vespera`)
    }
    session.onLeave = (_id, name) => {
      this.log(`<span class="sys">${escapeHtml(name)} left the room.</span>`)
    }
    this.refresh()
  }

  private rememberName() {
    try { localStorage.setItem('breakwater.net.name', cleanName(this.nameInput.value, this.nameInput.value)) } catch { /* private mode */ }
    this.session.selfName = cleanName(this.nameInput.value, this.session.selfName || defaultName())
  }

  private async create() {
    this.rememberName()
    try {
      const code = await this.session.createRoom(this.nameInput.value, roomCodeOf(this.codeInput.value))
      this.codeInput.value = code
      this.say('Room ' + code, 'Share the code or invite link', 3)
    } catch { /* status already reported */ }
    this.refresh()
  }

  private async join(code: string, quick = false) {
    this.rememberName()
    if (!code) { this.statusEl.textContent = 'Type a room code first — or press Quick play.'; return }
    try {
      await this.session.joinRoom(this.nameInput.value, code, quick)
      this.codeInput.value = this.session.roomCode
      this.say('Room ' + this.session.roomCode, this.session.roster.length + ' player(s) in Vespera', 3)
    } catch { /* status already reported */ }
    this.refresh()
  }

  private async toggleServer() {
    this.rememberName()
    if (this.session.usingServer) {
      this.session.disconnectServer()
      this.say('Server disconnected', 'Back to peer-to-peer rooms', 2.5)
      this.refresh()
      return
    }
    try {
      await this.session.connectServer(this.serverInput.value, this.nameInput.value)
      this.serverInput.value = this.session.serverUrl
      this.say('Connected to server', 'Pick a public room or host your own', 3)
    } catch { /* status already reported; the session keeps retrying */ }
    this.refresh()
  }

  private async hostPublic() {
    this.rememberName()
    try {
      const id = await this.session.createPublicRoom(this.nameInput.value, cleanName(this.roomNameInput.value, ''))
      this.codeInput.value = id
      this.say('Public room open', 'Anyone on this server can join', 3)
    } catch { /* status already reported */ }
    this.refresh()
  }

  private async copyInvite() {
    if (!this.session.roomCode) return
    const url = inviteUrl(this.session.roomCode, this.session.usingServer ? this.session.serverUrl : '')
    this.inviteEl.textContent = url
    try {
      await navigator.clipboard.writeText(url)
      this.statusEl.textContent = 'Invite link copied — send it to a friend.'
    } catch {
      this.statusEl.textContent = 'Copy the invite link below.'
    }
  }

  private sendChat() {
    const text = this.chatInput.value.trim()
    if (!text) return
    this.chatInput.value = ''
    this.session.sendChat(text)
    this.chatInput.focus({ preventScroll: true })
  }

  open(focusChat = false) {
    this.panel.hidden = false
    this.controls.chatTyping = true
    this.controls.setPlaying(false)
    this.refresh()
    window.setTimeout(() => (focusChat ? this.chatInput : this.nameInput).focus({ preventScroll: true }), 30)
  }

  close() {
    if (this.panel.hidden) return
    this.panel.hidden = true
    this.controls.chatTyping = false
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }

  private log(html: string) {
    const line = document.createElement('div')
    line.innerHTML = html
    this.logEl.append(line)
    while (this.logEl.children.length > 80) this.logEl.firstElementChild?.remove()
    this.logEl.scrollTop = this.logEl.scrollHeight
  }

  private showToast(html: string) {
    if (!this.panel.hidden) return
    const line = document.createElement('div')
    line.innerHTML = html
    this.toast.append(line)
    const timer = window.setTimeout(() => line.classList.add('out'), 5200)
    this.toastTimers.set(line, timer)
    window.setTimeout(() => { window.clearTimeout(timer); line.remove() }, 6000)
    while (this.toast.children.length > 4) this.toast.firstElementChild?.remove()
  }

  private renderRooms() {
    const s = this.session
    this.roomsEl.innerHTML = ''
    const hint = document.createElement('li')
    if (!s.serverConnected) {
      hint.textContent = s.usingServer
        ? 'Connecting to the server…'
        : 'Connect a public server to browse rooms — or use a private peer-to-peer room below.'
      this.roomsEl.append(hint)
      return
    }
    if (!s.rooms.length) {
      hint.textContent = 'No public rooms yet — host the first one!'
      this.roomsEl.append(hint)
      return
    }
    const inRoom = s.status === 'hosting' || s.status === 'connected'
    for (const room of s.rooms) {
      const li = document.createElement('li')
      const info = document.createElement('span')
      info.textContent = `${room.name} · ${room.players}/${room.max}`
      info.title = `Hosted by ${room.hostName}`
      const join = document.createElement('button')
      join.className = 'secondary'
      join.textContent = room.id === s.roomCode ? 'Inside' : 'Join'
      join.disabled = inRoom || room.players >= room.max
      join.onclick = () => void this.join(room.id)
      li.append(info, join)
      this.roomsEl.append(li)
    }
  }

  private refresh() {
    this.renderRooms()
    const s = this.session
    const inRoom = s.status === 'hosting' || s.status === 'connected'
    const busy = s.status === 'connecting'
    this.btn.classList.toggle('on', inRoom || s.serverConnected)
    this.btn.classList.toggle('busy', busy)
    const label = this.btn.querySelector('span:last-child')
    if (label) label.textContent = inRoom ? `Online · ${s.roster.length}` : busy ? 'Online…' : s.serverConnected ? 'Online · server' : 'Online'
    this.createBtn.disabled = busy || inRoom || (s.usingServer && !s.serverConnected)
    this.joinBtn.disabled = busy || inRoom || (s.usingServer && !s.serverConnected)
    this.quickBtn.disabled = busy || inRoom || (s.usingServer && !s.serverConnected)
    this.leaveBtn.disabled = !inRoom && !busy
    this.copyBtn.disabled = !inRoom
    this.sendBtn.disabled = !inRoom
    this.chatInput.disabled = !inRoom
    this.serverBtn.textContent = s.usingServer ? 'Disconnect server' : 'Connect server'
    this.serverBtn.disabled = busy && !s.usingServer
    this.hostPublicBtn.disabled = !s.serverConnected || inRoom || busy
    this.refreshRoomsBtn.disabled = !s.serverConnected || busy
    if (document.activeElement !== this.serverInput && s.serverUrl) this.serverInput.value = s.serverUrl
    this.nameInput.value = s.selfName || this.nameInput.value
    if (inRoom && s.roomCode) {
      this.codeInput.value = s.roomCode
      this.inviteEl.textContent = inviteUrl(s.roomCode, s.usingServer ? s.serverUrl : '')
    }
    this.playersEl.innerHTML = ''
    if (!s.roster.length) {
      const li = document.createElement('li')
      li.textContent = inRoom ? 'Just you so far — invite a friend.' : 'Nobody yet. Create a room or hit Quick play.'
      this.playersEl.append(li)
      return
    }
    for (const entry of s.roster) {
      const li = document.createElement('li')
      const swatch = document.createElement('span')
      swatch.className = 'swatch'
      swatch.style.background = '#' + entry.color.toString(16).padStart(6, '0')
      const name = document.createElement('span')
      name.textContent = entry.name
      const tag = document.createElement('span')
      tag.className = 'tag'
      tag.textContent = entry.id === s.selfId ? 'You' : entry.host ? 'Host' : ''
      li.append(swatch, name, tag)
      this.playersEl.append(li)
    }
  }
}

function defaultStatus(status: string): string {
  if (status === 'hosting') return 'Room is open.'
  if (status === 'connected') return 'Connected.'
  if (status === 'connecting') return 'Connecting…'
  if (status === 'server') return 'Connected to the public server — pick a room or host one.'
  if (status === 'error') return 'Connection problem — try again.'
  return 'Play together — no sign-up.'
}

export function inviteUrl(code: string, server = ''): string {
  const url = new URL(location.href)
  url.search = ''
  url.hash = ''
  url.searchParams.set('room', code)
  if (server) url.searchParams.set('server', server)
  return url.toString()
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string))
}
