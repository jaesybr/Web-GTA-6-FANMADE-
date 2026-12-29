import type { Rect } from '../core/math'
import type { Building, City } from './city'
import { CURB } from './city'
import { HALF, terrainHeight, AVES } from './roads'
import type { Solid } from './spatial'
import { stops } from './sunline'

/** GTA-scale city dressing: the businesses, civil landmarks and street
 * furniture a Shuttle-era harbour city carries but the first build missed —
 * fuel, hospital, fire station, dealership, construction, open parking,
 * port cranes, boardwalk food, highway gantries, billboards, speed signs,
 * bus shelters and the north-shore freight line. Reserved building lots are
 * captured during block generation (see reserveLot) so the custom installs
 * below sit in real parcels with real floor levels; the rest stand on shore
 * and canal-bank slabs where no block ever did. */
export interface Lot extends Rect { face: number; y: number }
export const landmarkLots = new Map<string, Lot>()
export function reserveLot(key: string, b: Building) {
  landmarkLots.set(key, { x: b.x, z: b.z, w: b.w, d: b.d, face: b.face, y: b.y })
}
export const lotOf = (key: string) => landmarkLots.get(key)

export interface Box { x: number; z: number; w: number; d: number; y: number; h: number }
export interface BillboardSite { x: number; z: number; yaw: number; w: number; h: number; base: number; ad: number }
export interface GantrySite { x: number; z: number; yaw: number; label: number }
export interface SignPost { x: number; z: number; yaw: number; kind: number }
export interface TruckSite { x: number; z: number; yaw: number; label: number; paint: number }
export interface CraneSite { x: number; z: number; yaw: number }

export const TRACK_Z = -575
export const billboards: BillboardSite[] = [
  { x: 430, z: -442, yaw: Math.PI / 2, w: 16, h: 5, base: 8, ad: 0 },
  { x: 600, z: 14, yaw: 0, w: 15, h: 4.5, base: 7.5, ad: 1 },
  { x: 760, z: 60, yaw: Math.PI, w: 15, h: 4.5, base: 7.5, ad: 2 },
  { x: 905, z: -214, yaw: -Math.PI / 2, w: 16, h: 5, base: 8, ad: 3 },
  { x: 300, z: 392, yaw: Math.PI, w: 15, h: 4.5, base: 7.5, ad: 4 },
  { x: 90, z: -180, yaw: Math.PI / 2, w: 15, h: 4.5, base: 7.5, ad: 5 },
  { x: 1035, z: 120, yaw: -Math.PI / 2, w: 16, h: 5, base: 8, ad: 6 },
  { x: 672, z: 300, yaw: 0, w: 15, h: 4.5, base: 7.5, ad: 7 },
]
export const gantries: GantrySite[] = [
  { x: 628, z: 37, yaw: Math.PI / 2, label: 0 },
  { x: 896, z: -430, yaw: 0, label: 1 },
  { x: 672, z: 161, yaw: 0, label: 2 },
  { x: 393, z: -430, yaw: 0, label: 3 },
  { x: 90, z: 37, yaw: Math.PI / 2, label: 0 },
]
export const foodTrucks: TruckSite[] = [
  { x: 11.5, z: -208, yaw: 0, label: 0, paint: 0xd94f30 },
  { x: 11.5, z: 248, yaw: 0, label: 1, paint: 0x1f8a70 },
  { x: 285, z: 52, yaw: 0, label: 2, paint: 0xe8b13a },
]
export const kiosks: { x: number; z: number; yaw: number; label: number }[] = [
  { x: -24.5, z: 55, yaw: -Math.PI / 2, label: 0 },
  { x: -24.5, z: 210, yaw: -Math.PI / 2, label: 1 },
  { x: -24.5, z: 345, yaw: -Math.PI / 2, label: 2 },
]
export const portCranes: CraneSite[] = [
  { x: 1052, z: 330, yaw: Math.PI / 2 },
  { x: 1052, z: 470, yaw: Math.PI / 2 },
]
export const containerStacks: (Box & { paint: number })[] = [
  { x: 1046, z: 392, w: 12, d: 26, y: 0, h: 2.6, paint: 0xb5502e },
  { x: 1046, z: 392, w: 12, d: 24, y: 2.6, h: 2.6, paint: 0x2e6da4 },
  { x: 1046, z: 392, w: 12, d: 20, y: 5.2, h: 2.6, paint: 0x3f8a5f },
  { x: 1046, z: 538, w: 12, d: 26, y: 0, h: 2.6, paint: 0xc7a23a },
  { x: 1046, z: 538, w: 12, d: 22, y: 2.6, h: 2.6, paint: 0x7a4a8a },
  { x: 1038, z: 300, w: 10, d: 22, y: 0, h: 2.6, paint: 0x4a7a8a },
]

