import * as T from 'three'
import {abs,clamp,damp,hypot,max,min,smooth} from '../core/math'
import type {Controls} from '../core/input'
import type {Game} from '../sim/game'
import type {CarKind} from '../sim/vehicle'
import {nudgeSeat,seat,seatDrag,seatKey,seatScale,seatSpan,seatUnits,seatWords} from '../sim/seat'
import type {SeatField} from '../sim/seat'
import {controlAngle,controlAxis,controlGrip,controlParts,controlSense,controlSide,controlUp,
  leverAngle,reach,seatAnchor,seatClashes,shoulderAt,fitSeat} from './driver-pose'
import type {ControlId} from './driver-pose'
import {wrapCenter} from './hands'
import type {Cockpit} from './car-model'

/** A grab is a deliberate hold, not a brush of the reticle. */
const engage=.86
/** Once held, the stick works the lever from past this point, so aiming at the
 * control and pushing it are two different gestures on the same thumb. */
const latch=.22
/** One held key moves this many notches a second. */
const notch=9
/** How fast the hand leaves the rim and finds its way back. */
const reaching=8.6,returning=7.4

const ray=new T.Raycaster()
const ndc=new T.Vector2()
const hinge=new T.Vector3()
const grip=new T.Vector3()
const shoulder=new T.Vector3()
const across=new T.Vector3()
const bar=new T.Vector3()
const wrist=new T.Vector3()
const around=new T.Vector3()
const spin=new T.Quaternion()
const seatAt={x:0,y:0,z:0}

const names:Record<ControlId,string>={
  height:'SEAT HEIGHT',recline:'SEAT RECLINE',slide:'SEAT SLIDE',column:'STEERING COLUMN',
}
const hints:Record<ControlId,string>={
  height:'drag ↕ / hold ↑↓',recline:'drag ↕ / hold ↑↓',slide:'drag ↕ / hold ↑↓',
  column:'drag ↕ rake · ↔ reach',
}
const order:ControlId[]=['height','recline','slide','column']

/**
 * The seating controls are hardware in the cabin rather than a menu. While the car
 * is driven from the seat, the reticle is cast against the four tagged lever boxes.
 * Holding one takes the left hand off the rim, walks the lever through its travel,
 * strains it against the car's own stops and returns the hand to wherever the rim
 * has ended up. The right hand stays on the wheel throughout.
 */
