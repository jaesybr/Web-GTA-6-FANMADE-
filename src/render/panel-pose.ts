import * as T from 'three'
import {clamp,cos,distSq,max,sin,smooth} from '../core/math'
import type {Game} from '../sim/game'
import {gripNormal,gripPoint} from '../sim/panel-work'
import type {PanelWork} from '../sim/panel-work'
import {soleHeight} from './locomotion'
import {solve} from './rig'
import type {Limb,Rig} from './rig'
import type {Hand} from './hands'

const point={x:0,y:0,z:0},norm={x:0,y:0,z:0}
const goal=new T.Vector3(),pole=new T.Vector3(),shoulder=new T.Vector3(),trial=new T.Vector3()
const invBody=new T.Quaternion(),trialQ=new T.Quaternion(),trialE=new T.Euler(0,0,0,'XYZ')
const feetAt=[new T.Vector3(),new T.Vector3()],hipV=new T.Vector3(),legGoal=new T.Vector3(),legPole=new T.Vector3()
const ankleQ=new T.Quaternion(),shoeE=new T.Euler(0,0,0,'YXZ')

/** Re-plant the feet under a torso that has leaned over a panel, using the same
 * stride targets the walk left on the pavement. */
function plantFeet(rig:Rig,g:Game){
  const {body,limbs}=rig,h=g.hero,walk=g.gait
  const live=walk.ready&&distSq(walk.feet[0],h)<2.1
  const c=cos(h.h),sn=sin(h.h)
  for(let i=0;i<2;i++){
    const f=walk.feet[i],{s,leg,shin,foot}=limbs[i],at=feetAt[i]
    if(live){
      const dx=f.x-h.x,dz=f.z-h.z
      at.set(dx*c+dz*sn,f.y-h.y+soleHeight(f.pitch),-dx*sn+dz*c)
    } else at.set(.117*s,.096,-.06*s)
    hipV.copy(leg.position).applyQuaternion(body.quaternion)
    const lateral=at.x-hipV.x-body.position.x,along=at.z-hipV.z
    const reach=-shin.position.y-foot.position.y-.0005
    const limit=at.y-hipV.y+Math.sqrt(max(.16,reach*reach-lateral*lateral-along*along))
    body.position.y=Math.min(body.position.y,limit)
  }
  invBody.copy(body.quaternion).invert()
  for(let i=0;i<2;i++){
    const f=walk.feet[i],{s,leg,shin,foot}=limbs[i]
    legGoal.subVectors(feetAt[i],body.position).applyQuaternion(invBody)
    legPole.set(s*.113,0,-1).applyQuaternion(invBody)
    solve(leg,shin,legGoal,-foot.position.y,legPole)
    ankleQ.copy(body.quaternion).multiply(leg.quaternion).multiply(shin.quaternion).invert()
    shoeE.set(live?f.pitch:0,live?h.h-f.h:-s*.104,0)
    foot.quaternion.setFromEuler(shoeE).premultiply(ankleQ)
  }
}

/**
 * Lay one hand on the panel being worked and let the body follow it.
 *
 * The panel's contact travels round its own hinge, so the palm stays welded to the
 * lip while the bonnet rises or the boot lid drops. When the hold is low the torso
 * folds at the hips until the shoulder is inside arm's reach, the other arm drifts
 * back as a counterweight, and the head keeps its eyes on the hand.
 */
