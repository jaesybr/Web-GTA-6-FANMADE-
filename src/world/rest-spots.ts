import { Random } from '../core/math'
import type { City } from './city'
import { shops } from './shops'

export type RestMode = 'lie' | 'bench' | 'wall'
export interface RestSpot { x: number; z: number; h: number; mode: RestMode }

/** Places a person with nowhere to be can bed down for a while: park and
 * pavement benches, and the sheltered wall beside shop doorways (lying along
 * the wall, or sitting up against it facing the street). Shared by the
 * crowd sim, which walks people to these spots, and the terrain pass, which
 * leaves their bedrolls and bags behind. Heading follows the crowd
 * convention: forward is (sin h, -cos h). */
export function restSpots(city: City): RestSpot[] {
  const spots: RestSpot[] = [], r = new Random(7331)
  for (const p of city.furniture.props)
    if (p.kind === 'bench') spots.push({ x: p.x, z: p.z, h: p.h, mode: 'bench' })
  for (const s of shops) {
    for (const side of [-1, 1]) {
      const z = s.doorZ + side * (2.3 + r.range(0, 2.4))
      if (Math.abs(z - s.z) > s.d / 2 - 1.2) continue
      const lie = r.chance(.55)
      spots.push({
        x: s.x + s.face * (s.w / 2 + .55), z,
        h: lie ? (side > 0 ? Math.PI : 0) : (s.face > 0 ? Math.PI / 2 : -Math.PI / 2),
        mode: lie ? 'lie' : 'wall',
      })
    }
  }
  return spots
}
