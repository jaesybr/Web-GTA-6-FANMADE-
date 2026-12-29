import * as T from 'three'
import {abs,clamp,cos,hypot,mix,PI,sin,smooth} from '../core/math'
import {accessLayout} from '../sim/access'
import {models,rackTravel} from '../sim/vehicle'
import type {CarKind,Vehicle} from '../sim/vehicle'
import {applySeat,seat,seatSpan,settleSeat} from '../sim/seat'
import type {SeatField,SeatSetup} from '../sim/seat'
import {bodyHeight,columnPosition} from './vehicle-shape'
import type {Limb} from './rig'
import {solve} from './rig'

type Layout=ReturnType<typeof accessLayout>
const point=new T.Vector3(),pole=new T.Vector3()
const ankle=new T.Quaternion(),inverse=new T.Quaternion(),pitch=new T.Quaternion()
const right=new T.Vector3(1,0,0)
const anchor={x:0,y:0,z:0},hub={x:0,y:0,z:0,tilt:0}
const rim=new T.Vector3(),shoulder=new T.Vector3(),rimPole=new T.Vector3()

// Use the same suspension pivot and axis order as the full-detail car frame.
// Keep the rig independent of any particular mesh or damage variant.
export function cabinFrame(root:T.Group,c:Vehicle){
  root.position.set(c.x,c.y+.41+c.bounce,c.z)
  root.rotation.set(-c.pitch,-c.h,-c.roll,'YXZ')
  root.translateY(-.41)
}

export function steeringAngle(c:Vehicle){return c.helm}
export function steeringTilt(kind:CarKind){return kind==='cabrio'?.49:.381}
/** Rim travel from centre to lock, radians, for the car's own rack. */
export function rimLock(kind:CarKind){return rackTravel(models[kind])}

/** The neck joint is the head pivot in torso space: the same point people.ts and
 * the seated silhouette attach the head to. The eye hangs off it inside the skull. */
export const neckJoint={x:0,y:.716,z:-.012}
export const eyeJoint={x:.027,y:-.011,z:-.082}
/** Rest torso lean in seat-relative space. Positive rotation about X lays the
 * back into the seat, so recline adds to it. */
export const torsoLean=-.074
export const limb={thigh:.426,shin:.391,upper:.289,fore:.318}
export const shoulderJoint={x:.19,y:.481,z:.002}
/** The pedal plate sits this far ahead of the seat anchor. */
export const pedalZ=-.664
/** The column rakes about a hinge this far up inside the dash. */
export const columnArm=.2

/**
 * Neck motion for the current frame, published by the driver's lens and applied
 * to the visible head, so the eye and the rig cannot disagree. Yaw, pitch and
 * roll are the head's own angles about the neck joint, `spine` is the give in
 * the lower back shared by the torso, and `shift` slides the head across the
 * shoulders under a sideways load.
 */
export const headPose={x:0,y:0,z:0,spine:0,shift:0}

/**
 * The reaching hand, in cabin space. Zero weight leaves both hands on the rim.
 * `ux,uy,uz` runs from the grip back toward the wrist and `bx,by,bz` is the bar
 * the fingers wrap; the two are always at right angles, the same pair the wheel
 * pose reads. `on` names the control being held, if any.
 */
export interface GripReach{
  side:number;weight:number;
  x:number;y:number;z:number;ux:number;uy:number;uz:number;bx:number;by:number;bz:number;
  pose:'rail'|'lever'|'knob'|'horn';
}
export const reach:GripReach & {held:boolean;shake:number;on:ControlId|null}=
  {side:-1,weight:0,held:false,shake:0,on:null,pose:'lever',
    x:0,y:0,z:0,ux:0,uy:-1,uz:0,bx:0,by:0,bz:0}

/**
 * The right hand on the gear knob, published by the car itself while it is
 * driven from inside. `car` names the vehicle the target belongs to so a stale
 * reach can never pull the hand of a different car.
 */
