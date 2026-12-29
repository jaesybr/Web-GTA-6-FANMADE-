import { angle, clamp, hypot, mix, mixAngle } from '../core/math'
import type { Game } from '../sim/game'
import { models } from '../sim/vehicle'
import type { CarKind } from '../sim/vehicle'

/**
 * Wire format for Ember Shores multiplayer.
 *
 * GitHub Pages serving is static-only, so there is no game server to keep
 * state. Each client is authoritative for its own player and streams a
 * small `Snapshot` ~15x per second; everyone else interpolates between
 * snapshots. Traffic, cops, jobs and the crowd stay simulated locally on
 * each machine — only the players themselves are networked.
 */

export type PlayerMode = 'foot' | 'car' | 'bike' | 'heli' | 'surf'

export interface Snapshot {
  v: 1
  mode: PlayerMode
  x: number; y: number; z: number; h: number
  vx: number; vy: number; vz: number
  speed: number
  stride: number
  swimming?: boolean
  grounded?: boolean
  /** car */
  kind?: CarKind
  color?: number
  steer?: number
  wheel?: number
  brake?: boolean
  roll?: number
  pitch?: number
  /** bike */
  bikeKind?: 'cruiser' | 'sport'
  bikeColour?: number
  lean?: number
  /** heli */
  bank?: number
  rotor?: number
  fan?: number
  rpm?: number
  /** surf */
  spin?: number
  mph?: number
  clock?: number
}

export interface TimedSnapshot { at: number; snap: Snapshot }

export const PLAYER_COLORS = [
  0xff5e7a, 0x37c8ff, 0xffb02e, 0x2fe6a8, 0xb47aff, 0xff8a3d,
  0x4dd0e1, 0xf2e14c, 0x7ee787, 0xff6b9d, 0x6ea8ff, 0xe8e3d3,
] as const

export function colorForId(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0
  return PLAYER_COLORS[Math.abs(h) % PLAYER_COLORS.length]
}

export const MAX_PLAYERS = 12
const MODES: PlayerMode[] = ['foot', 'car', 'bike', 'heli', 'surf']
const NUM_FIELDS = [
  'x', 'y', 'z', 'h', 'vx', 'vy', 'vz', 'speed', 'stride',
  'color', 'steer', 'wheel', 'roll', 'pitch', 'lean', 'bank', 'rotor', 'fan', 'rpm', 'spin', 'mph', 'clock',
] as const

const num = (v: unknown, lo: number, hi: number, fallback = 0) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback

/** Validate an untrusted snapshot from a peer. Returns null to drop it. */
export function sanitizeSnapshot(raw: unknown): Snapshot | null {
  if (!raw || typeof raw !== 'object') return null
  const s = raw as Record<string, unknown>
  if (s.v !== 1 || !MODES.includes(s.mode as PlayerMode)) return null
  const snap: Snapshot = {
    v: 1,
    mode: s.mode as PlayerMode,
    x: num(s.x, -500, 2000), y: num(s.y, -20, 400), z: num(s.z, -1000, 1200), h: num(s.h, -20, 20),
    vx: num(s.vx, -120, 120), vy: num(s.vy, -80, 80), vz: num(s.vz, -120, 120),
    speed: num(s.speed, 0, 120), stride: num(s.stride, -10000, 10000),
    swimming: s.swimming === true, grounded: s.grounded !== false,
  }
  for (const f of NUM_FIELDS) {
    if (f in s && !(f in snap)) (snap as unknown as Record<string, unknown>)[f] = num(s[f], -10000, 10000)
  }
  if (typeof s.kind === 'string' && Object.hasOwn(models, s.kind)) snap.kind = s.kind as CarKind
  if (snap.mode === 'car' && !snap.kind) return null
  if (s.bikeKind === 'cruiser' || s.bikeKind === 'sport') snap.bikeKind = s.bikeKind
  if (typeof s.bikeColour === 'number') snap.bikeColour = clamp(Math.round(s.bikeColour), 0, 3)
  snap.brake = s.brake === true
  return snap
}

/**
 * Sample a snapshot buffer at `renderAt` (ms, local clock). Interpolates
 * between the bracketing snapshots, extrapolates briefly past the newest
 * one using its velocity, and snaps across teleports (>30 m) or mode changes.
 */
