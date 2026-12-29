import * as T from 'three'
import {abs,angle,clamp,DEG,max,min,PI,smooth} from '../core/math'
import {rackTravel} from '../sim/vehicle'
import type {Vehicle} from '../sim/vehicle'
import {seat} from '../sim/seat'
import {cabinFrame,eyeJoint,headPose,neckJoint,reach,seatAnchor,torsoAngle} from './driver-pose'

/** The enclosed-cabin field, measured across, set from the reference cockpit
 * shot: the rim spans about 30% of the frame width, the hub sits near 80% of the
 * height and the horizon a third down. Projected through this cabin's own
 * eye-to-rim geometry that is ~103° across; at 42° the same wheel would fill
 * the whole frame and its hub would drop off the bottom edge. The vertical is
 * derived from it so a wider window never bows the cabin. */
const cabinField=103
const widestField=106
const tightestField=96
/** The derived vertical angle may not pass this, so a tall or narrow window
 * narrows the view across rather than turning into a fisheye. */
const maxVertical=72
/** Where the driver aims relative to the head's own level: with the seat's lean
 * this puts the horizon and the rim where the reference frame has them. */
const aimDown=-.16
/** The neck's own travel. Up is a short glance at the mirror or roof; down is a
 * long look, because the seat and column levers sit beside and below the hip. */
const lookUp=-.49,lookDown=1.05

/** Second-order neck response. A head lags, catches up and settles. A first-order
 * filter can only ever drag behind, which is what made the old view feel loose. */
class Spring{
  x=0;v=0
  step(target:number,rate:number,damping:number,dt:number){
    const t=min(dt,.05)
    this.v+=((target-this.x)*rate*rate-this.v*2*damping*rate)*t
    this.x+=this.v*t
    return this.x
  }
  reset(){this.x=this.v=0}
}