export const shiftReach:GripReach & {car:Vehicle|null}=
  {car:null,side:1,weight:0,pose:'knob',
    x:0,y:0,z:0,ux:0,uy:-1,uz:0,bx:1,by:0,bz:0}

/**
 * The right palm on the steering wheel's horn pad, published by the horn
 * animator while the hand is off the rim. `car` names the vehicle as with the
 * gear reach so a stale target can never pull the hand of another car.
 */
export const hornReach:GripReach & {car:Vehicle|null}=
  {car:null,side:1,weight:0,pose:'horn',
    x:0,y:0,z:0,ux:0,uy:-1,uz:0,bx:1,by:0,bz:0}
/** Elbow guide for the horn strike: out to the right and low, driver-side of
 * the wheel, so the forearm comes in under the hand the way it does when you
 * lift off the rim and the wrist deviates upward onto the pad. */
export const hornPole={x:.8,y:-.7,z:.3}

/** The right hand parked on the shifter knob while the left hand steers alone.
 * Lowest priority of the three: a live shift or a horn strike takes the hand. */
export const restReach:GripReach & {car:Vehicle|null}=
  {car:null,side:1,weight:0,pose:'knob',
    x:0,y:0,z:0,ux:0,uy:-1,uz:0,bx:1,by:0,bz:0}

/** Whichever published target currently owns this hand. */
export function handReach(side:number,c:Vehicle){
  if(side===reach.side&&reach.weight>0)return reach
  if(side===hornReach.side&&hornReach.car===c&&hornReach.weight>0)return hornReach
  if(side===shiftReach.side&&shiftReach.car===c&&shiftReach.weight>0)return shiftReach
  if(side===restReach.side&&restReach.car===c&&restReach.weight>0)return restReach
  return null
}

/**
 * Where each seat lever actually points. The adjuster springs these toward the
 * angle the stored value asks for, so the hardware has weight and strains at its
 * stops. The hand closes on this angle, not on the number, so grip and mesh
 * cannot disagree.
 */
export const leverAngle:Record<ControlId,number>={height:0,recline:0,slide:0,column:0}

/** Cabin-space seat anchor with the player's adjustment applied. */
export function seatAnchor(kind:CarKind,l=accessLayout(kind),s=seat,out=anchor){
  out.x=-l.seatX;out.y=l.seatY+s.height;out.z=l.seatZ+s.slide
  return out
}

/** The column's rake hinge in cabin space. Tilting swings the rim about this. */
export function columnHinge(kind:CarKind,l=accessLayout(kind),out=anchor){
  const h=columnPosition(kind,l),t=steeringTilt(kind)
  out.x=h.x;out.y=h.y+sin(t)*columnArm;out.z=h.z-cos(t)*columnArm
  return out
}

/**
 * Steering hub in cabin space with the player's tilt and reach applied. Mirrors
 * the mesh hierarchy one for one: a pivot at the hinge rotated by the tilt, with
 * the rim resting on it, then the whole assembly pushed along the rim normal.
 */
export function steeringColumn(kind:CarKind,l=accessLayout(kind),s=seat,out=hub){
  const rest=columnPosition(kind,l),t0=steeringTilt(kind)
  const vy=-sin(t0)*columnArm,vz=cos(t0)*columnArm
  const d=s.tilt,c=cos(d),n=sin(d),tilt=t0+d
  out.x=rest.x
  out.y=rest.y+(vy*c-vz*n-vy)-sin(tilt)*s.reach
  out.z=rest.z+(vy*n+vz*c-vz)+cos(tilt)*s.reach
  out.tilt=tilt
  return out
}

export function rimRadius(kind:CarKind){return kind==='cabrio'?.168:.166}

/** Steering rim plane shared by the arm solver and the finger pose. */
export function rimPose(c:Vehicle,side:number,s=seat){
  return rimAngle(c.kind,steeringAngle(c),side,s)
}

