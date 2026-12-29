import * as T from 'three'
import {cos,mix,PI,sin,smooth,translate} from '../core/math'
import type {Game} from '../sim/game'
import type {VehicleAccess} from '../sim/access'
import {bodyHeight} from './car-model'
import {solve} from './rig'
import {driverLimb,reachWheel} from './driver-pose'
import type {Rig} from './rig'
import type {Hand} from './hands'

const world=new T.Vector3(),relative=new T.Vector3(),pole=new T.Vector3(),ctrl=new T.Vector3()
const bodyQ=new T.Quaternion(),chain=new T.Quaternion(),desired=new T.Quaternion()
const shoeE=new T.Euler(0,0,0,'YXZ')
type HandLimb=Rig['limbs'][number]&{hand:Hand}

/** Arm pose held from the last locomotion frame, so the switch from the walk
 * into the doorway blends over a few frames instead of popping. */
const armSnapshot=new WeakMap<Rig,{x:number;z:number;fx:number}[]>()

const duckOf=(kind:string)=>kind==='cabrio'?.14:kind==='coupe'?.40:kind==='supercar'?.44:
  kind==='gtcoupe'?.42:kind==='suv'||kind==='truck'||kind==='van'||kind==='lander'||kind==='evtruck'?.20:
  kind==='crossover'||kind==='evsuv'||kind==='luxsuv'?.24:kind==='trail'?.22:.32

/**
 * Climbing in, in the order it actually happens: turn back to the seat, brace a
 * hand, duck the head under the rail, sit down on the cushion edge, swing the
 * feet in over the sill, then settle upright with both hands coming to the rim.
 * The planted shoe keeps the heading it landed with (flat in world space, never
 * rolled by the torso's stoop); only a swinging foot toes out and points.
 * Returns each limb's door/seat hand weight so the caller can keep the fingers
 * curled on the handle instead of painting the rim grip over the top.
 */