export function sampleSnapshots(list: readonly TimedSnapshot[], renderAt: number): Snapshot | null {
  if (!list.length) return null
  const first = list[0]
  if (renderAt <= first.at) return first.snap
  const last = list[list.length - 1]
  if (renderAt >= last.at) {
    const dt = Math.min((renderAt - last.at) / 1000, .3)
    if (dt <= 0) return last.snap
    return {
      ...last.snap,
      x: last.snap.x + last.snap.vx * dt,
      y: last.snap.y + last.snap.vy * dt,
      z: last.snap.z + last.snap.vz * dt,
    }
  }
  let i = 0
  while (i < list.length - 2 && list[i + 1].at <= renderAt) i++
  const a = list[i], b = list[i + 1]
  if (b.snap.mode !== a.snap.mode) return b.snap
  const dx = b.snap.x - a.snap.x, dz = b.snap.z - a.snap.z
  if (hypot(dx, dz) > 30) return b.snap
  const t = clamp((renderAt - a.at) / Math.max(1, b.at - a.at), 0, 1)
  const out: Snapshot = { ...a.snap, mode: b.snap.mode }
  for (const f of NUM_FIELDS) {
    const av = a.snap[f] as number | undefined, bv = b.snap[f] as number | undefined
    if (av === undefined && bv === undefined) continue
    const val = bv ?? av ?? 0
    ;(out as unknown as Record<string, unknown>)[f] =
      f === 'h' ? (av === undefined ? val : mixAngle(av, val, t)) : mix(av ?? val, val, t)
  }
  // Stride wraps every step cycle; the newest value reads best unsmoothed.
  out.stride = b.snap.stride
  out.kind = b.snap.kind ?? a.snap.kind
  out.bikeKind = b.snap.bikeKind ?? a.snap.bikeKind
  out.brake = b.snap.brake
  out.swimming = b.snap.swimming
  out.grounded = b.snap.grounded
  return out
}

/** Capture this player's authoritative state for the wire. */
export function captureSnapshot(g: Game): Snapshot {
  const f = g.flight
  if (f.active) {
    return {
      v: 1, mode: 'heli', x: f.x, y: f.y, z: f.z, h: angle(f.h),
      vx: f.vx, vy: f.vy, vz: f.vz, speed: f.speed, stride: 0,
      bank: f.bank, pitch: f.pitch, rotor: f.rotor, fan: f.fan, rpm: f.rpm,
      mph: g.mph, clock: g.clock,
    }
  }
  const board = g.surf.active
  if (board) {
    return {
      v: 1, mode: 'surf', x: board.x, y: board.y, z: board.z, h: angle(board.h),
      vx: g.surf.vx, vy: 0, vz: g.surf.vz, speed: g.surf.speed,
      stride: g.hero.stride, pitch: board.pitch, roll: board.roll, spin: g.surf.spin,
      swimming: false, grounded: true, mph: g.mph, clock: g.clock,
    }
  }
  const bike = g.bikes.active
  if (bike) {
    return {
      v: 1, mode: 'bike', x: bike.x, y: bike.y, z: bike.z, h: angle(bike.h),
      vx: bike.vx, vy: 0, vz: bike.vz, speed: Math.abs(bike.speed),
      stride: g.hero.stride, bikeKind: bike.kind, bikeColour: bike.spot.colour,
      lean: bike.lean, steer: bike.steer, wheel: bike.front, pitch: bike.pitch,
      brake: bike.brake, mph: g.mph, clock: g.clock,
    }
  }
  const ride = g.ride
  if (ride) {
    return {
      v: 1, mode: 'car', x: ride.x, y: ride.y, z: ride.z, h: angle(ride.h),
      vx: ride.vx, vy: 0, vz: ride.vz, speed: hypot(ride.vx, ride.vz),
      stride: g.hero.stride, kind: ride.kind, color: ride.color,
      steer: ride.steer, wheel: ride.wheel, brake: ride.brake,
      roll: ride.roll, pitch: ride.pitch, mph: g.mph, clock: g.clock,
    }
  }
  const h = g.hero
  return {
    v: 1, mode: 'foot', x: h.x, y: h.y, z: h.z, h: angle(h.h),
    vx: 0, vy: h.vy, vz: 0, speed: h.speed, stride: h.stride,
    swimming: h.swimming, grounded: h.grounded, mph: g.mph, clock: g.clock,
  }
}