/** The same plane without a live vehicle, so a parked pose can be validated.
 * `helm` is the rim's angle, so a grip fixed on the rim travels with it. */
export function rimAngle(kind:CarKind,helm:number,side:number,s=seat){
  const open=kind==='cabrio'
  // Start at nine and three to keep the high hand clear of the speedo.
  // The open car's more steeply raked wheel needs a 3° lift so the lower
  // thumb can still reach the rim at full lock without stretching the arm.
  const grip=open?PI/60:0
  return {angle:(side<0?PI-grip:grip)+helm,tilt:steeringTilt(kind)+s.tilt,radius:rimRadius(kind)}
}

/** A clock position on the rim, in seat-relative space. */
export function rimGrip(kind:CarKind,side:number,l=accessLayout(kind),s=seat,out=point){
  const {angle,radius,tilt}=rimAngle(kind,0,side,s)
  const at=seatAnchor(kind,l,s,anchor),wheel=steeringColumn(kind,l,s,hub)
  const up=radius*sin(angle)
  out.set(wheel.x-at.x+radius*cos(angle),wheel.y-at.y+up*cos(tilt),wheel.z-at.z+up*sin(tilt))
  return out
}

/**
 * A point on the rim at any spatial clock angle, in seat-relative space, pulled
 * `lift` metres along the column's own axis so a travelling hand peels off the
 * rim toward the driver instead of dragging through it. This is what a grip aims
 * at: the angle is where the hand sits on the wheel's face, not where the wheel
 * has turned to.
 */
export function rimPointAt(kind:CarKind,theta:number,lift=0,l=accessLayout(kind),s=seat,out=point){
  const r=rimRadius(kind),tilt=steeringTilt(kind)+s.tilt
  const at=seatAnchor(kind,l,s,anchor),wheel=steeringColumn(kind,l,s,hub)
  const nx=r*cos(theta),ny=r*sin(theta)*cos(tilt),nz=r*sin(theta)*sin(tilt)
  out.set(wheel.x-at.x+nx,wheel.y-at.y+ny,wheel.z-at.z+nz)
  if(lift){
    const c=cos(tilt),n=sin(tilt)
    out.y-=n*lift;out.z+=c*lift
  }
  return out
}

/** The technique the driver is using on the rim this frame. */
export type SteerStyle='hold'|'inch'|'cross'|'single'
export interface HandGrip{
  /** Spatial clock angle on the rim, radians. */
  theta:number;
  /** How far the fingers are closed on the rim: 0 is a hand in the air. */
  weight:number;
  /** Metres the palm has lifted off the rim mid-travel. */
  lift:number;
  /** Palm draped over the crown rather than wrapped round the section. */
  crown:boolean;
}
/** Index 0 is the driver's left hand, index 1 the right. Written by steering.ts,
 * read by the arm solver and the finger pose so the two cannot disagree. */
export const grips:HandGrip[]=[
  {theta:PI,weight:1,lift:0,crown:false},
  {theta:0,weight:1,lift:0,crown:false},
]
export const gripOf=(side:number)=>grips[side<0?0:1]
/** Live technique, published for the cockpit guide and for tests. `helm` and `rim`
 * are the displayed wheel angle this frame, which only advances while a hand is
 * actually on the rim and is written back onto the car's rack, so the mesh, the
 * grips and the rack can never disagree. `wind` is the smoothed signed effort on
 * the rim, -1 to 1, positive for a right-hand sweep: the number the torso and the
 * arms lean into. `held` is how firmly a hand owns the rim and `contact` how many
 * hands are on it, 0 when it is coasting free. */
export const helmState={style:'hold' as SteerStyle,helm:0,rim:0,rate:0,drift:0,wind:0,held:1,contact:2}