export class RoadCamera {
  private frame=new T.Group()
  private seatNode=new T.Group()
  private skull=new T.Group()
  private lens=new T.Group()
  private current?:Vehicle
  private glance=0
  private tilt=0
  private zoom=0
  private sway=new Spring()
  private kick=new Spring()
  private aim=new Spring()
  private drift=new Spring()
  private tuck=new Spring()
  private spine=new Spring()
  private level=new Spring()
  private levelRoll=new Spring()
  private hang=new Spring()
  private lastSpeed=0
  private lastSteer=0
  constructor(){
    this.skull.position.set(neckJoint.x,neckJoint.y,neckJoint.z)
    this.lens.position.set(eyeJoint.x,eyeJoint.y,eyeJoint.z)
    this.lens.rotation.x=aimDown
    this.skull.add(this.lens)
    this.seatNode.add(this.skull)
    this.frame.add(this.seatNode)
  }
  leave(){
    this.current=undefined
    this.glance=this.tilt=this.zoom=0
    this.lastSpeed=this.lastSteer=0
    for(const s of [this.sway,this.kick,this.aim,this.drift,this.tuck,this.spine,this.level,this.levelRoll,this.hang])s.reset()
  }
  look(x:number,y:number,wheel:number){
    // Grabbing a cockpit control parks the head on the lever, so look input is
    // ignored until it lets go. Otherwise the gaze holds exactly where the
    // driver left it; a real head does not spring back to the windscreen.
    if(reach.held){x=y=0}
    if(x||y){
      this.glance=clamp(this.glance+x,-1.78,1.78)
      this.tilt=clamp(this.tilt+y,lookUp,lookDown)
    }
    this.zoom=clamp(this.zoom+wheel*2.4,-9,8)
  }
  update(view:T.PerspectiveCamera,c:Vehicle,dt:number,back:boolean,lean=0){
    if(this.current!==c){
      this.leave()
      this.current=c
    }
    const speed=abs(c.speed)
    const moving=smooth(2,21,speed)
    const tall=view.aspect<1
    if(back){
      // A clear view from just over the boot, including the stretch with
      // its partition and the off-roader with its tailgate spare.
      view.position.set(0,c.model.height+.085,c.model.length*.5-.24)
      view.position.applyAxisAngle(T.Object3D.DEFAULT_UP,-c.h)
      view.position.x+=c.x;view.position.y+=c.y;view.position.z+=c.z
      view.rotation.set(-.133,-angle(c.h)+PI,0,'YXZ')
      const fov=68+(tall?min(25,40*(1-view.aspect)):0)
      if(view.fov!==fov){view.fov=fov;view.updateProjectionMatrix()}
      view.updateMatrixWorld()
      return angle(c.h)
    }
    // The loads the driver actually feels. Lateral grip from the turn the car is
    // making, longitudinal from the change in road speed, turn-in from the wheel.
    const grip=c.yawRate*speed
    const brake=clamp((speed-this.lastSpeed)/max(dt,.001),-9,9)
    const steerRate=clamp((c.steer-this.lastSteer)/max(dt,.001),-3.2,3.2)
    this.lastSpeed=speed;this.lastSteer=c.steer
    const throttle=clamp(c.throttle,-1,1)*(1-moving*.45)
    // The neck lets the cabin through on a spring instead of bolting the eye to
    // it, so a bump moves the car around the head rather than the head through
    // the car. Recline and slide change where the driver has to look.
    const pitch=this.level.step(c.pitch,7.4,.86,dt)
    const roll=this.levelRoll.step(c.roll,6.4,.82,dt)
    // The head turns a beat ahead of the car on entry, then holds its line.
    const swing=this.sway.step(clamp(c.yawRate*.055,-.11,.11),6.8,.7,dt)
    // Steering rate is a derivative that steps the moment the wheel moves, so it
    // drives a spring of its own: the head leans in as the wheel is turned and
    // relaxes as the wheel settles, rather than jumping a fixed angle per frame.
    const turn=this.kick.step(steerRate,9,.82,dt)
    // Rate only pays out while the rim is moving, so a held corner would relax the
    // gaze back to the road mid-bend. The wheel's own angle is what a driver keeps
    // their eyes on: measured against this car's rack, a big lock earns a long look
    // and the same finger's worth on the motorway earns hardly any.
    const wound=clamp(-c.helm/rackTravel(c.model),-1,1)
    const lead=this.aim.step(wound*.86+c.steer*.18,4.6,.86,dt)
    const heft=this.drift.step(clamp(grip*.03,-.05,.05),5.2,.6,dt)
    // Neck angles follow the camera's own convention: positive X lifts the gaze,
    // positive Y turns it toward the driver's side. Reclining tips the head up, so
    // the neck pays most of it back to keep the road in view.
    headPose.x=-this.tilt+
      this.tuck.step(brake*.0075+throttle*.0042-seat.recline*.55+seat.slide*.06,4.4,.62,dt)+
      c.pitch-pitch
    headPose.y=-(this.glance+swing+turn*.034+lead*.22)-this.hang.step(lean*.62,5.4,.8,dt)
    headPose.z=heft*.62+c.roll-roll
    headPose.spine=this.spine.step((clamp(brake,-6,4)*.0062+throttle*.0105)*smooth(.4,9,speed)+
      clamp(grip,-4,4)*.0075*smooth(.6,11,speed),4.9,.74,dt)
    headPose.shift=heft*.5
    // The eye is a child of the posed neck: seat anchor, torso lean, skull, lens.
    cabinFrame(this.frame,c)
    const at=seatAnchor(c.kind,undefined,seat,seatPos)
    this.seatNode.position.set(at.x,at.y,at.z)
    this.seatNode.rotation.x=torsoAngle()
    this.skull.rotation.set(headPose.x,headPose.y,headPose.z,'YXZ')
    this.skull.position.x=neckJoint.x+headPose.shift
    this.lens.rotation.x=aimDown
    this.lens.updateWorldMatrix(true,false)
    view.position.setFromMatrixPosition(this.lens.matrixWorld)
    view.quaternion.setFromRotationMatrix(this.lens.matrixWorld)
    const field=clamp(cabinField+moving*1.5+this.zoom*.5,tightestField,widestField)*DEG
    const fov=min(2*Math.atan(Math.tan(field*.5)/view.aspect)/DEG,maxVertical)
    if(abs(view.fov-fov)>.002){view.fov=fov;view.updateProjectionMatrix()}
    view.updateMatrixWorld()
    return angle(c.h-headPose.y)
  }
  get turning(){return this.glance}
}

const seatPos={x:0,y:0,z:0}