export class SeatAdjust{
  private mx=-1;private my=-1
  private px=0;private py=0
  private dx=0;private dy=0
  private pointer=-1
  private hover:ControlId|null=null
  private held:ControlId|null=null
  private axis:'up'|'side'='up'
  private pull=0
  private stuck=0
  private jolt=0
  private glow:Record<ControlId,number>={height:0,recline:0,slide:0,column:0}
  private speed:Record<ControlId,number>={height:0,recline:0,slide:0,column:0}
  private rig:Cockpit|null=null
  private kind:CarKind|null=null
  private label=document.getElementById('seatTag')
  private tag:[HTMLElement,HTMLElement,HTMLElement]|null=null
  private onMove=(e:PointerEvent)=>{
    // Under capture only the motion survives, so the aim becomes the centre of the
    // window and the mouse itself drives the lever.
    if(document.pointerLockElement){this.dx+=e.movementX;this.dy+=e.movementY}
    else{
      this.dx+=e.clientX-this.px;this.dy+=e.clientY-this.py
      this.px=this.mx=e.clientX;this.py=this.my=e.clientY
    }
  }
  private onDown=(e:PointerEvent)=>{
    if(e.button)return
    this.pointer=e.pointerId
    this.px=this.mx=e.clientX;this.py=this.my=e.clientY
  }
  private onUp=(e:PointerEvent)=>{if(e.pointerId===this.pointer)this.pointer=-1}
  private off=()=>{this.pointer=-1;this.dx=this.dy=0}
  constructor(private input:Controls){
    addEventListener('pointermove',this.onMove,{passive:true})
    addEventListener('pointerdown',this.onDown,true)
    addEventListener('pointerup',this.onUp,true)
    addEventListener('pointercancel',this.onUp,true)
    addEventListener('blur',this.off)
    if(this.label){
      const parts:HTMLElement[]=[]
      for(const kind of ['b','span','i']){
        const node=document.createElement(kind)
        this.label.appendChild(node)
        parts.push(node)
      }
      this.tag=[parts[0],parts[1],parts[2]]
    }
  }
  /** Once per frame, after the world has drawn and its matrices are current. */
  update(g:Game,camera:T.PerspectiveCamera,rig:Cockpit|null,dt:number){
    const car=g.ride
    if(!rig||!car){this.drop(true);return}
    // A setup saved for another body may not clear this one's roof or rim.
    if(this.kind!==car.kind){this.kind=car.kind;fitSeat(car.kind)}
    if(this.rig!==rig)this.enter(rig)
    if(!this.tag||document.hidden){this.hide();return}
    const kind=car.kind
    this.aim(rig,camera)
    this.holding()
    if(this.held)this.travel(this.held,kind,dt)
    else this.stuck=damp(this.stuck,0,9,dt)
    this.levers(dt)
    this.hand(kind,dt)
    this.readout(rig,camera)
    this.dx=this.dy=0
  }
  /** A fresh copy of an interior starts with its levers wound to the saved setup. */
  private enter(rig:Cockpit){
    this.rig=rig
    this.held=null
    this.hover=null
    this.pointer=-1
    this.pull=0
    this.stuck=0
    for(const id of order){
      leverAngle[id]=controlAngle(id)
      this.speed[id]=0
      this.glow[id]=0
    }
  }
  private drop(gone=false){
    this.held=null
    this.hover=null
    this.pointer=-1
    this.pull=0
    this.stuck=0
    if(gone)reach.weight=0
    if(gone)reach.on=null
    this.input.seatLock=false
    reach.held=false
    if(gone)this.rig=null
    this.hide()
  }
  /** The reticle, or the free cursor, against the tagged lever boxes and nothing else. */
  private aim(rig:Cockpit,camera:T.PerspectiveCamera){
    const locked=!!document.pointerLockElement
    const x=locked?innerWidth*.5:this.mx,y=locked?innerHeight*.5:this.my
    if(x<0||y<0){this.hover=null;return}
    ndc.set(x/innerWidth*2-1,-y/innerHeight*2+1)
    ray.setFromCamera(ndc,camera)
    // The boxes overlap slightly at the edges; the lever whose grip the aim is
    // actually closest to wins, whatever order the ray meets the boxes in.
    let best:ControlId|null=null,near=Infinity
    for(const hit of ray.intersectObjects(rig.picks,false)){
      hit.object.getWorldPosition(grip)
      const d=ray.ray.distanceSqToPoint(grip)
      if(d<near){near=d;best=hit.object.userData.control as ControlId}
    }
    this.hover=best
  }
  /** A pressed pointer, a held key, or a firm push of the look stick grabs a lever. */
  private holding(){
    const i=this.input
    const tilt=hypot(i.padLookX,i.padLookY)
    const want=this.pointer>=0||i.has('KeyL')||tilt>(this.held?latch:engage)
    // A grab is a single piece of hardware: dragging past the end of the travel
    // slides the cursor across the neighbouring lever, which must not steal the
    // hand mid-stroke. Let go and grab again to blend across to another.
    if(want&&!this.held&&this.hover)this.held=this.hover
    else if(!want&&this.held){
      this.held=null
      this.jolt=max(this.jolt,.4)
      this.stuck=0
      this.pull=0
    }
    i.seatLock=!!this.held
    reach.held=!!this.held
  }
  /** Pointer, keys and stick all arrive as a value delta on one axis of one control. */
  private travel(id:ControlId,kind:CarKind,dt:number){
    const i=this.input
    const up=controlUp[id]
    const side=controlSide[id]
    const held=(a:string,b:string)=>Number(i.has(a))-Number(i.has(b))
    const stroke=(f:SeatField,px:number)=>px*seatSpan[f]*2/seatDrag[f]
    const pad=(v:number)=>abs(v)<latch?0:Math.sign(v)*(abs(v)-latch)/(1-latch)*7
    let u=stroke(up,-this.dy)+held('ArrowUp','ArrowDown')*seatKey[up]*notch*dt+pad(-i.padLookY)*seatKey[up]*dt
    let v=0
    if(side)v=stroke(side,this.dx)+held('ArrowRight','ArrowLeft')*seatKey[side]*notch*dt+
      pad(i.padLookX)*seatKey[side]*dt
    const sideways=!!side&&abs(v)>abs(u)
    const field=sideways?side as SeatField:up
    const raw=(sideways?v:u)*controlSense[field]
    this.axis=sideways?'side':'up'
    if(!raw){this.stuck=damp(this.stuck,0,9,dt);return}
    this.pull=Math.sign(raw)
    const before=seat[field]
    const moved=nudgeSeat(field,before,raw,test(kind,field))
    seat[field]=moved.value
    // A refused request shows as resistance in the lever rather than a silent clamp.
    this.stuck=moved.blocked?min(1,this.stuck+abs(raw)*22+dt*3):damp(this.stuck,0,10,dt)
    if(moved.blocked&&abs(seat[field]-before)<1e-9)this.jolt=max(this.jolt,.55)
  }
  /** Each lever has mass: it arrives on a spring, settles, and flexes at its stop. */
  private levers(dt:number){
    const rig=this.rig
    const t=min(dt,.05)
    for(const id of order){
      const p=controlParts[id]
      // Straining past the hinge is the only place the refused request appears.
      const target=clamp(controlAngle(id)+(this.held===id?this.stuck*.12*this.pull:0),
        -p.travel*1.28,p.travel*1.28)
      let v=this.speed[id]
      v+=((target-leverAngle[id])*88-v*10.5)*t
      const a=clamp(leverAngle[id]+v*t,-p.travel*1.32,p.travel*1.32)
      this.speed[id]=v
      leverAngle[id]=a
      const mesh=rig?.levers[id] as T.Mesh|undefined
      if(!mesh)continue
      mesh.quaternion.setFromAxisAngle(hinge.set(p.hx,p.hy,p.hz),a)
      if(id==='column'){
        // Reach is wound on the stalk itself: twisting the barrel a little
        // past a quarter turn over its full travel.
        spin.setFromAxisAngle(bar.set(p.ax,p.ay,p.az),clamp(seat.reach/seatSpan.reach,-1,1)*1.1)
        mesh.quaternion.multiply(spin)
      }
      const lit=this.glow[id]=damp(this.glow[id],this.held===id||this.hover===id?1:0,8,dt)
      ;(mesh.material as T.MeshPhongMaterial).emissive.setRGB(lit*.13,lit*.17,lit*.22)
    }
  }
  /**
   * Publish where the reaching hand belongs. The rim, the shoulder and the lever all
   * move while the arm travels, so the target is rebuilt from the live pose every
   * frame instead of being baked when the grab began.
   */
  private hand(kind:CarKind,dt:number){
    const id=this.held
    if(id){
      const l=seatAnchor(kind,undefined,seat,seatAt)
      controlGrip(id,kind,undefined,seat,grip)
      shoulderAt(-1,shoulder)
      shoulder.x+=l.x;shoulder.y+=l.y;shoulder.z+=l.z
      // The wrist looks back at the shoulder, squared off against the bar it
      // wraps. Its fingers spread along the bar, so the back of the hand faces
      // out of the palm-down side: for the left hand that is local +X, which
      // must point away from the roof.
      across.copy(shoulder).sub(grip)
      controlAxis(id,hinge)
      across.addScaledVector(hinge,-across.dot(hinge))
      if(across.lengthSq()<1e-5)across.set(-grip.x,.6,-grip.z)
      across.normalize()
      wrist.crossVectors(across,hinge)
      if(wrist.y>0){hinge.negate();wrist.negate()}
      reach.on=id
      reach.side=-1
      reach.pose='lever'
      // The published pose chases the lever. A hand already travelling glides across
      // to a new control instead of teleporting onto it.
      if(reach.weight<.02){
        reach.x=grip.x;reach.y=grip.y;reach.z=grip.z
        reach.ux=across.x;reach.uy=across.y;reach.uz=across.z
        reach.bx=hinge.x;reach.by=hinge.y;reach.bz=hinge.z
      }else{
        reach.y=damp(reach.y,grip.y,13,dt)
        reach.x=damp(reach.x,grip.x,13,dt)
        reach.z=damp(reach.z,grip.z,13,dt)
        bar.set(damp(reach.bx,hinge.x,11,dt),damp(reach.by,hinge.y,11,dt),damp(reach.bz,hinge.z,11,dt))
        wrist.set(damp(reach.ux,across.x,11,dt),damp(reach.uy,across.y,11,dt),damp(reach.uz,across.z,11,dt))
        if(bar.lengthSq()<1e-9)bar.copy(hinge)
        bar.normalize()
        wrist.addScaledVector(bar,-wrist.dot(bar))
        if(wrist.lengthSq()<1e-9)wrist.copy(across).addScaledVector(bar,-across.dot(bar))
        if(wrist.lengthSq()<1e-9)wrist.set(-bar.z,0,bar.x)
        wrist.normalize()
        reach.bx=bar.x;reach.by=bar.y;reach.bz=bar.z
        reach.ux=wrist.x;reach.uy=wrist.y;reach.uz=wrist.z
      }
      // The arm target is the wrist: the palm sits one wrap radius back from
      // the bar so the fingers land around the handle itself.
      const c=wrapCenter.lever,s=reach.side
      around.crossVectors(wrist,bar).normalize()
      reach.x=grip.x-around.x*c.x*s-wrist.x*c.y
      reach.y=grip.y-around.y*c.x*s-wrist.y*c.y
      reach.z=grip.z-around.z*c.x*s-wrist.z*c.y
    }
    const want=id?1:0
    const w=reach.weight=damp(reach.weight,want,want?reaching:returning,dt)
    if(w<.004){reach.weight=0;reach.on=null}
    this.jolt=damp(this.jolt,0,6.5,dt)
    reach.shake=this.stuck*smooth(0,.3,w)+this.jolt*(1-smooth(.6,1,w))
  }
  /** Name, value and the way in, floating at the hardware itself. */
  private readout(rig:Cockpit,camera:T.PerspectiveCamera){
    const id=this.held??this.hover
    if(!id){this.drop();return}
    const [name,value,hint]=this.tag!
    const field=this.held===id&&this.axis==='side'?controlSide[id]??controlUp[id]:controlUp[id]
    const v=seat[field]*seatScale[field]
    name.textContent=names[id]
    value.textContent=`${abs(v).toFixed(seatUnits[field]==='°'?0:1)}${seatUnits[field]} ${seatWords[field][v<-.0001?1:0]}`
    hint.textContent=(this.held===id&&this.stuck>.04?'resisting · ':'')+hints[id]
    const mesh=rig.picks.find(p=>p.userData.control===id)
    if(!mesh){this.hide();return}
    mesh.getWorldPosition(grip)
    grip.y+=.06
    grip.project(camera)
    if(grip.z>1){this.hide();return}
    const label=this.label!
    // A lever near the edge of the frame still keeps its whole tag on screen.
    label.style.left=(clamp(grip.x,-.9,.9)+1)*50+'%'
    label.style.top=(1-clamp(grip.y,-.86,.86))*50+'%'
    label.hidden=false
    label.classList.toggle('held',!!this.held)
  }
  private hide(){if(this.label)this.label.hidden=true}
}

/** A pose stays legal while the driver remains clear of the car's own hardware. */
function test(kind:CarKind,field:SeatField){
  return (v:number)=>!seatClashes(kind,{...seat,[field]:v})
}