/**
 * The window of clock angles one arm can actually hold on this car's rim, as
 * spatial rim radians. Walked outward from the hand's rest position until the
 * straight-arm limit is met, using the same seat, column and shoulder numbers the
 * solver will use, so a grip can never be aimed at a point the arm cannot reach.
 * Cached per car and side: the geometry only changes with the seat, and a grip
 * that would leave the arc is shortened instead of solved past full extension.
 */
export interface RimArc{mid:number;half:number}
const arcs:Partial<Record<string,RimArc>>={},arcPoint=
  {x:0,y:0,z:0,set(a:number,b:number,c:number){this.x=a;this.y=b;this.z=c;return this}}
const arcShoulder=new T.Vector3()
export function reachArc(kind:CarKind,side:number){
  const key=kind+(side<0?'L':'R')
  let w=arcs[key]
  if(!w){
    const budget=(limb.upper+limb.fore)*.988,rest=side<0?PI:0
    shoulderAt(side,arcShoulder)
    const hold=(t:number)=>{
      rimPointAt(kind,t,0,undefined,undefined,arcPoint as T.Vector3)
      return hypot(arcPoint.x-arcShoulder.x,arcPoint.y-arcShoulder.y,arcPoint.z-arcShoulder.z)<=budget
    }
    let lo=rest,hhi=rest
    for(const dir of [-1,1]){
      let last=rest
      for(let i=1;i<=180;i++){
        const t=rest+dir*i*PI/180
        if(!hold(t))break
        last=t
      }
      if(dir<0)lo=last;else hhi=last
    }
    w={mid:(lo+hhi)*.5,half:(hhi-lo)*.5}
    arcs[key]=w
  }
  return w
}

export function reachWheel(t:number,outer:boolean){
  return outer?smooth(.892,.995,t):smooth(.756,.930,t)
}

/** The torso's lean for the current frame, including the lower back's give. */
export function torsoAngle(s=seat){return torsoLean+s.recline+headPose.spine}

/** The shoulder for one side in seat-relative space, after the torso has leaned. */
export function shoulderAt(side:number,out=point){
  const a=torsoAngle(),c=cos(a),n=sin(a)
  return out.set(side*shoulderJoint.x,shoulderJoint.y*c-shoulderJoint.z*n,shoulderJoint.y*n+shoulderJoint.z*c)
}

/** Head room above the seat anchor, in metres. */
export function headRoom(kind:CarKind){
  // An open car has no roof, only the header rail well behind the head.
  return (kind==='cabrio'?bodyHeight(kind)+.55:models[kind].height-.09)-accessLayout(kind).seatY
}

/**
 * True when a pose puts the driver through the car's own hardware: the eye into
 * the crown or the windscreen header, the cushion up into the rim, the legs past
 * full extension on the pedals or the arms straight-arming the wheel. Judged as a
 * whole pose, so a combination is refused even where each control alone is legal.
 */
export function seatClashes(kind:CarKind,s:SeatSetup){
  const l=accessLayout(kind)
  if(s.height+neckJoint.y+eyeJoint.y-abs(s.recline)*.055>headRoom(kind)-.012)return true
  const wheel=steeringColumn(kind,l,s,hub)
  if(wheel.y-rimRadius(kind)*cos(wheel.tilt)<l.seatY+s.height+.156)return true
  if(hypot(pedalZ-s.slide,l.sill+.166-l.seatY-s.height+.016)>limb.thigh+limb.shin-.014)return true
  rimGrip(kind,-1,l,s,rim)
  shoulderAt(-1,shoulder)
  return rim.distanceToSquared(shoulder)>sq(limb.upper+limb.fore)
}
const sq=(n:number)=>n*n

/** Walk the live setup back until this particular cabin can hold the driver. Called
 * on load and whenever the car changes, since a pose legal in the coupe puts the eye
 * through the roof of the lander. */
export function fitSeat(kind:CarKind){applySeat(settleSeat(seat,s=>!seatClashes(kind,s)))}

