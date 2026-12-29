import * as T from 'three'
import {clamp,smooth} from '../core/math'
import {accessLayout} from '../sim/access'
import {seat} from '../sim/seat'
import type {Vehicle} from '../sim/vehicle'
import {hornReach,steeringColumn} from './driver-pose'
import {wrapCenter} from './hands'

/** Seconds for the palm to cross from the rim to the hub and back. */
const strikeTime=.14,returnTime=.24
/** The horn pad face sits this far along the column from the hub centre. */
const padDepth=.036
/** How far the pad gives under the heel of the palm. Kept shallow so the
 * palm rests on the pad instead of punching through the hub. */
const pressDepth=.005

const hub={x:0,y:0,z:0,tilt:0}
const palm=new T.Vector3(),pad=new T.Vector3()
const back=new T.Vector3(),wrist=new T.Vector3(),spread=new T.Vector3()

type Mode='idle'|'strike'|'hold'|'return'
const state={car:null as Vehicle|null,weight:0,mode:'idle' as Mode,last:-1}

/**
 * Drive the right hand to the centre of the wheel when the horn sounds. A tap
 * still completes the strike before the hand returns; holding keeps the palm
 * pressed into the pad. The pad is rebuilt in cabin space every frame so the
 * column tilt, seat position and shoulder lean all move the target together.
 */
export function aimHornHand(c:Vehicle,honk:boolean,time:number){
  if(state.car!==c){state.car=c;state.weight=0;state.mode='idle';state.last=time}
  const dt=clamp(time-state.last,0,.05)
  state.last=time
  if(honk&&(state.mode==='idle'||state.mode==='return'))state.mode='strike'
  else if(!honk&&state.mode==='hold')state.mode='return'
  if(state.mode==='strike'){
    state.weight=clamp(state.weight+dt/strikeTime,0,1)
    if(state.weight>=1)state.mode=honk?'hold':'return'
  }else if(state.mode==='return'){
    state.weight=clamp(state.weight-dt/returnTime,0,1)
    if(state.weight<=0)state.mode='idle'
  }
  const w=state.weight
  if(w<=.0005){
    hornReach.weight=0;hornReach.car=null;return
  }
  const l=accessLayout(c.kind)
  const col=steeringColumn(c.kind,l,seat,hub)
  const sn=Math.sin(col.tilt),cs=Math.cos(col.tilt)
  // The column's +Z axis after rake, pointing at the driver.
  back.set(0,-sn,cs)
  const press=pressDepth*smooth(.78,1,w)
  const d=padDepth-press
  pad.set(col.x+back.x*d,col.y+back.y*d,col.z+back.z*d)
  // The palm control point is one palm thickness off the pad face, so the
  // surface touches the horn instead of the wrist joint.
  const cw=wrapCenter.horn
  palm.set(pad.x-back.x*cw.x,pad.y-back.y*cw.x,pad.z-back.z*cw.x)
  // The wrist deviates the way a real honk does: the forearm comes in from
  // the right and the hand bends up across the pad so the fingers run toward
  // the rim top. Squaring the wrist to the forearm instead would lay the
  // hand flat sideways over the spokes.
  wrist.set(.5,-.86*cs,-.86*sn).normalize()
  spread.crossVectors(back,wrist).normalize()
  hornReach.car=c
  hornReach.side=1
  hornReach.weight=w
  hornReach.pose='horn'
  hornReach.x=palm.x-wrist.x*cw.y
  hornReach.y=palm.y-wrist.y*cw.y
  hornReach.z=palm.z-wrist.z*cw.y
  hornReach.ux=wrist.x;hornReach.uy=wrist.y;hornReach.uz=wrist.z
  hornReach.bx=spread.x;hornReach.by=spread.y;hornReach.bz=spread.z
}

export function clearHornHand(){
  hornReach.weight=0;hornReach.car=null
  state.car=null;state.weight=0;state.mode='idle';state.last=-1
}
