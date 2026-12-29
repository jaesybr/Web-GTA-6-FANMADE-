import { abs, clamp, max, min } from '../core/math'
import type { Point, Pose } from '../core/math'
import { LANE, PARK, lanePose, openWater } from './roads'
import type { Road, StreetGraph } from './roads'

/** Division coverage across both islands. Every site sits mid-block on a
 * mapped avenue, and no two share a causeway, so severing one crossing
 * cannot starve the rest of the city of units. `number` is the CAD
 * designator prefix; individual cars take a letter from the alphabet.
 * `cars` is the division's standing street presence: two cruisers parked on
 * the frontage as the reserve pool, and one beat car on each carriageway. */
export interface PrecinctSite extends Point {
  key: string
  name: string
  number: number
  cars: number
}

export const precinctSites: PrecinctSite[] = [
  { key: 'central', name: 'Central Division', number: 21, cars: 4, x: 188, z: -36 },
  { key: 'north', name: 'Kestrel Point Precinct', number: 33, cars: 4, x: 90, z: -475 },
  { key: 'beach', name: 'Cala Lume Station', number: 41, cars: 4, x: 0, z: 323 },
  { key: 'foundry', name: 'Ironworks Division', number: 52, cars: 4, x: 896, z: 99 },
  { key: 'port', name: 'Porto Lume Station', number: 64, cars: 4, x: 672, z: 430 },
  { key: 'highland', name: 'The Heights Precinct', number: 71, cars: 4, x: 672, z: -264 },
]

export const alphabet = ['Adam', 'Easy', 'Tenor', 'Little', 'Roger', 'King', 'William', 'X-ray']

export interface Precinct extends Point {
  key: string
  name: string
  number: number
  road: Road
  /** Cars this division is meant to keep on the street, kerb reserves and beat
   * cars together. Re-staging stops here so a busy shift cannot inflate the
   * city's patrol count. */
  cars: number
  /** Frontage on the moving lane, one per direction of travel. */
  egress: [Pose, Pose]
  /** Kerb slots on both sides, nearest the station first. */
  stalls: Pose[]
  span: number
}

const slotSpacing = 6.4

/** Project each site onto its street and lay out a kerb row in front of it.
 * Lane poses stay inside the segment so no cruiser ends up in the junction. */
export function installPrecincts(roads: StreetGraph): Precinct[] {
  const out: Precinct[] = []
  for (const site of precinctSites) {
    const { road, t } = roads.nearest(site)
    const s = clamp(t * road.len, 14, max(14, road.len - 14))
    const stalls: Pose[] = []
    for (const reverse of [false, true]) {
      for (const step of [0, 1, -1, 2]) {
        const at = s + step * slotSpacing
        if (at < 12 || at > road.len - 12) continue
        const pose = lanePose(road, reverse, at, PARK)
        if (openWater(pose)) continue
        stalls.push(pose)
      }
    }
    const egress: [Pose, Pose] = [lanePose(road, false, s, LANE), lanePose(road, true, s, LANE)]
    out.push({
      key: site.key, name: site.name, number: site.number, road,
      cars: site.cars, x: site.x, z: site.z, egress, stalls, span: min(road.len * .5, 34),
    })
  }
  return out
}

/** A reported position with no street within reach cannot be answered by
 * car. Used to keep cruisers out of the channel and off the pier apron. */
export function servable(roads: StreetGraph, p: Point) {
  const near = roads.nearest(p)
  return !openWater(p) && abs(near.distance) < 78
}