/** The four adjustment controls in the cockpit, in the order the guide lists them. */
export type ControlId='height'|'recline'|'slide'|'column'
export const controls:ControlId[]=['height','recline','slide','column']
/**
 * One lever of the seating hardware, in the space of whatever carries it: the
 * seat for the three on the frame, the dash for the column. `{x,y,z}` is the
 * pivot, `{ox,oy,oz}` runs from the pivot to the middle of the grip, `{ax,ay,az}`
 * is the bar the fingers wrap and `{hx,hy,hz}` the hinge it travels on. The cabin
 * meshes are built from these same numbers with the pivot at the origin, so the
 * hand closes on the hardware the player can see.
 */
export interface ControlPart{
  carrier:'seat'|'dash';field:SeatField;travel:number;
  x:number;y:number;z:number;ox:number;oy:number;oz:number;
  ax:number;ay:number;az:number;hx:number;hy:number;hz:number;
}
export const controlParts:Record<ControlId,ControlPart>={
  height:{carrier:'seat',field:'height',travel:.42,
    x:-.222,y:.018,z:-.190,ox:-.050,oy:0,oz:-.078,ax:0,ay:0,az:1,hx:1,hy:0,hz:0},
  slide:{carrier:'seat',field:'slide',travel:.38,
    x:-.220,y:.030,z:-.056,ox:-.024,oy:0,oz:-.052,ax:1,ay:0,az:0,hx:0,hy:0,hz:1},
  // On the flank in a row behind the slide bar, inside the arc the head can
  // turn to while the driver is strapped in (a lever behind the hip could not
  // be brought under the aiming reticle at all).
  recline:{carrier:'seat',field:'recline',travel:.50,
    x:-.244,y:.062,z:-.092,ox:-.032,oy:.013,oz:.042,ax:0,ay:0,az:1,hx:1,hy:0,hz:0},
  // The column's own barrel sits where the ignition lock would: on the lower
  // right flank of the shroud, just under the hub and facing the driver. It
  // rocks across the shroud for rake and winds about its own shaft for reach.
  column:{carrier:'dash',field:'tilt',travel:.30,
    x:.060,y:-.068,z:-.010,ox:.050,oy:0,oz:0,ax:.300,ay:.150,az:.942,hx:0,hy:0,hz:1},
}
/** Pointer up, key held and stick pushed all mean the same thing per value. */
export const controlUp:Record<ControlId,SeatField>={height:'height',recline:'recline',slide:'slide',column:'tilt'}
export const controlSide:Partial<Record<ControlId,SeatField>>={column:'reach'}
export const controlSense:Record<SeatField,1|-1>=
  {height:1,recline:-1,slide:-1,tilt:-1,reach:1}

/** The hinge angle a lever sits at for the current setup. */
export function controlAngle(id:ControlId,s=seat){
  const p=controlParts[id]
  return clamp(s[p.field]/seatSpan[p.field],-1,1)*p.travel
}

/** The grip of one control in cabin space, with the seat where the player left it. */
export function controlGrip(id:ControlId,kind:CarKind,l=accessLayout(kind),s=seat,out=point){
  const p=controlParts[id]
  const at=p.carrier==='dash'?columnPosition(kind,l):seatAnchor(kind,l,s,anchor)
  const a=leverAngle[id],c=cos(a),n=sin(a)
  let x=p.ox,y=p.oy,z=p.oz
  if(p.hx){const t=y*c-z*n;z=y*n+z*c;y=t}
  else if(p.hy){const t=x*c+z*n;z=-x*n+z*c;x=t}
  else{const t=x*c-y*n;y=x*n+y*c;x=t}
  return out.set(at.x+p.x+x,at.y+p.y+y,at.z+p.z+z)
}