export function panelPose(rig:Rig,g:Game,pw:PanelWork){
  const w=pw.weight,c=pw.car,grip=pw.grip
  if(!c||!grip||w<=.0005)return
  const {body,head,limbs}=rig,h=g.hero
  const q=limbs[1] as typeof limbs[number]&{hand:Hand}
  gripPoint(c,grip,point);gripNormal(c,grip,norm)
  const co=cos(c.h),sn=sin(c.h),ch=cos(h.h),sh=sin(h.h)
  // Contact point and outward normal, first in the car's frame, then in the actor's.
  // Car-local (x across, z toward the tail) to world, matching translate(c,c.h,-z,x).
  const wx=c.x+point.x*co-point.z*sn,wy=c.y+point.y,wz=c.z+point.x*sn+point.z*co
  const dx=wx-h.x,dz=wz-h.z
  const ax=dx*ch+dz*sh,ay=wy-h.y,az=-dx*sh+dz*ch
  const nwx=norm.x*co-norm.z*sn,nwz=norm.x*sn+norm.z*co
  const nx=nwx*ch+nwz*sh,ny=norm.y,nz=-nwx*sh+nwz*co
  // Unit horizontal direction from the contact back to the hero.
  let tx=-ax,tz=-az
  const length=Math.hypot(tx,tz)||1
  tx/=length;tz/=length
  // Wrist sits a palm's thickness off the skin and a few centimetres back from the pad.
  const gx=ax+nx*.028+tx*.06,gy=ay+ny*.028+.004,gz=az+nz*.028+tz*.06
  // Fold at the hips only as far as the reach needs.
  const by0=body.position.y,bx0=body.position.x,bz0=body.position.z
  const baseX=body.rotation.x,baseY=body.rotation.y,baseZ=body.rotation.z
  const armBudget=.572
  const at=(bend:number)=>{
    trialQ.setFromEuler(trialE.set(baseX-bend,baseY,baseZ,'XYZ'))
    trial.set(.19,.481,.002).applyQuaternion(trialQ)
    const drop=.075*(bend/.62)
    const reachSq=(trial.x+bx0-gx)**2+(trial.y+by0-drop-gy)**2+(trial.z+bz0-gz)**2
    return {os:Math.hypot(trial.x+bx0-gx,trial.y+by0-drop-gy,trial.z+bz0-gz),hip:drop}
  }
  let bend=0
  // Only fold for contacts below the shoulder: an open bonnet lip overhead is met
  // with a raised arm, not a bow.
  const foldMax=.62*smooth(.04,.42,by0+.481-gy)
  if(at(0).os>armBudget&&foldMax>.02){
    if(at(foldMax).os>armBudget)bend=foldMax
    else{
      let lo=0,hi=foldMax
      for(let i=0;i<9;i++){
        const mid=(lo+hi)*.5
        if(at(mid).os>armBudget)lo=mid;else hi=mid
      }
      bend=hi
    }
  }
  // A touch of knee bend on the low reaches keeps the pose from locking straight.
  const fold=bend/.62
  const hips=bend>0?at(bend).hip:0
  body.position.y=by0-hips
  body.position.x=bx0-fold*.018
  body.position.z=bz0-fold*.035
  body.rotation.x=baseX-bend
  plantFeet(rig,g)
  invBody.copy(body.quaternion).invert()
  goal.set(gx,gy,gz).sub(body.position).applyQuaternion(invBody)
  pole.set(q.s*.6,-.93,.08).applyQuaternion(invBody)
  solve(q.arm,q.fore,goal,.318,pole,w)
  // Left arm trails as a counterweight instead of dangling from the folding torso.
  const l=limbs[0]
  l.arm.rotation.x-=bend*.62
  l.arm.rotation.z-=q.s*bend*.12
  l.fore.rotation.x+=bend*.5
  // Eyes stay on the hand: undo most of the fold at the neck and turn to the contact.
  head.rotation.x=body.rotation.x+Math.abs(body.rotation.x)*.28+clamp((1.36-ay)*.24,-.1,.2)
  head.rotation.y=-Math.atan2(ax,-az)*.78
  // Lay the palm on the skin: the back of the right hand faces along the normal,
  // and the wrist runs back toward the body (down along a door on its handle).
  const door=pw.panel<=1
  let ux,uy,uz
  if(door){ux=tx*.22;uy=.95;uz=tz*.22}
  else{ux=tx;uy=0;uz=tz}
  const dot=ux*nx+uy*ny+uz*nz
  ux-=nx*dot;uy-=ny*dot;uz-=nz*dot
  const ul=Math.hypot(ux,uy,uz)||1
  q.hand.contact(q,body,door?'curl':'flat',w,nx*q.s,ny*q.s,nz*q.s,ux/ul,uy/ul,uz/ul)
}

export type {Limb}
