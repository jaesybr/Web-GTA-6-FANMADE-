import { mix } from '../core/math'
import type { Point } from '../core/math'
import type { City } from './city'
import { CURB } from './city'
import { terrainHeight } from './roads'

/** The Vista footbridge: a truss span over Vista Boulevard at Registry Road
 * level, landing on the west pavement and turning south down the frontage,
 * and on the east pavement turning north. The ramps run in the clear strip
 * between the kerb line and the building fronts, so the deck, the ramps and
 * the ground solver share one plan. */
export const DECK_Y = 5.3
export const deckRect = { x: 296, z: 120, w: 25.8, d: 3.2 }
export const westRamp = { x0: 283.1, x1: 285.7, zTop: 118.4, zEnd: 100 }
export const eastRamp = { x0: 306.3, x1: 308.9, zTop: 121.6, zEnd: 140 }
export const piers = [{ x: 286.8, z: 120 }, { x: 305.2, z: 120 }]

export function footbridgeY(p: Point) {
  if (p.x >= deckRect.x - deckRect.w/2 && p.x <= deckRect.x + deckRect.w/2 &&
      p.z >= deckRect.z - deckRect.d/2 && p.z <= deckRect.z + deckRect.d/2) return DECK_Y
  if (p.x >= westRamp.x0 && p.x <= westRamp.x1 && p.z >= westRamp.zEnd && p.z <= westRamp.zTop)
    return mix(terrainHeight(p.x, p.z) + CURB, DECK_Y, (p.z - westRamp.zEnd) / (westRamp.zTop - westRamp.zEnd))
  if (p.x >= eastRamp.x0 && p.x <= eastRamp.x1 && p.z >= eastRamp.zTop && p.z <= eastRamp.zEnd)
    return mix(DECK_Y, terrainHeight(p.x, p.z) + CURB, (p.z - eastRamp.zTop) / (eastRamp.zEnd - eastRamp.zTop))
}

export function installFootbridge(city: City) {
  for (const pier of piers)
    city.solid({ ...pier, w: 1.15, d: 1.15, top: terrainHeight(pier.x, pier.z) + DECK_Y, type: 'wall' })
  city.solid({ ...deckRect, bottom: DECK_Y - .28, top: DECK_Y, type: 'wall', deck: true })
  for (const dir of [-1, 1])
    city.solid({ x: deckRect.x, z: deckRect.z + dir * (deckRect.d/2 - .09), w: deckRect.w, d: .18,
      bottom: DECK_Y, top: DECK_Y + 1.08, type: 'wall' })
}
