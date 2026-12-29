import { abs, along, bearing, clamp, dist, distSq, mix, nearestOn, PI, project, translate } from '../core/math'
import type { Point, Rect } from '../core/math'
import {onPier} from './pier'
import { Grid } from './spatial'

// Two islands linked only at causeways. The avenue/street spacing is the city
// plan: tight blocks on the beachfront and the east downtown, long villa and
// dock blocks at the edges. Three diagonal avenues cut corner to corner
// through park blocks (see StreetGraph) so the map is not one flat mesh.
export const AVES = [0, 90, 188, 296, 393, 584, 672, 780, 896, 1028]
export const STS = [-548, -430, -322, -204, -90, 37, 161, 270, 376, 484, 612]
export const EAST = 5
export const BRIDGES = [1, 3, 5, 7, 9]
const avenueNames = ['Lungomare','Palmera Avenue','Bastion Avenue','Vista Boulevard','Harbour Quay','Canal Bank','Canyon Avenue','Meridian Avenue','Ironworks Road','Heights Parkway']
const streetNames = ['Cliff Road','North Causeway','Kestrel Street','Lantern Boulevard','Gallery Way','Vesper Causeway','Theatre Street','Regent Street','Registry Road','Race Bridge','Dock Road']

/** Junction elevations (road surface, metres) by avenue i then street j.
 * The beach, the Canyon District floor and the south port stay level; the
 * north shore climbs from Kestrel Point across the Race bridges and up The
 * Heights, where Lantern Boulevard and the northern Ironworks streets run at
 * real 5–9% grades. Every sloped surface in the game samples this one table
 * (bilinearly, see terrainHeight), so roads, kerbs, buildings, trees and
 * tyres all agree on where the ground is. */
export const NODE_Y: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [.8, .8, .6, 0, 0, 0, 0, 0, 0, 0, 0],
  [1.6, 2.2, 1.4, 0, 0, 0, 0, 0, 0, 0, 0],
  [3.2, 4.4, 2.6, .8, 0, 0, 0, 0, 0, 0, 0],
  [4.4, 3.6, 1.8, .4, 0, 0, 0, 0, 0, 0, 0],
  [2, 2, 1, .2, 0, 0, 0, 0, 0, 0, 0],
  [3, 4, 2.2, 1, 0, 0, 0, 0, 0, 0, 0],
  [7, 10, 5, 1.2, 0, 0, 0, .4, 0, 0, 0],
  [17, 20, 14, 7.5, 3.5, 2.2, 0, 0, .3, 0, 0],
  [23, 26, 18, 10.5, 5.5, 3.6, 0, 0, .3, 0, 0],
]
/** Bilinear ground height of the road datum at any point. Outside the node
 * grid the edge row/column is held, so shore slabs run level with their
 * nearest junction line instead of extrapolating a hill into the sea. */
export function terrainHeight(x: number, z: number) {
  let i = 0
  while (i < AVES.length - 2 && x > AVES[i + 1]) i++
  let j = 0
  while (j < STS.length - 2 && z > STS[j + 1]) j++
  const tx = clamp((x - AVES[i]) / (AVES[i + 1] - AVES[i]))
  const tz = clamp((z - STS[j]) / (STS[j + 1] - STS[j]))
  const a = NODE_Y[i][j], b = NODE_Y[i + 1][j], c = NODE_Y[i][j + 1], d = NODE_Y[i + 1][j + 1]
  return mix(mix(a, b, tx), mix(c, d, tx), tz)
}
export const HALF = 8
// Metres from the centre of a signalised intersection. The transverse
// stripes straddle the curb line. Leave a clear strip before the stop bar.
export const crossing = {
  center: HALF, width: 1.72, bar: HALF + 1.12, thickness: .30,
  queue: HALF + 4, clearance: .31, exit: 19,
} as const
export const LANE = 2.55
export const PARK = 6.35
export const START = { x: LANE, z: 120, h: 0 }
export interface Junction extends Point {
  id: number
  i: number
  j: number
  /** Road-surface elevation from NODE_Y. */
  y: number
  roads: Road[]
  signal: boolean
}
export interface Road extends Rect {
  id: number
  a: Junction
  b: Junction
  h: number
  len: number
  name: string
  bridge: boolean
  vertical: boolean
  /** 0 arterial / causeway / diagonal, 1 secondary, 2 local lane. */
  cls: number
}
export interface StreetPosition extends Point { road: Road; t: number; distance: number }

export function other(r: Road, from: Junction) { return r.a === from ? r.b : r.a }
/** Causeway, boulevard or lane. The street grid is uniform; anything drawing
 * it has to grade it or the whole map reads as one flat mesh. */
