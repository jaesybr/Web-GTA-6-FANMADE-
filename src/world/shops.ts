import {floor,max,min,Random,round} from '../core/math'
import type {Building,City} from './city'
import {faceBasis,masses} from './districts'
import {orlaId} from './orla'
import {terrainHeight} from './roads'

/** A ground-floor store the player can actually walk into. The door sits on the
 * street facade at the same clock position the storefront trim draws; the room
 * behind it is carved from the building's own ground mass, so render, collision
 * and the animated leaves all share one floor plan. */
export interface Shop{
  id:number
  building:Building
  /** Ground mass, world-aligned: the shop occupies this footprint. */
  x:number;z:number;w:number;d:number
  face:1|-1
  /** World Z of the door centre and the width of the opening. */
  doorZ:number;opening:number
  /** Metres along the facade (local X) of the door centre, for the glass split. */
  door:number;span:number
  name:number;wall:number;awning:number;seed:number
  /** Ground-floor level on the slope (the building's y datum). */
  y:number
}
export const shops:Shop[] = []
export const shopOf = new Map<number,Shop>()
export const storeyCeiling = 4.32

/** The bay grid the storefront trim uses, without pulling render modules into
 * the world layer. Must stay identical to shopPlan in storefronts.ts. */
export function shopBay(b:Building,span:number){
  const width=span-1.48
  const bays=max(3,round(width/(b.style==='tower'?5.2:4.4)))
  const bay=width/bays
  const entrance=floor(bays/2)-(bays%2===0&&b.seed%2?1:0)
  const door=(entrance+.5-bays/2)*bay
  return {width,bays,bay,entrance,door}
}

function carve(city:City,b:Building){
  const levels=masses(b),m=levels[0]
  const base=b.y
  const old=city.solids.find(s=>s.type==='wall'&&s.deck&&s.bottom===undefined&&
    s.x===m.x&&s.z===m.z&&s.w===m.w&&s.d===m.d)
  if(!old||old.top-base<=storeyCeiling+.1)return
  city.removeSolid(old)
  // Ceiling first: it keeps the slab walkable from above and, being raised,
  // it never blocks a ground actor's free-space probe.
  city.solid({x:m.x,z:m.z,w:m.w,d:m.d,bottom:base+storeyCeiling,top:old.top,deck:true,type:'wall'})
  const {door}=shopBay(b,faceBasis(b,0,m).w)
  const opening=2.18
  const t=.26,xF=m.x+b.face*(m.w/2-t/2),depth=m.d-t
  const doorZ=m.z-b.face*door
  // Front wall as two leaves of masonry around the opening. The gap is exactly
  // the animated door width, so a car cannot follow the player through it.
  const z0=m.z-m.d/2,z1=doorZ-opening/2,z2=doorZ+opening/2,z3=m.z+m.d/2
  for(const [a,c] of [[z0,z1],[z2,z3]] as const){
    if(c-a<.3)continue
    city.solid({x:xF,z:(a+c)/2,w:t,d:c-a,top:base+storeyCeiling+.05,type:'wall'})
  }
  city.solid({x:xF,z:doorZ,w:t,d:opening,top:base+storeyCeiling,bottom:base+2.78,type:'wall'})
  // Flanks and back close the room to the lot line.
  city.solid({x:m.x,z:m.z-m.d/2+t/2,w:max(.4,m.w-t*2),d:t,top:base+storeyCeiling,type:'wall'})
  city.solid({x:m.x,z:m.z+m.d/2-t/2,w:max(.4,m.w-t*2),d:t,top:base+storeyCeiling,type:'wall'})
  city.solid({x:m.x-b.face*(m.w/2-t/2),z:m.z,w:t,d:m.d,top:base+storeyCeiling,type:'wall'})
  const r=new Random(b.seed+4817)
  const bay=m.w-t*2-1
  if(bay>2.6){
    // Gondola runs parallel to the flank walls, clear of the door aisle.
    for(const side of [-1,1])if(r.chance(.8)){
      city.solid({x:m.x-b.face*(bay/4+ (side<0?0:0)),z:m.z+side*min(depth*.24,bay*.24+r.range(-.3,.3)),
        w:bay*.72,d:1.16,top:base+r.range(1.62,2.12),type:'prop'})
    }
    city.solid({x:m.x-b.face*r.range(.1,.3),z:m.z+r.range(-depth*.1,depth*.1),
      w:min(3.4,bay*.5),d:1.02,top:base+1.34,type:'prop'})
  }
  // Cool case against the back wall and a stack of stock at the far corner.
  city.solid({x:m.x-b.face*(m.w/2-.85),z:m.z+depth*.16,w:1.24,d:min(depth*.5,m.d*.42),top:base+2.14,type:'prop'})
  for(const s of [[-1,1],[1,1],[-1,-1]] as const)if(r.chance(.55)){
    const size=r.range(.62,.94)
    city.solid({x:m.x-b.face*(m.w/2-1.1),z:m.z+s[0]*depth*.32*s[1],w:size,d:size,top:base+r.range(.7,1.28),type:'prop'})
  }
  const shop:Shop={
    id:b.id,building:b,x:m.x,z:m.z,w:m.w,d:m.d,face:b.face,
    doorZ,opening,door,span:faceBasis(b,0,m).w,
    name:b.sign,wall:b.wall,awning:b.awning,seed:b.seed,y:base,
  }
  shops.push(shop)
  shopOf.set(b.id,shop)
}

/** Choose the stores: street-facing retail fronts with a real ground plate,
 * spread across the blocks so no corner of town is more than a short walk
 * from an open door. */
export function installShops(city:City){
  const used=new Set<number>()
  for(const b of city.buildings){
    if(shops.length>=16)break
    if(b.id===orlaId)continue
    if(b.style!=='deco'&&b.style!=='brick'&&b.style!=='resort')continue
    // A level shop floor cannot sit in a lot the hill crosses by more than a
    // step: those fronts stay shuttered instead of letting the pavement
    // slice through the sales floor.
    const m=masses(b)[0]
    const hs=[terrainHeight(m.x-m.w/2,m.z-m.d/2),terrainHeight(m.x+m.w/2,m.z-m.d/2),
      terrainHeight(m.x-m.w/2,m.z+m.d/2),terrainHeight(m.x+m.w/2,m.z+m.d/2)]
    if(Math.max(...hs)-Math.min(...hs)>.9)continue
    if(b.storeys<2||used.has(b.block.i*16+b.block.j+(b.face===1?1:0)))continue
    const r=new Random(b.seed+8123)
    if(!r.chance(.42))continue
    used.add(b.block.i*16+b.block.j+(b.face===1?1:0))
    carve(city,b)
  }
}
