import {abs, clamp, hypot, max, mix} from '../core/math'
import type {Point} from '../core/math'
import {CHANNEL_E, CHANNEL_W, EAST_SHORE, NORTH_SHORE, SOUTH_SHORE, WEST_SHORE, inCanal, terrainHeight} from './roads'
import {SEA, sandHeight} from './sand'
import {CURB} from './city'

/** Sloped shore aprons. The flat promenades end at the shore line; from
 * there the ground falls away on one continuous grade — gentle at the lip,
 * flattening as it runs under the water — instead of the old kerb face
 * dropping straight into the sea. Every shore (east, north, south, and the
 * Race canal banks) shares the profile, and City.ground, the seabed and
 * the visible ribbon all sample it, so tyres, feet and triangles agree. */

/** Bed depth the apron settles to before the open sea floor takes over. */
export const SHORE_DEEP = SEA - 1.35
/** The dredged Race channel floor (see tides.seabedHeight). */
export const CANAL_DEEP = -2.9

/** Horizontal distance over which the apron falls edgeY -> deep, scaled to
 * the drop so a high bluff (the north-east plateau) runs out to sea as a
 * long scree instead of a cliff, and the low promenades stay a short ramp. */
export function shoreRun(edgeY: number, deep: number, grade: number, minRun: number, maxRun: number) {
  return clamp(max(edgeY - deep, .1) / grade, minRun, maxRun)
}

function descend(edgeY: number, d: number, deep: number, grade: number, minRun: number, maxRun: number) {
  const run = shoreRun(edgeY, deep, grade, minRun, maxRun)
  const t = clamp(d / run)
  // Mostly the smoothstep grade (flat at the lip and at the foot) with a
  // linear share so the mid-slope never steepens past ~1.35x the mean grade:
  // a car pitches over it, it does not launch off it.
  const e = mix(t, t * t * (3 - 2 * t), .68)
  return mix(edgeY, deep, e)
}

/** Distance outside the land rectangle and the height of the shore edge
 * nearest the point. Corners get a radial slope from the clamped corner. */
function outsideLand(p: Point) {
  const ex = clamp(p.x, WEST_SHORE, EAST_SHORE), ez = clamp(p.z, NORTH_SHORE, SOUTH_SHORE)
  const dx = p.x - ex, dz = p.z - ez
  return { d: hypot(dx, dz), edgeY: terrainHeight(ex, ez) + CURB }
}

/** Bed height where the land runs out into water: the apron outside the
 * east/north/south shore lines, the canal banks inside the Race, and the
 * continuation of the west beach sand. Undefined on dry land. */
export function shoreBed(p: Point): number | undefined {
  if (inCanal(p)) {
    const west = p.x - CHANNEL_W < CHANNEL_E - p.x
    const bx = west ? CHANNEL_W : CHANNEL_E
    const edgeY = terrainHeight(bx, clamp(p.z, NORTH_SHORE, SOUTH_SHORE)) + CURB
    return descend(edgeY, abs(p.x - bx), CANAL_DEEP, .2, 8, 34)
  }
  if (p.x < WEST_SHORE && p.z >= NORTH_SHORE && p.z <= SOUTH_SHORE) return sandHeight(p.x)
  const { d, edgeY } = outsideLand(p)
  if (d <= 0) return undefined
  const bed = descend(edgeY, d, SHORE_DEEP, .17, 13, 82)
  // Past the foot of the apron the sea floor keeps falling away gently.
  const run = shoreRun(edgeY, SHORE_DEEP, .17, 13, 82)
  return d > run ? SHORE_DEEP - clamp((d - run) * .045, 0, 4.6) : bed
}
