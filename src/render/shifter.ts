import * as T from 'three'
import {clamp,cos,sin,smooth} from '../core/math'
import {accessLayout} from '../sim/access'
import type {CarKind,Vehicle} from '../sim/vehicle'
import {seat} from '../sim/seat'
import {seatAnchor,shiftReach,shoulderAt} from './driver-pose'
import type {GripReach} from './driver-pose'
import {wrapCenter} from './hands'
import {tallBody} from './vehicle-shape'

/** Lever length above its ball pivot and the backwards lean at rest. */
export const knobReach=.104
export const knobLean=.010
const slots=[-.030,0,.030],rows=[-.038,.038]

export interface ShiftMount{level:number;selector:number;pivotX:number;pivotY:number;pivotZ:number}
const mounts:Partial<Record<CarKind,ShiftMount>>={}
export function shifterMount(kind:CarKind):ShiftMount{
  let m=mounts[kind]
  if(!m){
    const l=accessLayout(kind),big=tallBody(kind)
    const level=l.seatY+(big?.115:.099),selector=l.seatZ-.378
    m={level,selector,pivotX:0,pivotY:level+.024,pivotZ:selector-.006}
    mounts[kind]=m
  }
  return m
}

/** Gate offsets of the knob centre from the lever's rest line, metres. Reverse
 * shares the far-right gate, which no forward gear uses at a standstill. */
export function gearGate(gear:number,reverse:boolean,out:{x:number;z:number}){
  const g=clamp(reverse?6:gear,1,6)
  out.x=slots[Math.floor((g-1)/2)]
  out.z=rows[(g-1)%2]
  return out
}

const seatAt={x:0,y:0,z:0},shoulder=new T.Vector3()
const up=new T.Vector3(0,1,0),u=new T.Vector3(),xd=new T.Vector3(),b=new T.Vector3()

/** Lever angles and the knob centre in cabin space for a gate offset. */
export function knobAt(kind:CarKind,x:number,z:number,out:{x:number;y:number;z:number;rx:number;rz:number}){
  const m=shifterMount(kind)
  const a=-Math.asin(clamp(x/knobReach,-.5,.5)),e=Math.asin(clamp(z/knobReach,-.5,.5))
  const ca=cos(a),sa=sin(a),ce=cos(e),se=sin(e)
  const y1=knobReach*ce+knobLean*se
  out.rx=e;out.rz=a
  out.x=m.pivotX-y1*sa
  out.y=m.pivotY+y1*ca
  out.z=m.pivotZ+knobReach*se-knobLean*ce
  return out
}

/** The shift's own timing: hand leaves the rim, meets the knob, the lever is
 * walked through the gate, the hand lets go and returns. Seconds. */
export const shiftTiming={grab:.16,moveAt:.15,move:.14,releaseAt:.38,done:.62}
export function shiftWeight(t:number){
  return t<0?0:smooth(0,shiftTiming.grab,t)*(1-smooth(shiftTiming.releaseAt,shiftTiming.done,t))
}
export function shiftSlide(t:number){
  return smooth(shiftTiming.moveAt,shiftTiming.moveAt+shiftTiming.move,Math.max(0,t))
}

/** Point a hand at the knob from wherever the seat is set. The wrap offset is the
 * same one the knob pose was built around, so the palm cups the ball and the
 * fingers close round it instead of hovering beside it. */
export function aimKnobAt(out:GripReach & {car:Vehicle|null},c:Vehicle,weight:number,kx:number,ky:number,kz:number){
  if(weight<=.0005){out.weight=0;out.car=null;return}
  out.car=c;out.side=1;out.weight=weight;out.pose='knob'
  const at=seatAnchor(c.kind,undefined,seat,seatAt)
  shoulderAt(1,shoulder)
  u.set(at.x+shoulder.x-kx,at.y+shoulder.y-ky,at.z+shoulder.z-kz)
  if(u.lengthSq()<1e-8)u.set(0,1,0)
  u.normalize()
  // Back of the hand faces the roof: square it against the reach direction.
  xd.copy(up).addScaledVector(u,-u.y)
  if(xd.lengthSq()<1e-6)xd.set(0,0,1).addScaledVector(u,-u.z)
  xd.normalize()
  b.crossVectors(xd,u).normalize()
  const cw=wrapCenter.knob
  out.x=kx+xd.x*cw.x-u.x*cw.y
  out.y=ky+xd.y*cw.x-u.y*cw.y
  out.z=kz+xd.z*cw.x-u.z*cw.y
  out.ux=u.x;out.uy=u.y;out.uz=u.z
  out.bx=b.x;out.by=b.y;out.bz=b.z
}

export function aimShiftHand(c:Vehicle,weight:number,kx:number,ky:number,kz:number){
  aimKnobAt(shiftReach,c,weight,kx,ky,kz)
}

export function clearShiftHand(c:Vehicle){
  if(shiftReach.car===c){shiftReach.car=null;shiftReach.weight=0}
}
