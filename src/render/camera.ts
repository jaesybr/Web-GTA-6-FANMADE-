import * as T from 'three'
import { abs, angle, clamp, cos, damp, dampAngle, hypot, max, min, mix, PI, sin, smooth, TAU, translate } from '../core/math'
import {RoadCamera} from './road-camera'
import {SurfCamera} from './surf-camera'
import {clipAircraft,FlightCamera} from './flight-camera'
import {bikeCrouch} from './bike-pose'
import {clipCourse} from '../world/cut-through'
import {clipOrla,inLobby,inSuite,suiteCeiling,suiteY} from '../world/orla'
import {clipYard} from '../world/pomelo'
import {clipCanopy} from '../world/pearl'
import {wheel} from '../world/pier'
import { inShop } from '../world/sunstop'
import type { Game } from '../sim/game'
import type { Controls } from '../core/input'
import type { CarKind } from '../sim/vehicle'

// Measured from the centre of each car. The driver moves relative to
// that point when a model has an unusually long or short passenger cell.
const carViews:Partial<Record<CarKind,{near:number,wide:number,bonnet:number}>>={
  limo:{near:8.43,wide:11.35,bonnet:-2.15},
  hatch:{near:5.7,wide:8.74,bonnet:-.553},
  muscle:{near:7.02,wide:10.13,bonnet:-1.066},
  trail:{near:6.54,wide:9.68,bonnet:-.76},
  crossover:{near:6.95,wide:10.15,bonnet:-1.154},
  hardtop:{near:7.09,wide:10.32,bonnet:-1.07},
  lander:{near:7.36,wide:10.68,bonnet:-1.026},
  compact:{near:6.29,wide:9.61,bonnet:-1.024},
}