export const layouts = {
  speedSigns: [] as SignPost[],
  shelters: [] as { x: number; z: number; yaw: number }[],
  parkingCars: [] as { x: number; z: number; h: number }[],
}

function solidBox(city: City, x: number, z: number, w: number, d: number, top: number, type: Solid['type'] = 'wall', bottom?: number) {
  city.solid({ x, z, w, d, top, bottom, type })
}

export function installLandmarks(city: City) {
  layouts.speedSigns.length = 0
  layouts.shelters.length = 0
  layouts.parkingCars.length = 0
  const groundAt = (x: number, z: number) => terrainHeight(x, z) + CURB

  // Fuel station on its reserved Canyon District lot.
  const gas = lotOf('gas')
  if (gas) {
    const frontX = gas.x + gas.face * gas.w / 2
    solidBox(city, gas.x - gas.face * 3, gas.z, gas.w - 6, gas.d - 2, gas.y + 5.2)
    for (const dz of [-gas.d * .28, 0, gas.d * .28]) {
      solidBox(city, frontX + gas.face * 2.4, gas.z + dz, 1.1, 1.4, gas.y + 1.5, 'prop')
      solidBox(city, frontX + gas.face * 4.6, gas.z + dz, .3, .3, gas.y + 4.6, 'bollard')
    }
    solidBox(city, frontX + gas.face * 4.6, gas.z - gas.d * .28, .3, .3, gas.y + 4.6, 'bollard')
    solidBox(city, frontX + gas.face * 4.6, gas.z + gas.d * .28, .3, .3, gas.y + 4.6, 'bollard')
  }
  // Hospital: ward block, entrance canopy on posts, helipad cross implied.
  const hosp = lotOf('hospital')
  if (hosp) {
    solidBox(city, hosp.x, hosp.z, hosp.w, hosp.d, hosp.y + 11)
    const frontX = hosp.x + hosp.face * hosp.w / 2
    for (const dz of [-3.4, 3.4]) solidBox(city, frontX + hosp.face * 2.6, hosp.z + dz, .35, .35, hosp.y + 3.6, 'bollard')
    solidBox(city, hosp.x - hosp.face * hosp.w * .3, hosp.z, .5, .5, hosp.y + 13.5, 'bollard')
  }
  // Fire station with apparatus bay facing the avenue.
  const fire = lotOf('fire')
  if (fire) {
    solidBox(city, fire.x, fire.z, fire.w, fire.d, fire.y + 6.5)
    solidBox(city, fire.x - fire.face * fire.w * .32, fire.z - fire.d * .3, 6, 7, fire.y + 12.5)
  }
  // Dealership: glass showroom at the back of the lot, display cars in front.
  const dealer = lotOf('dealership')
  if (dealer) {
    solidBox(city, dealer.x - dealer.face * dealer.w * .22, dealer.z, dealer.w * .55, dealer.d, dealer.y + 4.8)
    for (let i = 0; i < 3; i++)
      solidBox(city, dealer.x + dealer.face * (dealer.w / 2 - 2.2), dealer.z - dealer.d * .3 + i * dealer.d * .3, 1.9, 4.6, dealer.y + 1.55, 'prop')
  }
  // Construction: hoarded lot, three deck slabs on columns, crane base.
  const con = lotOf('construction')
  if (con) {
    const x0 = con.x - con.w / 2, x1 = con.x + con.w / 2, z0 = con.z - con.d / 2, z1 = con.z + con.d / 2
    solidBox(city, (x0 + x1) / 2, z0, con.w, .18, con.y + 2.2)
    solidBox(city, (x0 + x1) / 2, z1, con.w, .18, con.y + 2.2)
    solidBox(city, x0, (z0 + z1) / 2, .18, con.d, con.y + 2.2)
    solidBox(city, x1, (z0 + z1) / 2, .18, con.d, con.y + 2.2)
    for (let lvl = 0; lvl < 3; lvl++)
      solidBox(city, con.x, con.z, con.w - 5, con.d - 5, con.y + 3.4 * (lvl + 1), 'wall', con.y + 3.4 * lvl)
    solidBox(city, x0 + 3.4, z0 + 3.4, 1.6, 1.6, con.y + 11, 'bollard')
  }
  // Open parking lot: stall poses for the traffic spawner, painted in render.
  const park = lotOf('parking')
  if (park) {
    for (const dz of [-park.d * .27, park.d * .27]) for (let i = 0; i < 8; i++) {
      const x = park.x - park.w * .38 + i * (park.w * .76 / 7)
      layouts.parkingCars.push({ x, z: park.z + dz, h: dz < 0 ? 0 : Math.PI })
    }
  }
  // Port: crane legs, container stacks, scale house.
  for (const c of portCranes) {
    const gy = groundAt(c.x, c.z)
    for (const dx of [-4.2, 4.2]) for (const dz of [-5, 5])
      solidBox(city, c.x + dx, c.z + dz, .8, .8, gy + 26, 'wall')
    solidBox(city, c.x, c.z, 2.2, 2.2, gy + 4, 'prop')
  }
  for (const s of containerStacks) solidBox(city, s.x, s.z, s.w, s.d, groundAt(s.x, s.z) + s.y + s.h)
  solidBox(city, 1036, 362, 8, 6, groundAt(1036, 362) + 3.4)
  // Boardwalk food trucks and kiosks.
  for (const t of foodTrucks) solidBox(city, t.x, t.z, 2.4, 7.2, groundAt(t.x, t.z) + 3.1)
  for (const k of kiosks) solidBox(city, k.x, k.z, 3.2, 4.4, groundAt(k.x, k.z) + 3)
  // Billboard and gantry posts.
  for (const b of billboards) solidBox(city, b.x, b.z, .7, .7, groundAt(b.x, b.z) + b.base + b.h, 'bollard')
  for (const g of gantries) {
    // Posts stand just outside the carriageway on both sides.
    const along = g.yaw === 0 ? 1 : 0
    for (const dir of [-1, 1]) {
      const x = along ? g.x + dir * (HALF + 1.6) : g.x
      const z = along ? g.z : g.z + dir * (HALF + 1.6)
      solidBox(city, x, z, .55, .55, groundAt(x, z) + 6.4, 'bollard')
    }
  }
  // Speed-limit signs along the arterials, both directions.
  for (const r of city.roads.roads) {
    if (r.cls !== 0 || r.bridge) continue
    const fx = Math.sin(r.h), fz = -Math.cos(r.h), rx = Math.cos(r.h), rz = Math.sin(r.h)
    for (let s = 60; s < r.len - 40; s += 150) {
      for (const dir of [-1, 1]) {
        const along = dir === 1 ? s : r.len - s
        const x = r.x + fx * (along - r.len / 2) + rx * dir * (HALF + 1.1)
        const z = r.z + fz * (along - r.len / 2) + rz * dir * (HALF + 1.1)
        layouts.speedSigns.push({ x, z, yaw: Math.atan2(fx * dir, -fz * dir), kind: r.cls === 0 ? 0 : 1 })
        solidBox(city, x, z, .14, .14, groundAt(x, z) + 2.7, 'bollard')
      }
    }
  }
  // Bus shelters at every Vesper Line stop kerb.
  for (const stop of stops) {
    const x = stop.curb.x, z = stop.curb.z
    layouts.shelters.push({ x, z, yaw: stop.h })
    solidBox(city, x, z, .16, 3.4, groundAt(x, z) + 2.5, 'bollard')
  }
  // Rail crossing crossbucks where the north-shore line meets each avenue.
  for (const ax of AVES) {
    for (const dir of [-1, 1]) {
      const x = ax + dir * (HALF + 2.2)
      solidBox(city, x, TRACK_Z - 3.2, .14, .14, groundAt(x, TRACK_Z - 3.2) + 4.2, 'bollard')
    }
  }
}
