import { angle, clamp } from '../core/math'
import type { Game } from '../sim/game'
import { parkWheels } from '../sim/vehicle'
import type { Vehicle } from '../sim/vehicle'
import type { RemoteWalker } from '../render/people'
import { sampleSnapshots } from './protocol'
import type { Snapshot, TimedSnapshot } from './protocol'

/**
 * Remote-player bodies inside the local simulation.
 *
 * Cars are real `Vehicle`s in `game.autos` with role `parked` and a
 * `remote` tag: the existing renderer, driver puppets and AI traffic
 * avoidance all just work, while the net layer overwrites the pose from
 * the interpolation buffer every frame and the sim leaves the body alone
 * (see the `remote` guards in traffic.ts / game.ts). On foot, players are
 * `RemoteWalker`s posed by People with the crowd shader. Bikes, the
 * helicopter and surfboards are drawn by RemoteView from `cur`.
 */

export interface RemotePeer {
  id: string
  name: string
  color: number
  buffer: TimedSnapshot[]
  lastAt: number
  /** Latest interpolated pose, consumed by RemoteView every frame. */
  cur: Snapshot | null
  vehicle: Vehicle | null
  walker: RemoteWalker
}

const INTERP_MS = 120
const EXPIRE_MS = 7000
const BUFFER_MAX = 24

export function seedForId(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 33 + id.charCodeAt(i)) | 0
  return Math.abs(h)
}

export class Remotes {
  peers = new Map<string, RemotePeer>()
  /** Same array instance handed to People.remoteWalkers once at boot. */
  readonly walkers: RemoteWalker[] = []
  private sendAt = 0

  constructor(readonly game: Game) {}

  private ensure(id: string, name: string, color: number): RemotePeer {
    let peer = this.peers.get(id)
    if (!peer) {
      peer = {
        id, name, color, buffer: [], lastAt: 0, cur: null, vehicle: null,
        walker: {
          x: 0, y: -50, z: 0, h: 0, seed: seedForId(id) % 12,
          stride: 0, speed: 0, turn: 0, panic: 0, wet: 0,
        },
      }
      this.peers.set(id, peer)
    }
    peer.name = name
    peer.color = color
    return peer
  }

  push(id: string, name: string, color: number, snap: Snapshot) {
    const peer = this.ensure(id, name, color)
    peer.lastAt = performance.now()
    peer.buffer.push({ at: peer.lastAt, snap })
    if (peer.buffer.length > BUFFER_MAX) peer.buffer.splice(0, peer.buffer.length - BUFFER_MAX)
  }

  remove(id: string) {
    const peer = this.peers.get(id)
    if (!peer) return
    if (peer.vehicle) this.game.traffic.remove(peer.vehicle)
    this.peers.delete(id)
  }

  clear() {
    for (const id of [...this.peers.keys()]) this.remove(id)
  }

  get count() { return this.peers.size }

  /** Re-pose every remote body from its buffer. Call once per rendered frame. */
  update(now = performance.now()) {
    const renderAt = now - INTERP_MS
    this.walkers.length = 0
    for (const peer of [...this.peers.values()]) {
      if (now - peer.lastAt > EXPIRE_MS) { this.remove(peer.id); continue }
      const cur = sampleSnapshots(peer.buffer, renderAt)
      peer.cur = cur
      if (!cur) continue
      if (cur.mode === 'car' && cur.kind) this.applyCar(peer, cur)
      else this.dropVehicle(peer)
      if (cur.mode === 'foot' || cur.mode === 'surf') {
        const w = peer.walker
        w.x = cur.x; w.z = cur.z; w.h = cur.h
        w.y = cur.mode === 'surf' ? cur.y + .16 : cur.y
        w.stride = cur.stride
        w.speed = cur.mode === 'surf' ? 0 : cur.speed
        w.wet = cur.swimming ? .8 : 0
        this.walkers.push(w)
      }
      // Bodies don't overlap: a local player on foot is nudged out of a
      // remote walker instead of strolling through them.
      if ((cur.mode === 'foot' || cur.mode === 'surf') && !this.game.driving) {
        const hero = this.game.hero
        const dx = hero.x - cur.x, dz = hero.z - cur.z
        const d2 = dx * dx + dz * dz
        if (d2 > 0.0001 && d2 < .49) {
          const d = Math.sqrt(d2), push = (.7 - d) / d
          hero.x += dx * push
          hero.z += dz * push
        }
      }
    }
  }

  private dropVehicle(peer: RemotePeer) {
    if (peer.vehicle) {
      this.game.traffic.remove(peer.vehicle)
      peer.vehicle = null
    }
  }

  private applyCar(peer: RemotePeer, cur: Snapshot) {
    const g = this.game
    let car = peer.vehicle
    if (car && (car.kind !== cur.kind || car.color !== (cur.color ?? car.color))) {
      this.dropVehicle(peer)
      car = null
    }
    if (!car) {
      car = g.traffic.create({ x: cur.x, z: cur.z, h: cur.h }, cur.kind!, 'parked', cur.color ?? peer.color)
      car.remote = peer.id
      car.driver = peer.walker.seed
      peer.vehicle = car
    }
    car.x = cur.x; car.z = cur.z; car.h = angle(cur.h)
    car.vx = cur.vx; car.vz = cur.vz
    car.speed = cur.vx * Math.sin(car.h) - cur.vz * Math.cos(car.h)
    car.sideSpeed = cur.vx * Math.cos(car.h) + cur.vz * Math.sin(car.h)
    car.steer = clamp(cur.steer ?? 0, -1, 1)
    car.wheel = cur.wheel ?? car.wheel
    car.brake = cur.brake ?? false
    car.roll = cur.roll ?? 0
    car.pitch = cur.pitch ?? 0
    parkWheels(car, g.city)
    car.y = cur.y > car.y + .06 ? cur.y : car.y
    if (Math.abs(cur.y - car.y) > 1.2) car.y = cur.y
  }

  /** True when it is time to stream the next local snapshot. */
  dueToSend(now = performance.now()): boolean {
    if (now - this.sendAt < 66) return false
    this.sendAt = now
    return true
  }
}
