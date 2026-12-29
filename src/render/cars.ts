import * as T from 'three'
import { clamp, cos, damp, distSq, max, min, mix, PI, sin, smooth, sq } from '../core/math'
import type { QualityControl } from './quality'
import type { Game } from '../sim/game'
import { models, steerLock } from '../sim/vehicle'
import type { Vehicle, CarKind } from '../sim/vehicle'
import type { Materials } from './materials'
import {bodyHeight,CarLibrary,seatRig,skylineCar} from './car-model'
import type {Cockpit} from './car-model'
import {accessLayout} from '../sim/access'
import {BONNET,BOOT,DOOR_L,DOOR_R,lidAngles} from '../sim/lids'
import {seat} from '../sim/seat'
import {controlAngle,controlParts,controls,helmState,seatAnchor,steeringAngle,steeringColumn,steeringTilt} from './driver-pose'
import type {ControlId} from './driver-pose'
import {aimShiftHand,clearShiftHand,gearGate,knobAt,shiftSlide,shiftWeight} from './shifter'
import {plateGeometry,letterPlate,registration} from './registration'
import {rgb} from './mesh'
import {militaryTrim,TankView} from './action/reinforcements'
import {HelicopterView} from './action/helicopter'
import {Wrecks} from './action/wrecks'
import {DamageSkin} from './deformation'
import {LooseTrim,TrimRig,trimName} from './parts'
import {partCount} from '../sim/parts'

// Moulded reflectors use the lens's local coordinates. Fade the fine ridges
// before they become smaller than a pixel at normal driving distance.
function lensMaterial(){
  const lens=new T.MeshPhongMaterial({vertexColors:true,shininess:92,specular:0xab8792})
  lens.onBeforeCompile=s=>{
    s.vertexShader='varying vec2 vLens;\n'+s.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vLens=position.xy;
    `)
    s.fragmentShader='varying vec2 vLens;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
      vec2 cell=abs(vLens)*vec2(18.,33.);
      vec2 q=sin(cell*6.2831853);
      vec2 k=1.-smoothstep(vec2(.24),vec2(.58),fwidth(cell));
      float prisms=1.+.14*q.x*k.x+.26*q.y*k.y;
      float spread=.79+.21*cos(vLens.x*41.);
      outgoingLight=outgoingLight*.53+diffuseColor.rgb*prisms*spread*.79;
      #include <opaque_fragment>
    `)
  }
  return lens
}