const axisAt={x:0,y:0,z:0}
/** The bar a control's fingers wrap, with the hinge angle applied. */
export function controlAxis(id:ControlId,out=axisAt){
  const p=controlParts[id],a=leverAngle[id],c=cos(a),n=sin(a)
  let x=p.ax,y=p.ay,z=p.az
  if(p.hx){const t=y*c-z*n;z=y*n+z*c;y=t}
  else if(p.hy){const t=x*c+z*n;z=-x*n+z*c;x=t}
  else{const t=x*c-y*n;y=x*n+y*c;x=t}
  out.x=x;out.y=y;out.z=z
  return out
}

/**
 * Aim one arm at whatever the driver is holding this frame. Split out from the
 * rest of the seated pose so the inexpensive silhouette can put its hands on the
 * rim with the same solver instead of baking the arms into the torso.
 */
export function driverArm(s:number,arm:T.Group,fore:T.Group,body:T.Group,c:Vehicle,l:Layout,weight=1){
  inverse.copy(body.quaternion).invert()
  const g=gripOf(s)
  rimPointAt(c.kind,g.theta,g.lift,l,seat,point)
  const r=handReach(s,c)
  const grip=r?r.weight:0
  // A hand high on the rim lifts the elbow with it; the same pole for every
  // clock position is what made the old pose read as a wrist twist.
  const high=sin(g.theta)
  let travel=0
  if(grip>0&&r){
    // anchor still holds the seat position rimPointAt read a moment ago.
    travel=smooth(0,.86,grip)
    point.x=mix(point.x,r.x-anchor.x,travel)
    point.y=mix(point.y,r.y-anchor.y,travel)+(r===reach?reach.shake*.006:0)
    point.z=mix(point.z,r.z-anchor.z,travel)
    if(r.pose==='horn')pole.set(s*hornPole.x,hornPole.y,hornPole.z).lerp(rimPole.set(s*.64,-.831,.338),1-travel)
    else pole.set(s*.72,-.55,.3).lerp(rimPole.set(s*.64,-.831+high*.44,.338),1-travel)
  }else pole.set(s*(.64+abs(high)*.16),-.831+high*.44,.338)
  // Under load the arm leading the sweep squares up and the trailing one flares out
  // after the rim. The wrist stays welded to its grip — it is the shape of the arm
  // that reads as effort, and letting the hand drift off the rim is the one thing
  // that would give the whole thing away. A hand already away on the shifter or the
  // horn is bracing the dash, not the rim, so it keeps its own pose.
  const effort=helmState.wind*s*grip*(1-travel)
  if(abs(effort)>.004){
    pole.y-=effort*.13
    pole.x+=s*abs(effort)*.06
  }
  pole.applyQuaternion(inverse)
  solve(arm,fore,point.applyQuaternion(inverse),limb.fore,pole,weight)
}

/**
 * Control points relative to the driver's seat. Blend into the same pose at
 * the end of a vehicle transfer, releasing the outside hand from the latch last.
 */
export function driverLimb(q:Limb,body:T.Group,c:Vehicle,l:Layout,legs=1,hands=1){
  const {s,arm,fore,leg,shin,foot}=q
  inverse.copy(body.quaternion).invert()
  const at=seatAnchor(c.kind,l)
  if(legs>0){
    const braking=s>0?(c.brake?1:smooth(1.2,.05,abs(c.speed))):0
    point.set(s*.132-.051*braking,l.sill+.166-at.y,pedalZ-(at.z-l.seatZ)+.032*braking)
    pole.set(s*.19,1,-.49).applyQuaternion(inverse)
    solve(leg,shin,point.applyQuaternion(inverse),limb.shin,pole,legs)
    ankle.copy(body.quaternion).multiply(leg.quaternion).multiply(shin.quaternion).invert()
    ankle.multiply(pitch.setFromAxisAngle(right,s<0?.126:.091+.114*braking))
    foot.quaternion.slerp(ankle,legs)
  }
  if(hands>0)driverArm(s,arm,fore,body,c,l,hands)
}