export class FollowCamera {
  view=new T.PerspectiveCamera(58,1,.085,960)
  yaw=0
  pitch=.118
  zoom=0
  mode=0
  hold=0
  private distance=6.08
  private hotelArrival=0
  private height=2.34
  private shoulder=0
  private recenter=0
  private footPivot=new T.Vector3()
  private footReady=false
  private drive=true
  private hood=false
  carPOV=false
  private carModes=true
  private returnToSeat=false
  private driver=new RoadCamera()
  bikePOV=false
  pilotPOV=false
  private surfing=false
  private surf=new SurfCamera()
  private flying=false
  private flight=new FlightCamera()
  private onWheel=false
  private swim=0
  private inWorkshop=false
  private savedMode=0
  private getObstruction=1
  private focus=new T.Vector3()
  private position=new T.Vector3()
  private euler=new T.Euler(0,0,0,'YXZ')
  nextMode() {
    this.returnToSeat=false
    this.mode=(this.mode+1)%(this.carModes?4:3);this.zoom=0;this.hold=0;this.recenter=0
    if(this.onWheel){
      this.yaw=this.mode===1?PI/2:-PI*.412
      this.pitch=.181
    }
  }
  look(input:Controls,dt:number) {
    if(this.carPOV&&this.mode===3){
      this.driver.look(input.lookX,input.lookY,input.wheel)
      input.lookX=input.lookY=input.wheel=0
      return
    }
    if(input.lookX || input.lookY) {
      this.hold=2.4
      // Mouse look owns the camera briefly; then a moving runner gently
      // recentres behind the player, the way an open-world chase camera does.
      this.recenter=1.2
      this.yaw=angle(this.yaw+input.lookX)
      this.pitch=clamp(this.pitch+input.lookY,-.55,1.12)
      input.lookX=input.lookY=0
    }
    if(input.wheel) {
      this.zoom=clamp(this.zoom+input.wheel*.48,-1.6,3.5)
      input.wheel=0
    }
    this.hold=max(0,this.hold-dt)
  }
  update(g:Game,input:Controls,dt:number,instant=false) {
    const bike=g.bikes.active,c=g.ride??bike
    this.carModes=!!g.ride&&!g.access&&!g.garage.active&&!g.wheel.active&&!g.flight.active&&!g.surf.active&&!bike
    if(!this.carModes&&this.mode===3){
      this.mode=0
      this.returnToSeat=true
    }
    if(bike||g.flight.active||g.surf.active||g.wheel.active)this.returnToSeat=false
    if(this.carModes&&this.returnToSeat){
      this.mode=3
      this.returnToSeat=false
    }
    const inside=this.carModes&&this.mode===3
    if(inside!==this.carPOV){
      this.carPOV=inside
      this.driver.leave()
      this.yaw=g.p.h;this.pitch=.118;this.hold=this.zoom=this.recenter=0
      instant=true
    }
    this.bikePOV=!!bike&&!g.bikes.mounting&&this.mode===2
    const p=g.p
    if(this.hotelArrival!==g.hotel.arrival){
      this.hotelArrival=g.hotel.arrival
      this.yaw=p.h;this.pitch=.13;this.hold=this.zoom=this.recenter=0
      this.height=p.y+1.82
      instant=true
    }
    if(g.hotel.round){
      // A steady view across the decks. Leave the skyline in the open
      // part of the screen and the travelling notes on the right.
      const view=this.view,wide=view.aspect>=1
      this.yaw=-PI/2;this.pitch=.125;this.hold=.61
      view.position.set(p.x+3.52,p.y+2.22,p.z-.62)
      view.lookAt(p.x-7.6,p.y+(wide?1.37:.31),p.z-(wide?2.41:0))
      view.fov=wide?54:75
      view.updateProjectionMatrix()
      view.updateMatrixWorld()
      return
    }
    if(g.garage.active){
      const view=this.view
      if(!this.inWorkshop){
        this.inWorkshop=true
        this.yaw=.876
        this.pitch=.195
        this.zoom=0
      }
      this.pitch=clamp(this.pitch,.045,.562)
      this.zoom=clamp(this.zoom,-1.35,1.65)
      const aspect=view.aspect
      const portrait=aspect<1
      const r=5.98
      const target=p.y+(g.garage.preview?.model.height??1.47)*.594
      const d=r*cos(this.pitch)
      view.position.set(p.x-sin(this.yaw)*d,target+r*sin(this.pitch),p.z+cos(this.yaw)*d)
      view.lookAt(p.x,target,p.z)
      view.updateMatrixWorld()
      // Frame the actual envelope, accounting for the near bumper appearing
      // larger than the far bumper on an oblique view. The bay faces west.
      const display=g.garage.preview??g.home,model=display.model
      // Allow for the mirrors even in an end-on portrait orbit.
      const custom=carViews[display.kind]
      const halfWidth=model.width*.5+(custom?.22:0)
      const halfLength=model.length*.5+(custom?.11:.095)
      let left=Infinity,right=-Infinity,top=-Infinity,bottom=Infinity
      for(const i of [-1,1])for(const j of [-1,1])for(const k of [0,1]){
        const q=this.focus.set(p.x+i*halfLength,p.y+k*model.height,p.z+j*halfWidth)
        q.applyMatrix4(view.matrixWorldInverse)
        const factor=-r/q.z
        left=min(left,q.x*factor);right=max(right,q.x*factor)
        bottom=min(bottom,q.y*factor);top=max(top,q.y*factor)
      }
      const sidebar=portrait?0:clamp(335/window.innerWidth,.31,.375)
      const aimX=.5+sidebar*.5,aimY=portrait?.273:.523
      const width=max((right-left)/(.891-sidebar),(top-bottom)*aspect/(portrait?.36:.709),portrait?5.3:8.52)+this.zoom
      view.fov=Math.atan(width/(2*r*aspect))*360/PI
      view.setViewOffset(aspect,1,(.5-aimX+(left+right)*.5/width)*aspect,.5-aimY-(top+bottom)*.5*aspect/width,aspect,1)
      return
    }
    if(this.inWorkshop){
      this.inWorkshop=false
      this.view.clearViewOffset()
      this.yaw=p.h;this.pitch=.118;this.zoom=0;this.hold=this.recenter=0
      instant=true
    }
    if(g.wheel.active){
      if(!this.onWheel) {
        this.onWheel=true;this.savedMode=this.mode
        this.mode=0;this.yaw=-PI*.412;this.pitch=.181;this.zoom=0;this.hold=0
      }
      const view=this.view
      const at=g.hero
      if(this.mode===0){
        const radius=clamp(9.66+this.zoom,7,14)
        const y=this.yaw
        view.position.set(at.x-sin(y)*radius,max(2.16,at.y+1.08+sin(this.pitch)*radius),at.z+cos(y)*radius)
        view.lookAt(at.x,at.y+1.1,at.z)
      }else if(this.mode===1){
        const yaw=this.yaw,pitch=this.pitch
        view.position.set(at.x+1.72,at.y+1.44,at.z)
        this.euler.set(-pitch,-yaw,0,'YXZ')
        view.quaternion.setFromEuler(this.euler)
      }else{
        view.position.set(wheel.x+49,17+at.y*.265,wheel.z+sin(g.time*.104)*17)
        view.lookAt(wheel.x,wheel.y+(at.y-wheel.y)*.09,at.z*.42+wheel.z*.58)
      }
      view.fov=this.mode===1?66:53
      view.updateProjectionMatrix()
      view.updateMatrixWorld()
      return
    }
    if(this.onWheel){
      this.onWheel=false
      this.mode=this.savedMode
      this.yaw=PI/2;this.pitch=.118;this.hold=this.zoom=this.recenter=0
      instant=true
    }
    if(this.surfing!==!!g.surf.active){
      this.surfing=!!g.surf.active
      this.yaw=p.h;this.pitch=.118;this.hold=this.zoom=this.recenter=0
      this.swim=g.hero.swimming?1:0
      this.height=p.y+1.38
      instant=true
    }
    if(this.surfing){
      this.surf.update(this,g,input,dt,instant)
      return
    }
    if(this.flying!==g.flight.active){
      this.flying=g.flight.active
      this.yaw=p.h;this.pitch=.118;this.hold=this.zoom=this.recenter=0
      this.pilotPOV=false
      instant=true
    }
    if(this.flying){
      this.pilotPOV=this.flight.update(this,g,input,dt,instant)
      return
    }
    if(this.carPOV&&g.ride){
      this.yaw=this.driver.update(this.view,g.ride,dt,input.has('KeyB'),g.combat.lean)
      input.sight=undefined
      return
    }
    // Cut cleanly between the hood and an exterior view so the lens never crosses the roof.
    const hood=this.bikePOV||!!g.ride&&this.mode===2
    if(this.hood!==hood){instant=true;this.hood=hood}
    const t=instant?2:dt
    const countdown=g.jobs.race.countdown
    const lineup=smooth(.24,3.56,countdown)
    const access=g.access
    const vehicle=access?.car??c
    const seat=bike?smooth(.08,.84,g.bikes.seat):c?1:access?.approaching?0:access?.seat??0
    const speed=c?hypot(c.vx,c.vz):0
    const velocity=smooth(5,39,speed)
    const mode=this.mode
    const back=input.has('KeyB')
    const moving=c&&speed>.5
    const afoot=!c&&!access
    const stride=afoot&&!g.hero.swimming?g.gait.move*smooth(2.4,7.6,g.gait.speed):0
    const run=clamp(g.gait.run,0,1)
    this.recenter=max(0,this.recenter-dt)
    if(this.drive!==!!c) {
      this.drive=!!c
      this.zoom=0
    }
    if(access&&!access.approaching&&this.hold===0){
      const swing=access.open*(1-smooth(.54,.983,access.progress))
      const heading=access.car.h-access.side*(.888*swing)
      this.yaw=dampAngle(this.yaw,heading,access.progress<.56?6.32:9.1,t)
      this.pitch=damp(this.pitch,.12+.048*swing,6.09,t)
    }
    if(c&&this.hold===0&&(moving||instant||g.combat.leaning||bike&&seat>.1)) {
      const lead=c.speed>3?clamp(c.sideSpeed*.014,-.25,.25):0
      // A drive-by swings the lens toward the open window so the lean-out
      // reads from the chase camera instead of hiding behind the roofline.
      const leanCam=g.combat.leaning?-g.combat.lean*.45:0
      this.yaw=dampAngle(this.yaw,p.h+lead+leanCam,mode===2?13:6.4+velocity*1.2,t)
      this.pitch=damp(this.pitch,(mode===1?.214:.12)-velocity*.018+(leanCam?.03:0),4.5,t)
    }
    if(!c&&(g.jobs.tide.stage==='grid'||g.jobs.cut.stage==='grid')){
      this.yaw=dampAngle(this.yaw,g.jobs.cut.active?PI:-PI/2,6.8,t)
      this.pitch=damp(this.pitch,.118,6,t)
    }
    const rider=g.jobs.sunline.rider
    const pickup=rider?.moving&&this.hold===0&&mode!==2&&!back?rider.camera:0
    // Leave space for the walk from the kerb, then arc around the open door.
    const walkIn=rider&&pickup?smooth(1.8,6.2,hypot(rider.x-p.x,rider.z-p.z))*pickup:0
    if(c&&pickup){
      this.yaw=dampAngle(this.yaw,c.h-1.018*pickup+.83*walkIn,8.1,t)
      this.pitch=damp(this.pitch,.12+.04*pickup+.184*walkIn,7,t)
    }
    if(c&&countdown>0&&this.hold===0&&mode!==2){
      this.yaw=dampAngle(this.yaw,c.h+lineup*.43,7,t)
      this.pitch=damp(this.pitch,.118-.072*lineup,8,t)
    }
    // GTA-style soft follow: after mouse look lets go, a runner moving within
    // the forward arc gently pulls the lens in behind their shoulders. Pure
    // strafes stay side-on (no orbit feedback) and aiming keeps the free camera.
    if(afoot&&this.hold===0&&this.recenter<=0&&!back&&g.combat.focus<.02&&g.hero.grounded&&stride>.08&&!(rider?.moving&&pickup>0)){
      const weight=smooth(.08,.86,cos(angle(p.h-this.yaw)))
      if(weight>0)this.yaw=dampAngle(this.yaw,p.h,(1.35+2.35*run)*weight*smooth(.06,.58,stride),t)
      this.pitch=damp(this.pitch,.118-.016*run,1.1,t)
    }
    if(hood) {
      this.yaw=dampAngle(this.yaw,p.h,16,t)
      this.pitch=damp(this.pitch,.081,8,t)
    }
    const yaw=angle(this.yaw+(back?PI:0))
    const wide=this.view.aspect<1
    const upstairs=!c&&inSuite(p)
    const hotel=!c&&!g.hotel.terrace(g)&&inLobby(p,.1)
    const indoor=!c&&(hotel||inShop(p,.1))
    const car=access?.car??g.ride
    const custom=car&&carViews[car.kind]
    const chase=custom?(mode===2&&c?custom.bonnet:mode===1?custom.wide-.85:custom.near-.55)
      :bike?(mode===1?7.83:5.45):(mode===1?9.05:mode===2&&c?-1.36:6.08)+((vehicle?.model.length??4.88)-4.88)*.44
    const foot=mode===1?5.15:mode===2?1.88:indoor?3.32:4.02
    const fall=g.falls.active.get(g.hero)
    const down=fall?smooth(.04,.52,fall.age)*(1-fall.rise):0
    const aim=c||back?0:g.combat.focus
    const d0=mix(foot+.56*down,chase,seat)+.512*(access?.open??0)
    const stridePull=afoot?stride*(mode===0?.46:.18):0
    const desired=d0+walkIn*1.83+this.zoom+stridePull+(mode===2?0:lineup*1.14)+(wide&&mode!==2?mix(1.25,3.7,seat):0)+(c&&mode!==2?velocity*1.16:0)
    this.distance=damp(this.distance,max(hood?(custom?custom.bonnet-.23:-2.1):bike?1.16+2.52*seat:c?4.68:1.16,mix(desired,wide?2.86:2.08,aim)),6.7+aim*6,t)
    this.swim=damp(this.swim,!vehicle&&g.hero.swimming?1:0,9,t)
    const standShoulder=(mode===2?.52:.565)*(1-.76*this.swim)
    const shoulder=mix(standShoulder,.14,seat)+pickup*.59
    const bulky=g.combat.kit.item.id==='rpg'||g.combat.kit.item.id==='molotov'
    const offsetAim=wide?(bulky?.54:.46):(bulky?.67:.605)
    this.shoulder=damp(this.shoulder,mix(shoulder,offsetAim,aim),8+aim*6,t)
    const h0=mix(1.82,bike?(mode===1?3.31:2.25):mode===1?3.58:mode===2&&c?c.model.height+.05:2.34+((vehicle?.model.height??1.34)-1.34)*.85,seat)
    const altitude=max(c?.y??(p.y-(g.hero.grounded?0:g.hero.vy*.016)-.72*down),-1.78)
    this.height=damp(this.height,altitude+mix(h0+max(0,this.zoom)*.225+velocity*.21-stride*.05,1.56,aim),g.hero.grounded||c?10.5:5.1,t)
    const basePitch=hood?.081:mode===1&&c?.214:.118
    let target=translate(p,yaw,0,this.shoulder)
    if(rider&&walkIn){
      target.x=mix(target.x,rider.x,.43*walkIn)
      target.z=mix(target.z,rider.z,.43*walkIn)
    }
    if(!c) {
      const clear=g.city.trace(p,target,altitude+1.45,.185,!indoor)
      if(clear<1)target=translate(p,yaw,0,this.shoulder*max(0,clear-.1))
    }
    if(access){
      target.x=mix(target.x,access.car.x,seat)
      target.z=mix(target.z,access.car.z,seat)
    }
    // The runner's camera pivot trails a few centimetres under acceleration:
    // weight comes from the lens catching up, not from sliding the character.
    if(afoot&&!g.hero.swimming){
      if(instant||!this.footReady){this.footPivot.set(target.x,0,target.z);this.footReady=true}
      else{
        const rate=aim>.01?26:max(9,15-5*stride)
        this.footPivot.x=damp(this.footPivot.x,target.x,rate,t)
        this.footPivot.z=damp(this.footPivot.z,target.z,rate,t)
      }
      target.x=this.footPivot.x;target.z=this.footPivot.z
    }else this.footReady=false
    // Aim closer to the surface during the crawl, including when zoomed in.
    const focusY=mix(altitude+mix(1.37,1.06,seat),p.y+1.38,this.swim)
    this.focus.set(target.x,focusY,target.z)
    const offset=this.pitch-basePitch
    const cameraPos=translate(target,yaw,-this.distance*cos(offset))
    const height=mix(this.height,focusY+.214*this.distance,this.swim)
    this.position.set(cameraPos.x,max(-.78,height+sin(offset)*abs(this.distance)),cameraPos.z)
    if(indoor)this.position.y=min(this.position.y,upstairs?suiteCeiling-.36:hotel?5.15:3.33)
    const hit=min(g.city.trace(this.focus,this.position,upstairs?suiteY+1.53:indoor?1.63:this.focus.y,.204,!indoor),
      clipCanopy(this.focus,this.position,.169),clipYard(this.focus,this.position,.169),
      clipCourse(this.focus,this.position,.169),clipOrla(this.focus,this.position,.169),clipAircraft(g.flight,this.focus,this.position))
    this.getObstruction=min(hit,damp(this.getObstruction,hit,7.4,t))
    this.position.lerpVectors(this.focus,this.position,clamp(this.getObstruction-.008,.03,1))
    if(!vehicle&&!g.hero.swimming&&!fall){
      // As the boom retracts, raise the lens and bring the shoulder offset
      // in proportion to the available distance. Check the line from the
      // actual head too, as it can cross a corner the offset boom misses.
      const reach=this.distance*this.getObstruction
      const offset=(target.x-p.x)*cos(yaw)+(target.z-p.z)*sin(yaw)
      const shift=max(0,offset-reach*min(.46,this.view.aspect*.288))
      this.position.x-=cos(yaw)*shift
      this.position.z-=sin(yaw)*shift
      this.position.y+=smooth(1.98,.32,reach)*.318
      this.focus.set(p.x,altitude+1.65,p.z)
      const safe=min(g.city.trace(this.focus,this.position,this.focus.y,.145,!indoor),
        clipCanopy(this.focus,this.position,.148),clipYard(this.focus,this.position,.148),
        clipCourse(this.focus,this.position,.148),clipOrla(this.focus,this.position,.148),clipAircraft(g.flight,this.focus,this.position))
      if(safe<1)this.position.lerpVectors(this.focus,this.position,safe)
    }
    if(afoot&&!fall&&!g.hero.swimming&&g.hero.grounded){
      // Grounded footfall bob, phase-locked to the planted gait, plus a breath
      // of lateral sway. Aiming and close zooms settle it almost completely.
      const amp=(.011+.022*run)*g.gait.move*(1-.82*aim)*clamp(this.distance/4,.45,1)
      const phase=g.gait.phase*TAU
      this.position.y+=sin(phase*2+.35)*amp
      const sway=sin(phase)*amp*.62
      this.position.x+=cos(yaw)*sway
      this.position.z+=sin(yaw)*sway
    }
    if(this.bikePOV&&bike){
      // Keep the horizon readable through turns while the lens follows
      // the rider forward over the tank and inward with the chassis.
      const lean=bikeCrouch(bike)
      const saddle=bike.model.seat
      const sport=bike.kind==='sport'
      const eyeY=saddle.y+(sport?.545:.697)+.12*cos(lean)
      const eyeZ=saddle.z-(sport?.075:.117)-.041*sin(lean)
      this.euler.set(bike.pitch,-bike.h,-bike.lean,'YXZ')
      this.position.set(0,eyeY,eyeZ).applyEuler(this.euler)
      this.position.x+=bike.x;this.position.z+=bike.z
      this.position.y+=bike.y+.085*(1-cos(bike.lean))
    }
    this.view.position.copy(this.position)
    const shake=g.shake
    this.view.position.y+=sin(g.time*48)*shake*.078
    const pitch=this.bikePOV&&bike?(back?.082:.254-velocity*.024)-bike.pitch*.37:this.pitch+(wide?.015:0)*(1-aim)+(c?-.022*velocity:0)-.09*aim+(g.ride?g.ride.pitch*.2:0)
    const roll=shake*.023*cos(g.time*45)+(bike?-bike.lean*(back?-1:1)*(this.bikePOV?.462:.127):g.ride?-g.ride.roll*.16:-g.gait.turn*.014*stride)
    this.euler.set(-pitch+.018*shake*sin(g.time*36),-yaw,roll,'YXZ')
    this.view.quaternion.setFromEuler(this.euler)
    if(!c)input.sight={x:this.position.x,y:this.view.position.y,z:this.position.z,pitch:pitch-.018*shake*sin(g.time*36)}
    else input.sight=undefined
    const fov=(this.bikePOV?79:c?mode===2?68:58:57-13*aim)+(wide?9:0)+velocity*10.5+stride*4.2*(1-aim)
    if(abs(fov-this.view.fov)>.01){
      this.view.fov=damp(this.view.fov,fov,7,t)
      this.view.updateProjectionMatrix()
    }
    this.view.updateMatrixWorld()
  }
}