const columnAxis=new T.Vector3()
const xAxis=new T.Vector3(1,0,0)
const tiltQuat=new T.Quaternion(),spinQuat=new T.Quaternion()
const hub={x:0,y:0,z:0,tilt:0},seatPoint={x:0,y:0,z:0}
const gate={x:0,z:0},knob={x:0,y:0,z:0,rx:0,rz:0}
class CarObject {
  root=new T.Group()
  frame=new T.Group()
  body:T.Group
  wheels:{pivot:T.Group;wheel:T.Group;simple:T.Group;z:number}[]=[]
  paint:T.Mesh
  tail:T.Mesh
  private lamps:T.Mesh|null=null
  private lampFixed:T.Material
  private lampDead:T.Material
  private cabinKey=0
  private steering?:T.Object3D
  /** What the rim is actually showing. It chases the rack from behind the hands
   * rather than leading them, and it stops when nobody is holding it. */
  private rim=0
  private plate:T.Mesh
  private plateId=-1
  private plateBuffer?:T.BufferGeometry
  readonly skin=new DamageSkin()
  private trim=new TrimRig()
  private trimPaint:T.Mesh[]=[]
  private fittings:(T.Group|undefined)[]=[]
  private copies=new Map<number,T.Group>()
  private doorPaint?:T.Mesh
  /** Every mesh flagged as wearing this car's paint (imported bodies merge
   * paint into many meshes, not just 'body'); recoloured each sync. */
  private paintMeshes:T.Mesh[]=[]
  private hinge?:T.Object3D
  /** Panels that swing: the pivots themselves, and the meshes that wear the car's paint. */
  private hood?:T.Object3D
  private boot?:T.Object3D
  private lidPaint:T.Mesh[]=[]
  cockpit:Cockpit|null=null
  private gearReady=false
  private gear=0
  private reverse=false
  private shiftT=-1
  private shiftFrom={x:0,z:0}
  private shiftTo={x:0,z:0}
  private brakePedal=0
  private pedalTime=0
  private layout:ReturnType<typeof accessLayout>
  constructor(public model:CarKind,readonly library:CarLibrary,private loose:LooseTrim) {
    const {width,wheelbase,radius}=models[model]
    this.layout=accessLayout(model)
    const template=library.template(model)
    // The loose copies come off the untorn template rather than this car's own copy. The
    // copy's panels are the ones the dent stamping swaps for a writable clone, and a shard
    // lying on the street has no business holding a buffer that may be released under it.
    for(let i=0;i<partCount;i++)this.fittings[i]=template.getObjectByName(trimName(i)) as T.Group|undefined
    this.body=template.clone()
    this.copies.set(0,this.body)
    this.trim.bind(this.body)
    this.trimPaint=this.trim.paints()
    // Key zero is the ordinary outside cabin and never passes through useCabin, so
    // the rim has to be collected here or a nearby car shows a wheel that cannot turn.
    this.steering=this.body.getObjectByName('Steering wheel')
    this.paint=this.body.getObjectByName('body') as T.Mesh
    this.collectPaintMeshes(this.body)
    this.readLids(this.body)
    this.tail=this.body.getObjectByName('tail') as T.Mesh
    this.tail.material=lensMaterial()
    // The lamp lenses share one unlit material across the fleet, so a burned-out
    // headlight needs this car's own dark clone rather than a tint on the master.
    this.lamps=this.body.getObjectByName('lights') as T.Mesh|null
    const lensMat=(this.lamps?.material??new T.MeshBasicMaterial()) as T.Material
    this.lampFixed=lensMat
    this.lampDead=lensMat.clone()
    ;(this.lampDead as T.MeshBasicMaterial).color.setHex(0x1b1714)
    this.plate=new T.Mesh(plateGeometry(model,bodyHeight(model),models[model].length),library.plate)
    this.plate.name='Registration'
    this.plate.position.y=-.41
    this.plate.receiveShadow=true
    this.frame.add(this.plate)
    this.root.add(this.frame)
    this.frame.add(this.body)
    for(const x of [-1,1])for(const z of [-1,1]) {
      const pivot=new T.Group()
      pivot.position.set(x*(width*.5-radius*.322),radius,z*wheelbase*.5)
      const wheel=library.wheels.get(model)!.clone()
      const simple=library.simple.get(model)!.clone()
      if(x<0)wheel.rotation.y=simple.rotation.y=PI
      pivot.add(wheel,simple)
      this.root.add(pivot)
      this.wheels.push({pivot,wheel,simple,z})
    }
  }
  /** Collect every mesh the template flagged as wearing this car's paint. */
  private collectPaintMeshes(body:T.Group){
    this.paintMeshes.length=0
    body.traverse(o=>{
      if(o instanceof T.Mesh&&o.userData.paint)this.paintMeshes.push(o)
    })
  }
  /** Re-read the swinging panels: a different body copy carries different pivots. */
  private readLids(body:T.Group){
    this.hood=body.getObjectByName('Hood')??undefined
    this.boot=body.getObjectByName('Boot')??undefined
    this.lidPaint.length=0
    for(const pivot of [this.hood,this.boot])for(const mesh of pivot?.children??[])
      if(mesh instanceof T.Mesh)this.lidPaint.push(mesh)
  }
  /**
   * Which way the one door leaf a body copy carries is pointing.
   *
   * The templates are built with a hinge cut into one flank only, so the side that is
   * further open takes the leaf and the other stays painted into the body. Both channels
   * are still simulated, which is why a door can be handed from one side to the other.
   */
  private leaf(c:Vehicle){
    return c.lids[DOOR_L]>c.lids[DOOR_R]?-1:1
  }
  private useCabin(side:number,inside:boolean) {
    // Keep the normal body and both hinged versions in the existing pool.
    // The articulated variant is built lazily, only when seen from inside.
    const key=side+(inside?3:0)
    if(key===this.cabinKey)return
    this.cabinKey=key
    const oldTail=this.tail.material
    this.body.removeFromParent()
    let next=this.copies.get(key)
    if(!next){
      next=this.library.template(this.model,side,inside).clone()
      this.copies.set(key,next)
    }
    this.body=next
    this.frame.add(next)
    this.paint=next.getObjectByName('body') as T.Mesh
    this.hinge=next.getObjectByName('Hinge')
    this.collectPaintMeshes(next)
    this.readLids(next)
    this.steering=next.getObjectByName('Steering wheel')
    this.cockpit=seatRig(next)
    this.gearReady=false
    this.doorPaint=next.getObjectByName('door-body') as T.Mesh|undefined
    this.tail=next.getObjectByName('tail') as T.Mesh
    this.tail.material=oldTail
    this.lamps=next.getObjectByName('lights') as T.Mesh|null
    // A different copy of the model carries different pivots, so the trim is re-read and
    // the panels that wear the car's colour are collected again.
    this.trim.bind(next)
    this.trimPaint=this.trim.paints()
  }
  sync(c:Vehicle,night:number,cheap:boolean,g:Game,inside:boolean) {
    const rider=g.jobs.sunline.rider
    const a=g.access?.car===c?g.access:rider?.car===c&&rider.open>0?rider:null
    const ajar=!a&&(c.lids[DOOR_L]>0.02||c.lids[DOOR_R]>0.02)?this.leaf(c):0
    this.useCabin(a?.side??ajar,inside)
    if(this.steering){
      // The rim hangs off the column's hinge, so tilt and reach move it exactly
      // the way the arm solver and the eye read them.
      const at=steeringColumn(c.kind,this.layout,seat,hub)
      this.steering.position.set(at.x,at.y,at.z)
      // The rim is turned by the driver's hands, not by a clock. steering.ts advances
      // the rack only while a grip owns the rim and pins it when nobody does, so the
      // mesh takes that angle straight — no chase, no lag — and always sits under the
      // fingers the arm solver was handed the same frame.
      this.rim=c===g.ride?helmState.rim:steeringAngle(c)
      tiltQuat.setFromAxisAngle(xAxis,seat.tilt)
      spinQuat.setFromAxisAngle(columnAxis.set(0,-sin(steeringTilt(c.kind)),cos(steeringTilt(c.kind))),this.rim)
      this.steering.quaternion.copy(tiltQuat).multiply(spinQuat)
    }
    if(this.cockpit){
      const at=seatAnchor(c.kind,this.layout,seat,seatPoint)
      this.cockpit.anchor.position.set(at.x,at.y,at.z)
      this.cockpit.back.rotation.x=seat.recline
      const kit=this.cockpit
      if(kit.shifter){
        // Walk the lever through the gate on every gear change and carry the
        // right hand to the knob and back while it moves.
        const reverse=c.speed<-.1
        gearGate(c.gear,reverse,gate)
        if(!this.gearReady){
          this.gearReady=true
          this.gear=c.gear
          this.reverse=reverse
          this.shiftFrom.x=this.shiftTo.x=gate.x
          this.shiftFrom.z=this.shiftTo.z=gate.z
          this.shiftT=-1
        }else if(c.gear!==this.gear||reverse!==this.reverse){
          const p=this.shiftT<0?1:shiftSlide(g.time-this.shiftT)
          this.shiftFrom.x=mix(this.shiftFrom.x,this.shiftTo.x,p)
          this.shiftFrom.z=mix(this.shiftFrom.z,this.shiftTo.z,p)
          this.shiftTo.x=gate.x
          this.shiftTo.z=gate.z
          this.shiftT=g.time
          this.gear=c.gear
          this.reverse=reverse
        }
        const slide=this.shiftT<0?1:shiftSlide(g.time-this.shiftT)
        knobAt(c.kind,mix(this.shiftFrom.x,this.shiftTo.x,slide),mix(this.shiftFrom.z,this.shiftTo.z,slide),knob)
        kit.shifter.rotation.set(knob.rx,0,knob.rz)
        if(inside)aimShiftHand(c,this.shiftT<0?0:shiftWeight(g.time-this.shiftT),knob.x,knob.y,knob.z)
        else clearShiftHand(c)
      }
      const dt=clamp(g.time-this.pedalTime,0,.05)
      this.pedalTime=g.time
      this.brakePedal=damp(this.brakePedal,c.brake?1:0,14,dt)
      if(kit.brake)kit.brake.rotation.x=this.brakePedal*.085
      if(kit.gas)kit.gas.rotation.x=clamp(c.throttle,0,1)*.11
    }else clearShiftHand(c)
    const near=distSq(g.p,c)
    this.skin.sync(c,this.body,this.plate,near<169?2:near<900?1:0)
    // What the last crash did to the trim: a hanging fitting droops on its own pivot, and
    // a missing one is hidden while a copy of it goes skidding down the street.
    this.trim.apply(c)
    for(const slot of this.trim.broke){
      const fitting=this.fittings[slot]
      if(fitting)this.loose.spawn(fitting,c,max(4.5,c.impact),slot)
    }
    for(const slot of this.trim.recalled)this.loose.forget(c.id,slot)
    const plateId=c.owner?-c.id:c.id
    if(this.plateId!==plateId||this.plateBuffer!==this.plate.geometry){
      this.plateBuffer=this.plate.geometry
      this.plateId=plateId
      letterPlate(this.plate.geometry,registration(c.id,c.owner,c.kind))
    }
    const leaf=this.leaf(c),panel=leaf<0?DOOR_L:DOOR_R
    // During an animation the access sequence owns the leaf outright; otherwise the
    // panel sits where the sim left it, against whatever stop it found.
    if(this.hinge)this.hinge.rotation.y=a?a.rotation:leaf*c.lids[panel]*c.lidLimit[panel]
    if(this.hood)this.hood.rotation.x=c.lids[BONNET]*c.lidLimit[BONNET]
    if(this.boot)this.boot.rotation.x=-c.lids[BOOT]*c.lidLimit[BOOT]
    this.root.position.set(c.x,c.y,c.z)
    this.root.rotation.y=-c.h
    this.frame.position.y=.41+c.bounce
    this.body.position.y=-.41
    this.frame.rotation.set(-c.pitch,0,-c.roll)
    this.paint.material=this.library.paint(c.color)
    for(const mesh of this.paintMeshes)mesh.material=this.paint.material
    if(this.doorPaint)this.doorPaint.material=this.paint.material
    // A bumper cover and the skin of a mirror are body colour, so they move over with it.
    for(const mesh of this.trimPaint)mesh.material=this.paint.material
    // A bonnet is steel with the same finish as the wing beside it, so the panels that
    // open are painted with the body rather than given a material of their own.
    for(const mesh of this.lidPaint)mesh.material=this.paint.material
    const tail=this.tail.material as T.MeshPhongMaterial
    const lit=c.role==='parked'||c.role==='loose'||g.garage.active&&c.id===g.ride?.id?0:max(night,g.rain*.46)
    // A crushed rear snaps the filament harness; a smashed nose kills the beams.
    const rears=min(1,max(c.panels[4],c.panels[5]))
    tail.color.setScalar((c.brake?6.42:.62+lit*2.13)*(1-.94*smooth(.16,.82,rears)))
    if(this.lamps)this.lamps.material=max(c.panels[0],c.panels[1])>.62?this.lampDead:this.lampFixed
    for(let i=0;i<4;i++){
      const {pivot,wheel,simple,z}=this.wheels[i]
      wheel.visible=!cheap
      simple.visible=cheap
      // The tyre stays on the street while the sprung body rides above it.
      pivot.position.y=c.model.radius+(c.wheelY[i]??0)
      pivot.rotation.y=z===-1?-steerLock(c.model)*c.steer:0
      wheel.rotation.x=simple.rotation.x=-c.wheel-(z>0?c.rearSpin:0)
    }
  }
}
export class Contacts {
  mesh:T.InstancedMesh
  private matrix=new T.Matrix4()
  private scale=new T.Vector3()
  constructor(m:Materials,max=1024){
    this.mesh=new T.InstancedMesh(new T.PlaneGeometry(1,1).rotateX(-PI/2),m.contact,max)
    this.mesh.frustumCulled=false
    this.mesh.renderOrder=2
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.mesh.count=0
  }
  reset(){this.mesh.count=0}
  add(x:number,y:number,z:number,h:number,w:number,d:number){
    if(this.mesh.count>=this.mesh.instanceMatrix.count)return
    this.matrix.makeRotationY(-h).scale(this.scale.set(w,1,d)).setPosition(x,y+.021,z)
    this.mesh.setMatrixAt(this.mesh.count++,this.matrix)
  }
  finish(){this.mesh.instanceMatrix.needsUpdate=true}
}