export function entryPose(rig:Rig,g:Game,a:VehicleAccess) {
  const {body,head,limbs}=rig,c=a.car,l=a.layout
  const seat=a.seat,t=a.pose,side=a.side,h=g.hero
  const travelled=a.entering?t:1-t
  // A short initial lean as the body turns, then the duck under the rail while
  // the seat slide happens. Both are bumps: gone by the time the pelvis lands.
  const stoop=smooth(.02,.17,t)*(1-smooth(.26,.42,t))
  const duck=smooth(.14,.38,t)*(1-smooth(.58,.82,t))
  const bend=duckOf(c.kind)
  const pitchDrop=.16*stoop+bend*duck
  const flex=.055*stoop+.075*duck*(bend/.32)
  body.position.set(-side*(.045*stoop+.02*duck),mix(.932,l.seatY,seat)-flex,-.02*stoop+.01*duck)
  body.rotation.set(mix(-.033,-.074,seat)-pitchDrop,side*(.45*stoop+.15*duck),side*(.13*stoop-.05*duck))
  // The neck gives back about half the duck so the eyes stay on the seat and
  // the swinging foot instead of staring at the pavement.
  head.rotation.set(.055+.5*pitchDrop-.06*duck,-side*.40*a.turn+side*.48*stoop,side*.07*a.turn)
  body.updateWorldMatrix(true,false)
  body.getWorldQuaternion(bodyQ)
  const toBody=body.matrixWorld.clone().invert()

  // Snapshot the walking arms on the first entry frame and blend out of them.
  let snap=armSnapshot.get(rig)
  if(travelled<.03&&!snap){
    snap=limbs.map(q=>({x:q.arm.rotation.x,z:q.arm.rotation.z,fx:q.fore.rotation.x}))
    armSnapshot.set(rig,snap)
  }else if(travelled>.22&&snap)armSnapshot.delete(rig)
  const armBlend=snap?smooth(0,.18,travelled):1

  const held:number[]=[0,0]
  // Outward world direction of the entry flank (car-local +x, toward the door side).
  const outX=side*cos(c.h),outZ=side*sin(c.h)
  for(let i=0;i<limbs.length;i++){
    const limb=limbs[i] as HandLimb
    const {s,arm,fore,leg,shin,foot}=limb
    const outer=s===side
    // --- legs -------------------------------------------------------------
    const step=outer?smooth(.46,.74,t):smooth(.28,.60,t)
    const swingPhase=Math.sin(PI*clamp01(step))
    const startFixed=translate(a.standing,c.h,outer?-.061:.07,s*.116)
    const endPos=translate(c,c.h,.664-l.seatZ,l.seatX*a.slot+s*.132)
    // Blend the first frames out of wherever the gait actually left this foot.
    const gaitFoot=g.gait.feet[i]
    let sx=startFixed.x,sz=startFixed.z,sy=g.city.ground(startFixed)+.102
    if(travelled<.18&&gaitFoot){
      const dx=gaitFoot.x-startFixed.x,dz=gaitFoot.z-startFixed.z
      if(dx*dx+dz*dz<1.2){
        const k=smooth(0,.18,travelled)
        sx=mix(gaitFoot.x,sx,k);sz=mix(gaitFoot.z,sz,k);sy=mix(gaitFoot.y,sy,k)
      }
    }
    const ey=c.y+l.sill+.166
    const liftH=(outer?.135:.115)+.03
    ctrl.set((sx+endPos.x)*.5+outX*.10,Math.max(sy,ey)+liftH,(sz+endPos.z)*.5+outZ*.10)
    const u=1-step
    world.set(u*u*sx+2*u*step*ctrl.x+step*step*endPos.x,
      u*u*sy+2*u*step*ctrl.y+step*step*ey,
      u*u*sz+2*u*step*ctrl.z+step*step*endPos.z)
    relative.copy(world).applyMatrix4(toBody)
    pole.set(s*.176,.01,-1)
    solve(leg,shin,relative,.391,pole)
    // World-flat shoe: heading locked to the car while planted, toeing out and
    // pointing only while the foot is travelling between stance and footwell.
    chain.copy(bodyQ).multiply(leg.quaternion).multiply(shin.quaternion).invert()
    shoeE.set(-.40*swingPhase,-c.h-side*.46*swingPhase,0)
    desired.setFromEuler(shoeE)
    foot.quaternion.copy(chain).multiply(desired)

    // --- arms -------------------------------------------------------------
    arm.rotation.set(mix(-.12,1.05,seat)+a.turn*.07,0,s*mix(.13,.18,seat)+s*.22*a.turn)
    fore.rotation.set(mix(.28,.85,seat),-s*.22*seat,-s*.05*(1-seat))
    if(snap&&armBlend<1){
      arm.rotation.x=mix(snap[i].x,arm.rotation.x,armBlend)
      arm.rotation.z=mix(snap[i].z,arm.rotation.z,armBlend)
      fore.rotation.x=mix(snap[i].fx,fore.rotation.x,armBlend)
    }
    // The door-side hand takes the pull handle / armrest and rides the leaf
    // round as it swings; the far hand braces on the cushion edge while the
    // pelvis is lowered onto it. Neither hangs limp off the ducking torso.
    const weight=outer
      ?smooth(.05,.19,t)*(1-smooth(.70,.87,t))
      :smooth(.16,.33,t)*(1-smooth(.60,.76,t))
    held[i]=weight
    if(weight>.001){
      let hx:number,hy:number,hz:number
      if(outer){
        const angle=a.rotation,ax=l.hingeX*side
        const localX=side*(l.w-.195)-ax
        const localZ=(l.back-l.front)*.632
        const x=ax+localX*cos(angle)+localZ*sin(angle)
        const z=l.front-localX*sin(angle)+localZ*cos(angle)
        const handle=translate(c,c.h,-z,x)
        hx=handle.x;hz=handle.z;hy=c.y+bodyHeight(c.kind)-.183
      }else{
        const brace=translate(c,c.h,-(l.seatZ-.22),l.seatX*a.slot+s*.24)
        hx=brace.x;hz=brace.z;hy=c.y+l.seatY-.03
      }
      world.set(hx,hy,hz)
      relative.copy(world).applyMatrix4(toBody)
      if(outer)pole.set(s*.38,-.85,.45);else pole.set(s*.55,-.70,.40)
      solve(arm,fore,relative,.318,pole,weight)
    }
    if(t>.734)driverLimb(limb,body,c,l,smooth(.734,.926,t),reachWheel(t,outer))
    // Fingers: curl round the handle, lie flat on the cushion. The rim grip is
    // left to the caller once the hands come off the hardware.
    if(weight>.001){
      let bx:number,by:number,bz:number,ux:number,uy:number,uz:number,pose:'curl'|'flat'
      if(outer){
        // Back of the hand toward the door skin, wrist up along the leaf,
        // expressed in actor space and mirrored for the left hand as plant does.
        bx=side*cos(c.h-h.h)*s;by=.12*s;bz=side*sin(c.h-h.h)*s
        ux=0;uy=1;uz=0;pose='curl'
      }else{
        bx=0;by=s;bz=.18*s
        ux=-s*.08;uy=.30;uz=.95;pose='flat'
      }
      const dot=ux*bx+uy*by+uz*bz
      ux-=bx*dot;uy-=by*dot;uz-=bz*dot
      const ul=Math.hypot(ux,uy,uz)||1
      limb.hand.contact(limb,body,pose,weight,bx,by,bz,ux/ul,uy/ul,uz/ul)
    }
  }
  return held
}

const clamp01=(v:number)=>v<0?0:v>1?1:v