export function roadClass(r: Road) { return r.cls }
export function lanePose(r: Road, reverse: boolean, s: number, side = LANE) {
  const h = reverse ? r.h + PI : r.h
  return { ...translate(reverse ? r.b : r.a, h, s, side), h }
}
export function signal(j: Junction, vertical: boolean, time: number) {
  if (!j.signal) return 'green'
  const phase = (time + j.i * 3 + j.j * 5 + (vertical ? 0 : 12)) % 24
  return phase < 9.5 ? 'green' : phase < 11 ? 'amber' : 'red'
}
/** A walker's own interval, not the traffic beside it. People cross a street
 * while that street is held at red: steady WALK, then a flashing clearance
 * count before the vehicles are released again. */
export function pedSignal(j: Junction, vertical: boolean, time: number) {
  if (!j.signal) return 'stop'
  const phase = (time + j.i * 3 + j.j * 5 + (vertical ? 0 : 12)) % 24
  if (phase >= 11.4 && phase < 19.2) return 'walk'
  if (phase >= 19.2 || phase < .8) return 'flash'
  return 'stop'
}

export class StreetGraph {
  roads: Road[] = []
  nodes: Junction[] = []
  grid = new Grid<Road>(64)
  constructor() {
    for (let i = 0; i < AVES.length; i++) for (let j = 0; j < STS.length; j++) {
      const cross = i > 0 && i < AVES.length - 1 && j > 0 && j < STS.length - 1 && (i !== EAST - 1 && i !== EAST || BRIDGES.includes(j))
      const signal = j === 5 || cross && (i === 2 || i === 7 || BRIDGES.includes(j) || (i + j) % 3 === 0)
      const node: Junction = { id: this.nodes.length, i, j, x: AVES[i], z: STS[j], y: NODE_Y[i][j], roads: [], signal }
      this.nodes.push(node)
      if (i && (i !== EAST || BRIDGES.includes(j))) this.link(this.get(i - 1, j), node, streetNames[j], i === EAST)
      if (j) this.link(this.get(i, j - 1), node, avenueNames[i], false)
    }
    // Diagonal avenues, junction to junction. Each segment crosses exactly one
    // block, and every crossed block is a park in city.ts, so the diagonal
    // reads as a boulevard through green space instead of clipping houses.
    const diagonals: [number, number, number, number, string][] = [
      [0, 9, 1, 8, 'Lantern Diagonal'], [1, 8, 2, 7, 'Lantern Diagonal'],
      [2, 7, 3, 6, 'Lantern Diagonal'], [3, 6, 4, 5, 'Lantern Diagonal'],
      [9, 1, 8, 2, 'Furnace Diagonal'], [8, 2, 7, 3, 'Furnace Diagonal'], [7, 3, 6, 4, 'Furnace Diagonal'],
      [5, 7, 6, 8, 'Dockside Diagonal'], [6, 8, 7, 9, 'Dockside Diagonal'], [7, 9, 8, 10, 'Dockside Diagonal'],
    ]
    for (const [i1, j1, i2, j2, name] of diagonals) {
      this.link(this.get(i1, j1), this.get(i2, j2), name, false, 0)
      this.get(i1, j1).signal = true
      this.get(i2, j2).signal = true
    }
  }
  get(i: number, j: number) { return this.nodes[i * STS.length + j] }
  private link(a: Junction, b: Junction, name: string, bridge: boolean, cls?: number) {
    // Perimeter avenues, the Sol axis and every causeway carry the arterials;
    // Vista/Helix and the bridge streets are secondaries, the rest are lanes.
    cls ??= bridge ? 0 : a.x === b.x
      ? a.i === 0 || a.i === AVES.length - 1 ? 0 : a.i === 3 || a.i === 7 ? 1 : 2
      : a.j === 5 ? 0 : a.j === 1 || a.j === 3 || a.j === 9 ? 1 : 2
    const road: Road = {
      id: this.roads.length, a, b, h: bearing(a, b), name, len: dist(a, b),
      w: abs(a.x - b.x) + 2 * HALF, d: abs(a.z - b.z) + 2 * HALF,
      x: (a.x + b.x) * .5, z: (a.z + b.z) * .5, bridge, vertical: a.x === b.x, cls,
    }
    a.roads.push(road)
    b.roads.push(road)
    this.roads.push(road)
    this.grid.add(road)
  }
  nearest(p: Point): StreetPosition {
    let best = Infinity, road = this.roads[0], t = 0
    for (const r of this.roads) {
      const tt = project(r.a, r.b, p), q = along(r.a, r.b, tt), d = distSq(p, q)
      if (d < best) { best = d; road = r; t = tt }
    }
    return { ...along(road.a, road.b, t), distance: Math.sqrt(best), road, t }
  }
  /** True carriageway test: within HALF of the centreline segment, or inside
   * the square of either junction it ends at. Diagonal avenues make the old
   * bounding-box test unusable. */
  roadAt(p: Point, extra = 0) {
    const reach = HALF + extra
    for (const r of this.grid.at(p)) {
      if (abs(r.a.x - p.x) <= reach && abs(r.a.z - p.z) <= reach) return r
      if (abs(r.b.x - p.x) <= reach && abs(r.b.z - p.z) <= reach) return r
      const t = project(r.a, r.b, p)
      if (distSq(p, along(r.a, r.b, t)) <= reach * reach) return r
    }
  }
  /** Dijkstra with two temporary nodes at the points projected onto their streets. */
  path(from: Point, to: Point): Point[] {
    const s = this.nearest(from), t = this.nearest(to)
    const points: Point[] = [{ x: from.x, z: from.z }, {x:s.x,z:s.z}]
    if (s.road !== t.road) {
      const score = new Float64Array(this.nodes.length).fill(Infinity)
      const parent = new Int32Array(this.nodes.length).fill(-1)
      const open = new Set([s.road.a, s.road.b])
      for (const n of open) score[n.id] = dist(n, s)
      let best = Infinity, end = -1
      while (open.size) {
        let top: Junction | undefined
        for (const n of open) if (!top || score[n.id] < score[top.id]) top = n
        if (!top || score[top.id] >= best) break
        open.delete(top)
        if (top === t.road.a || top === t.road.b) {
          const result = score[top.id] + dist(top, t)
          if (result < best) { best = result; end = top.id }
        }
        for (const r of top.roads) {
          const n = other(r, top), cost = score[top.id] + r.len
          if (cost >= score[n.id]) continue
          score[n.id] = cost
          parent[n.id] = top.id
          open.add(n)
        }
      }
      const ps: Point[] = []
      while (end >= 0) {
        const n = this.nodes[end]
        ps.push({x:n.x,z:n.z})
        end = parent[end]
      }
      points.push(...ps.reverse())
    }
    points.push({x:t.x,z:t.z}, {x:to.x,z:to.z})
    return points.filter((p, i) => i === points.length - 1 || distSq(p, points[i + 1]) > .025)
  }
}
export function pathLength(points: Point[]) {
  let length = 0
  for (let i = 1; i < points.length; i++) length += dist(points[i - 1], points[i])
  return length
}
export function pathPoint(points: Point[], metres: number) {
  for (let i = 1; i < points.length; i++) {
    const span = dist(points[i-1], points[i])
    if (metres < span) return along(points[i-1], points[i], clamp(metres / span))
    metres -= span
  }
  return points[points.length - 1]
}
export function remainingRoute(points: Point[], p: Point) {
  if (points.length < 2) return { distance: points.length ? dist(p, points[0]) : Infinity, points }
  let nearest = Infinity, index = 1, q = points[0]
  for (let i = 1; i < points.length; i++) {
    const hit = nearestOn(points[i-1], points[i], p)
    if (distSq(p, hit) < nearest) { nearest = distSq(p, hit); index = i; q = hit }
  }
  return {distance: Math.sqrt(nearest), points: [q,...points.slice(index)]}
}
export const WEST_SHORE = -79
export const NORTH_SHORE = STS[0] - 43
export const SOUTH_SHORE = STS.at(-1)! + 48
export const CHANNEL_W = AVES[EAST - 1] + 24
export const CHANNEL_E = AVES[EAST] - 24
export const EAST_SHORE = AVES.at(-1)! + 42
export function inCanal(p: Point) { return p.x > CHANNEL_W && p.x < CHANNEL_E }
export function onBridge(p: Point, margin = 0) {
  return inCanal(p) && BRIDGES.some(j => abs(p.z - STS[j]) < HALF + 2 + margin)
}
export function openWater(p: Point) {
  return (p.x < WEST_SHORE && !onPier(p)) || p.x > EAST_SHORE || p.z < NORTH_SHORE || p.z > SOUTH_SHORE || inCanal(p) && !onBridge(p)
}
export function district(p: Point) {
  if (onPier(p)) return 'Lume Pier'
  if (p.x < -26) return 'Lume Beach'
  if (inCanal(p)) return 'The Race'
  if (p.x < CHANNEL_W) {
    if (p.z < -322) return 'Kestrel Point'
    if (p.z > 376) return 'Gull’s End'
    if (p.x < 91) return 'Cala Lume'
    return p.x < 270 ? 'Palmera' : 'Harbour Quay'
  }
  if (p.z > 270) return 'Porto Lume'
  if (p.z < -204) return 'The Heights'
  return p.x > 896 ? 'Ironworks' : 'Canyon District'
}