export class Cars {
  library:CarLibrary
  private wrecks=new Wrecks()
  private loose=new LooseTrim()
  private trimClock=0
  private tanks:TankView[]=[]
  private transports:T.Group[]=[]
  private helicopter?:HelicopterView
  root=new T.Group()
  near=new Map<number,CarObject>()
  private pool=new Map<CarKind,CarObject[]>()
  private groups=new Map<CarKind,T.InstancedMesh>()
  private skyline=new Map<CarKind,T.InstancedMesh>()
  private batches:T.InstancedMesh[]=[]
  private matrix=new T.Matrix4()
  constructor(readonly m:Materials) {
    this.library=new CarLibrary(m)
    this.root.add(this.wrecks.root)
    this.root.add(this.loose.root)
    const farMat=new T.MeshPhongMaterial({vertexColors:true,shininess:60,specular:0x626568})
    // Each low-detail model stays a single instanced draw. Its vertex tags
    // retain glass, chrome, bodywork and lamp response through the LOD transition.
    farMat.onBeforeCompile=s=>{
      s.uniforms.cityCube=m.env
      s.vertexShader='attribute float surfaceId; attribute vec2 trafficLights; varying vec3 vSurface;\n'+s.vertexShader.replace('#include <color_vertex>',`
        vColor=color;
        vSurface=vec3(.0);
        if(surfaceId==1.){
          vColor*=instanceColor;
          vSurface.xy=vec2(.107,.52);
        }else if(surfaceId==2.)vSurface.xy=vec2(.324,.61);
        else if(surfaceId==3.)vSurface.xy=vec2(.36,.76);
        else if(surfaceId==4.)vSurface.z=.48+trafficLights.x;
        else if(surfaceId==5.)vSurface.z=.72+trafficLights.y;
      `)
      s.fragmentShader='uniform samplerCube cityCube; varying vec3 vSurface;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
        if(vSurface.x>0.){
          vec3 toEye=normalize(vViewPosition);
          vec3 dir=inverseTransformDirection(reflect(-toEye,normal),viewMatrix);
          float facing=max(0.,1.-abs(dot(toEye,normal)));
          outgoingLight=mix(outgoingLight,textureCube(cityCube,dir).rgb,mix(vSurface.x,vSurface.y,pow(facing,4.)));
        }
        outgoingLight+=diffuseColor.rgb*vSurface.z;
        #include <opaque_fragment>
      `)
    }
    m.fireLights?.receive(farMat)
    const batch=(geometry:T.BufferGeometry,near:boolean)=>{
      const mesh=new T.InstancedMesh(geometry,farMat,256)
      mesh.geometry.setAttribute('trafficLights',new T.InstancedBufferAttribute(new Float32Array(256*2),2).setUsage(T.DynamicDrawUsage))
      mesh.frustumCulled=false;mesh.castShadow=near;mesh.receiveShadow=near
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      mesh.setColorAt(0,new T.Color())
      mesh.instanceColor!.setUsage(T.DynamicDrawUsage)
      this.batches.push(mesh)
      this.root.add(mesh)
      return mesh
    }
    for(const kind of Object.keys(models) as CarKind[]) {
      this.pool.set(kind,[])
      this.groups.set(kind,batch(this.library.distant(kind),true))
      this.skyline.set(kind,batch(skylineCar(kind),false))
    }
  }
  /** The seat hardware of a car currently being seen from inside it. */
  cockpit(id:number){return this.near.get(id)?.cockpit??null}
  update(g:Game,contacts:Contacts,night:number,quality:QualityControl,inside=false) {
    const p=g.p
    const air=g.law.helicopter
    if(air&&!this.helicopter){
      this.helicopter=new HelicopterView(this.m)
      this.root.add(this.helicopter.root)
    }
    if(this.helicopter){
      this.helicopter.root.visible=!!air
      if(air)this.helicopter.update(air,night)
    }
    this.wrecks.start()
    for(const trim of this.transports)trim.visible=false
    for(const tank of this.tanks)tank.root.visible=false
    let tanks=0,transports=0
    const selected=new Set<number>()
    for(const mesh of this.batches)mesh.count=0
    const cutoff=sq(quality.standby?48:quality.cheap?23:quality.level==='performance'?49:quality.level==='balanced'?67:91)
    for(const c of g.autos){
      const d2=distSq(c,p)
      if (d2>sq(quality.settings.carFar) || (c!==g.ride&&!quality.visible(c,c.y+.86,max(3.2,c.model.length*.5+.44),quality.cheap?0:14)))continue
      const display=c===g.ride&&g.garage.preview?g.garage.preview:c
      const {length,width}=display.model
      if (d2<sq(92)) {
        contacts.add(c.x,c.y,c.z,c.h,width*1.58,length*1.33)
        if(d2<sq(26)){
          contacts.add(c.x,c.y,c.z,c.h,width*1.29,length*1.24)
          // A wide, soft cabin shadow alone leaves the tyres apparently floating.
          const lateral=width*.5-display.model.radius*.322
          const s=sin(c.h),b=cos(c.h),half=display.model.wheelbase*.5
          for(let i=0;i<4;i++){
            const l=i<2?-1:1,k=(i&1)?1:-1
            contacts.add(c.x+b*l*lateral-s*k*half,c.y+(c.wheelY[i]??0),c.z+s*l*lateral+b*k*half,c.h,.61,.95)
          }
        }
      }
      if(c.wreckedAt!==undefined){
        this.wrecks.add(c,this.library,!quality.cheap&&d2<sq(quality.settings.carNear))
        continue
      }
      if(c.service==='tank'){
        if(!this.tanks[tanks]){
          const tank=new TankView(this.m,this.tanks[0])
          this.root.add(tank.root)
          this.tanks.push(tank)
        }
        const tank=this.tanks[tanks++]
        tank.root.visible=true
        tank.update(c,d2<sq(quality.cheap?24:48),g.law.tanks.poses.get(c),g.time)
        continue
      }
      if(c.service==='military'){
        if(!this.transports[transports]){
          const trim=this.transports[0]?.clone()??militaryTrim(this.m)
          this.root.add(trim)
          this.transports.push(trim)
        }
        const trim=this.transports[transports++]
        trim.visible=true
        trim.position.set(c.x,c.y+c.bounce,c.z)
        trim.rotation.set(-c.pitch,-c.h,-c.roll,'YXZ')
      }
      if(c===g.ride || c===g.access?.car || d2<sq(quality.settings.carNear+(this.near.has(c.id)?3:0))) {
        let obj=this.near.get(c.id)
        if(obj&&obj.model!==display.kind) {
          obj.skin.clear()
          obj.root.removeFromParent()
          this.pool.get(obj.model)!.push(obj)
          obj=undefined
        }
        if (!obj) {
          obj=this.pool.get(display.kind)!.pop()??new CarObject(display.kind,this.library,this.loose)
          this.near.set(c.id,obj)
          this.root.add(obj.root)
        }
        selected.add(c.id)
        obj.sync(display,night,quality.cheap||d2>sq(13.85),g,inside&&c===g.ride)
      }else {
        const mesh=(d2<cutoff?this.groups:this.skyline).get(c.kind)!
        if(mesh.count>=mesh.instanceMatrix.count)continue
        const i=mesh.count++
        const lamps=c.role==='parked'||c.role==='loose'?0:max(night,g.rain*.57)
        mesh.geometry.getAttribute('trafficLights').setXY(i,lamps*2.78,c.brake?5.2:lamps*1.68)
        this.matrix.makeRotationY(-c.h).setPosition(c.x,c.y,c.z)
        mesh.setMatrixAt(i,this.matrix)
        mesh.setColorAt(i,rgb(c.color))
      }
    }
    this.wrecks.finish()
    for (const [id,obj] of this.near)if(!selected.has(id)) {
      this.near.delete(id)
      obj.skin.clear()
      obj.root.removeFromParent()
      this.pool.get(obj.model)!.push(obj)
    }
    // Loose trim is scenery, so it is integrated against the render clock rather than the
    // simulation's fixed step, and clamped the same way the pedals are.
    const span=clamp(g.time-this.trimClock,0,.05)
    this.trimClock=g.time
    this.loose.update(span,g.city,g.p)
    for(const m of this.batches) {
      m.visible=m.count>0
      if(!m.count)continue
      m.instanceMatrix.needsUpdate=true
      m.instanceColor!.needsUpdate=true
      m.geometry.getAttribute('trafficLights').needsUpdate=true
    }
  }
}
