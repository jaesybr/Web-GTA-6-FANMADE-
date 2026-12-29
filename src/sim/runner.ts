import {approach,clamp,cos,damp,dampAngle,hypot,max,min,sin} from '../core/math'
import type {Solid} from '../world/spatial'
import {circleVsSolid} from '../world/spatial'
import {openWater} from '../world/roads'
import {seabedHeight,waterHeight} from '../world/tides'
import {footbridgeY} from '../world/footbridge'
import type {Game,Input} from './game'
import {carHit} from './vehicle'

export type Runner=Pick<Game,'city'|'hero'|'gait'|'traversal'|'autos'|'time'|'rain'|'cue'>
export type Motion=Pick<Input,'sprint'|'jump'|'jumpHeld'|'gas'|'brake'|'steer'|'camera'|'aim'>

/** Shared fixed-step movement for a human player and an autonomous opponent.
 * The caller owns the contact scratch space and handles jobs and interactions. */
export function moveRunner(actor:Runner,i:Motion,dt:number,nearby:Solid[],boost=false) {
  const h=actor.hero
  const forward=i.gas-i.brake, strafe=i.steer
  const amp=min(1,hypot(forward,strafe))
  // Stroke surge: each arm cycle kicks the swimmer forward in a pulse
  // (h.stride is the swim phase while swimming), easing off between pulls.
  const surge=h.swimming?1+.15*sin(h.stride*2-.7):1
  // Aiming separates where the character looks from where they step: the
  // shoulders stay squared to the camera while WASD strafes and backpedals.
  const aiming=!!i.aim&&!h.swimming
  const speed=h.swimming?(i.sprint?3.7:2)*surge:aiming?2.35:i.sprint?boost?9.1:7.65:3.75
  const target=i.camera+Math.atan2(strafe,forward)
  if(actor.traversal.move(actor,i,amp>.03?target:h.h,dt))return
  if(amp>.03) h.h=dampAngle(h.h,aiming?i.camera:target,aiming?22:15,dt)
  else if(aiming)h.h=dampAngle(h.h,i.camera,22,dt)
  h.speed=approach(h.speed,amp*speed,dt*(h.grounded || h.swimming?(aiming?27:20):8))
  const dir=amp>.03 ? target : h.h
  h.x+=sin(dir)*h.speed*dt
  h.z-=cos(dir)*h.speed*dt
  actor.city.bound(h)
  if (i.jump && h.grounded && !h.swimming) {
    h.grounded=false; h.vy=5.95; actor.cue('hop')
  }
  const before=h.swimming
  // Wading down a shore apron is still walking: swimming starts where the
  // water reaches the chest over the real bed, not at the shore line.
  h.swimming=openWater(h)&&waterHeight(h,actor.time,actor.rain)-seabedHeight(h)>1.02
  if (h.swimming&&!before) { actor.cue('splash'); h.vy=min(h.vy,-1.15) }
  let floor=actor.city.ground(h)
  for(const s of actor.city.grid.query(h.x,h.z,.8,.8,nearby)) {
    if(s.bottom!==undefined&&s.bottom>h.y+1.77)continue
    const hit=circleVsSolid(h,.336,s)
    if(!hit)continue
    if(h.y+.28>=s.top){
      if(circleVsSolid(h,.146,s))floor=max(floor,s.top)
      continue
    }
    h.x+=hit.nx*hit.depth;h.z+=hit.nz*hit.depth
  }
  for(const c of actor.autos) {
    const hit=carHit(c,h,.34)
    if (!hit) continue
    if(h.y+.28>=c.y+c.model.height) floor=max(floor,c.y+c.model.height)
    else {h.x+=hit.nx*hit.depth;h.z+=hit.nz*hit.depth}
  }
  if (h.swimming) {
    // Spring buoyancy against the live wave surface: entries plunge and
    // overshoot, then the swimmer rides each wave crest and trough.
    // Holding jump dives under; releasing lets buoyancy bring you back up.
    h.dive=damp(h.dive??0,(i.jumpHeld??i.jump)?-1.7:0,3.2,dt)
    const wh=waterHeight(h,actor.time,actor.rain)
    const targetY=wh-1.15+(h.dive??0)
    h.vy+=((targetY-h.y)*26-h.vy*9.5)*dt
    h.y+=h.vy*dt
    h.grounded=false
    // Wave slope pushes a surface swimmer sideways/down-wave; submerged
    // bodies are sheltered from it.
    if((h.dive??0)>-.4){
      const gx=(waterHeight({x:h.x+2.5,z:h.z},actor.time,actor.rain)-waterHeight({x:h.x-2.5,z:h.z},actor.time,actor.rain))/5
      const gz=(waterHeight({x:h.x,z:h.z+2.5},actor.time,actor.rain)-waterHeight({x:h.x,z:h.z-2.5},actor.time,actor.rain))/5
      h.x+=gx*dt*1.6; h.z+=gz*dt*1.6
    }
    if(h.y+1.42<wh-.04){
      h.breath=(h.breath??14)-dt
      if(h.breath<0) h.health=Math.max(0,h.health-dt*8)
    } else h.breath=Math.min(14,(h.breath??14)+dt*3)
  } else {
    h.dive=damp(h.dive??0,0,6,dt)
    if(before&&h.y<floor) h.y=approach(h.y,floor,dt*1.5)
    else if(h.grounded && h.y<floor+.24) h.y=floor
    h.vy-=15.6*dt
    h.y+=h.vy*dt
    if(h.y<=floor) {h.y=floor;h.vy=0;h.grounded=true}
    else h.grounded=false
  }
  // Clothing saturation: rain soaks through in ~20 s, swimming saturates
  // at once, wading in the shallows only gets the legs, and everything
  // dries slowly (twice as fast under cover).
  {
    const sheltered=actor.city.buildingAt(h)!==undefined||footbridgeY(h)!==undefined
    let wet=h.wet??0
    if(h.swimming) wet+=dt*1.4
    else if(sheltered) wet-=dt*.02
    else if(actor.rain>0) wet+=dt*.05*actor.rain
    else wet-=dt*.008
    if(!h.swimming&&waterHeight(h,actor.time,actor.rain)>h.y+.28) wet+=dt*.7
    h.wet=clamp(wet,0,1)
  }
}
