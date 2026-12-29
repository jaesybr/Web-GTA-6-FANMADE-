import {abs,clamp,max,min,sin,smooth} from '../core/math'
import type {Vehicle} from './vehicle'

/**
 * Bodywork a person can open: two doors, a bonnet and a boot.
 *
 * The access sequence in sim/access.ts has always swung a door while somebody is
 * climbing through it and closed it again the moment they are in, which is the right
 * answer for boarding and the wrong answer for a car parked on the street with its
 * door standing open. These channels are the permanent state: what the bodywork is
 * doing when nobody is mid-animation, integrated here rather than in the renderer so
 * a car around the corner streams its doors for the same few multiply-adds as one in
 * front of the camera.
 *
 * A body template only carries one door leaf, because the hinge is cut out of the
 * skin on the side that opens. Both channels are kept, and the renderer hangs the
 * leaf on whichever side is further out, so a car can stand with one door ajar.
 */
export const DOOR_L=0,DOOR_R=1,BONNET=2,BOOT=3
export const lidCount=4
/** What to call each panel when the player is standing in front of it. */
export const lidWords=['driver door','passenger door','bonnet','boot'] as const
/** Radians at the stop when nothing limits the panel. A door matches the widest swing
 * the boarding animation measures (8 x 0.145), a bonnet lifts to prop-rod height and a
 * boot lid stands well clear of the parcel shelf so the well can be seen and loaded. */
export const lidAngles=[1.16,1.16,.88,.86]
/** The panel name on its own, for a notification line. */
export const lidWord=(i:number):string=>lidWords[i]

/** How far a crash springs each panel off its catch. */
const jammed=[.68,.68,.5,.46]

export const intactLids=()=>new Float32Array(lidCount)
/** Where each panel's stop sits until something measures a tighter one. */
export const intactLimits=()=>Float32Array.from(lidAngles)
/** Hinge velocities in panel-travels per second, kept beside the bodywork rather
 * than in the save so a template never has to know about its own swing. */
const hingeMotion=new WeakMap<Vehicle,Float32Array>()

/** Reset for a repaired car and for a body handed back to the pool. */
export function resetLids(c:Vehicle){
  c.lids=intactLids()
  c.lidWant=intactLids()
  c.lidLimit=intactLimits()
  c.lidRev++
  hingeMotion.delete(c)
}

/**
 * Send a panel to its other stop.
 *
 * `limit` is the widest the panel can actually go, in radians: a door squared up to a
 * shopfront stops on the glass rather than through it, so the caller measures the swing
 * before asking. Returns 0 when refused, 1 opened, -1 shut, so the caller can say the
 * right word.
 */
export function toggleLid(c:Vehicle,i:number,open=!c.lidWant[i],limit=lidAngles[i]):number {
  // Nothing can be held against the slipstream, and nobody reaches past a moving car.
  if(abs(c.speed)>(i<=DOOR_R?7.7:11.6))return 0
  if(open)c.lidLimit[i]=min(lidAngles[i],limit)
  c.lidWant[i]=open?1:0
  c.lidRev++
  return open?1:-1
}

/** Whether the panel is far enough open to look through or reach past. */
export const lidOpen=(c:Vehicle,i:number)=>c.lids[i]>.22

/**
 * Swing each panel toward its stop on its hinge.
 *
 * A door on a hinge is not a servo: it leaves the latch from rest, picks up, and has
 * to be brought back to a stop. A second-order spring per panel is the cheapest way to
 * get that whole arc: the heavy bonnet rebounds a touch when it reaches full lift, the
 * lighter doors settle more crisply, and closing is damper than opening so the latch
 * catches instead of bouncing the panel back off its catch. Air is the other half of
 * the picture — an ajar door at forty catches the stream and slaps, and a bonnet that
 * has not latched starts to drum long before it lifts, so the flutter grows with the
 * square of the speed and only once the panel is actually off its stop.
 */
export function swingLids(c:Vehicle,dt:number,time:number){
  const v=abs(c.speed)
  if(v>7.7&&(c.lidWant[DOOR_L]||c.lidWant[DOOR_R])){
    c.lidWant[DOOR_L]=c.lidWant[DOOR_R]=0
    c.lidRev++
  }
  if(v>11.6&&(c.lidWant[BONNET]||c.lidWant[BOOT])){
    c.lidWant[BONNET]=c.lidWant[BOOT]=0
    c.lidRev++
  }
  // A crumpled car holds its panels ajar: the catch is bent and nothing latches shut.
  const wreck=c.wreckedAt!==undefined
  const wind=smooth(1.2,16,v)
  let hinge=hingeMotion.get(c)
  if(!hinge){
    hinge=new Float32Array(lidCount)
    hingeMotion.set(c,hinge)
  }
  const steps=clamp(Math.ceil(dt/.017),1,10)
  const h=dt/steps
  for(let i=0;i<lidCount;i++){
    const door=i<=DOOR_R
    const want=wreck?max(c.lidWant[i],jammed[i]*(1-wind)):c.lidWant[i]
    const at=c.lids[i]
    const opening=want>at
    // Natural frequency of the panel on its hinge, and how much of a rebound it has.
    const omega=door?8.2:i===BONNET?6.1:6.8
    const zeta=opening?(door?.8:i===BONNET?.67:.73):.93
    const k=omega*omega
    const drag=2*zeta*omega
    const flutter=wind*wind*(door?.055:.02)
    let pos=at,vel=hinge[i]
    for(let n=0;n<steps;n++){
      const drum=pos>.04?flutter*sin(time*(door?7.3:11.9)+i*2.1):0
      vel+=(k*(want-pos)-drag*vel+drum)*h
      pos+=vel*h
      if(pos<-.006){pos=-.006;if(vel<0)vel=0}
      if(pos>1.045){pos=1.045;if(vel>0)vel*=-.16}
      // Once the catch has closed on a shut panel, leave it resting there instead
      // of integrating a microscopic spring tail for the rest of the session.
      if(want===0&&pos<.0012&&abs(vel)<.016){pos=0;vel=0}
    }
    if(pos!==at||vel!==0)c.lids[i]=clamp(pos,-.012,1.05)
    hinge[i]=vel
  }
}

/**
 * Which panel a person standing at (front, side) in car coordinates is reaching for.
 *
 * The nose and the tail get the lid channels, the flank gets the door on that side, and
 * standing broadside to the middle of the car is the boarding position rather than an
 * inspection one.
 */
export function nearestLid(front:number,side:number,halfLength:number,halfWidth:number):number {
  const along=abs(front),across=abs(side)
  if(across>halfWidth*2.6)return -1
  // Past the end of the door band the flank runs out and there is a panel to lift.
  if(along>halfLength*.52)return front<0?BONNET:BOOT
  return side<0?DOOR_L:DOOR_R
}

/**
 * What the prompt says about this panel.
 *
 * Boarding stays on its own key, so the line is only ever about the bodywork: the
 * player is deciding whether to look inside, not whether to drive off.
 */
export function lidHint(c:Vehicle,i:number):string {
  if(c.lidWant[i]>.5)return 'Close the '+lidWords[i]
  return (i===BONNET?'Lift the ':'Open the ')+lidWords[i]
}
