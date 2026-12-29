import {abs,along,bearing,clamp,cos,dampAngle,dist,distSq,max,min,mix,PI,sin,smooth,translate} from '../core/math'
import type {Point} from '../core/math'
import {openWater,pathLength,pathPoint} from '../world/roads'
import type {Game} from './game'
import {carHit,models,setSpeed} from './vehicle'
import type {CarKind,Vehicle} from './vehicle'
import {DOOR_L,DOOR_R} from './lids'
import {carSpecs,layoutOf} from './car-specs'

/** Local axes are +x across the car toward the passenger door, +z toward the trunk.
 * The procedural body uses the same front/back cuts and hinge as the motion. */
export function accessLayout(kind:CarKind) {
  const {width}=models[kind],w=width*.5,base=layoutOf(carSpecs[kind])
  return {...base,w,hingeX:w-.037,seatX:width*.2145}
}
type Layout=ReturnType<typeof accessLayout>
interface Site {
  side:number
  angle:number
  outside:Point
  route:Point[]
  length:number
}

const local=(c:Vehicle,x:number,z:number)=>translate(c,c.h,-z,x)
function clear(g:Game,c:Vehicle,p:Point,r:number,allowWater=false){
  if((openWater(p)&&!allowWater)||!g.city.isFree(p,r)||abs(g.city.ground(p)-c.y)>.83)return false
  for(const other of g.autos)if(other!==c&&distSq(other,p)<18&&carHit(other,p,r))return false
  return true
}
function swing(g:Game,c:Vehicle,l:Layout,side:number,allowWater=false){
  let available=0
  // Trace outer edge plus midpoint from the closed pose. A wall can limit the swing.
  for(let k=1;k<=8;k++) {
    const turn=.145*k
    for(const fraction of [.47,.82,1]){
      const reach=(l.back-l.front)*fraction
      const p=local(c,side*(l.hingeX+reach*sin(turn)),l.front+reach*cos(turn))
      if(!clear(g,c,p,.102,allowWater))return available
    }
    available=turn
  }
  return available
}
function approachPath(g:Game,c:Vehicle,l:Layout,side:number,outside:Point,from:Point=g.hero):Point[]|null{
  const start={x:from.x,z:from.z}
  const direct=[start,outside]
  const free=(points:Point[])=>{
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],count=Math.ceil(dist(a,b)/.226)
      for(let k=1;k<=count;k++) {
        const p=along(a,b,k/count)
        if(carHit(c,p,.309)||!clear(g,c,p,.309))return false
      }
    }
    return true
  }
  if(free(direct))return direct
  const startSide=(start.x-c.x)*cos(c.h)+(start.z-c.z)*sin(c.h)<0?-1:1
  const z=(start.z-c.z)*cos(c.h)-(start.x-c.x)*sin(c.h)
  for(const end of [z<0?-1:1,z<0?1:-1]) {
    const corner=end*(c.model.length*.5+.454)
    const endPoint=local(c,side*(l.w+.49),corner)
    const span=[start,endPoint,outside]
    if(free(span))return span
    if(startSide!==side) {
      span.splice(1,0,local(c,-side*(l.w+.49),corner))
      if(free(span))return span
    }
  }
  return null
}

/** How far a door on this side can actually go before it finds something solid. */
export const doorSwing=(g:Game,c:Vehicle,side:number)=>swing(g,c,accessLayout(c.kind),side)

/** Boarding and alighting use a real swing on the passenger side. The path
 * includes an optional walk around the bonnet or trunk if facing away. */
export function passengerSite(g:Game,c:Vehicle,from:Point) {
  const l=accessLayout(c.kind)
  const angle=swing(g,c,l,1)
  if(angle<.57)return null
  for(const gap of [.62,.455,.858]){
    const outside=local(c,l.w+gap,l.standZ)
    if(!clear(g,c,outside,.363))continue
    const route=approachPath(g,c,l,1,outside,from)
    if(!route)continue
    const length=pathLength(route)
    if(length<=16)return {angle,outside,route,length}
  }
  return null
}

function findSite(g:Game,c:Vehicle,enter:boolean,l:Layout):Site|null {
  let best:Site|null=null
  for(const side of [-1,1]) {
    // Bailing out of a floating car puts you in the water — that's allowed
    // when leaving; boarding from the water is not.
    const angle=swing(g,c,l,side,!enter)
    if(angle<.57)continue
    for(const gap of [.62,.455,.858]){
      const outside=local(c,side*(l.w+gap),l.standZ)
      if(!clear(g,c,outside,.363,!enter))continue
      const route=enter?approachPath(g,c,l,side,outside):[outside]
      if(!route)continue
      const length=pathLength(route)
      if(length>7.48)continue
      const candidate={side,angle,outside,route,length}
      if(!enter)return candidate
      if(!best||length+.19<best.length)best=candidate
      break
    }
  }
  return best
}

/** One continuous, reversible transition. The door, character and camera read
 * the same time source. The final seat or foot position is committed exactly once. */
export class VehicleAccess {
  age=0
  seat=0
  open=0
  pose=0
  turn=0
  reach=0
  slot=0
  approaching=false
  /** How far the panel was already off its stop when the animation took the leaf over. */
  private ajar=0
  readonly occupant:number|null
  readonly extra:number
  private released=false
  private setback=0
  private latched=false
  readonly walk:number
  readonly span:number
  get side(){return this.site.side}
  get rotation(){return this.open*this.site.angle*this.side}
  get duration(){return this.walk+this.span+this.extra}
  get dismount(){return this.extra?clamp((this.age-this.walk-this.span*.274)/this.extra):0}
  get progress(){return clamp((this.age-this.walk-this.extra*this.dismount)/this.span)}
  get standing(){
    if(!this.extra)return this.site.outside
    const shift=smooth(.117,.273,this.pose)*(1-smooth(.281,.491,this.pose))
    return translate(this.site.outside,this.car.h,-this.setback*shift)
  }
  // The occupant slides to the open side, plants their feet, then joins the crowd.
  get departing(){
    if(this.occupant===null||this.released)return
    const c=this.car,l=this.layout,t=this.dismount
    const slot=mix(-1,this.side,smooth(0,.395,t))
    const p=local(c,slot*l.seatX,l.seatZ)
    const weight=smooth(this.side===1?.389:.14,.901,t)
    const h=c.h+this.side*1.43*smooth(.092,.81,t)
    return {...along(p,this.site.outside,weight),h,weight,seed:this.occupant}
  }
  private release(g:Game){
    if(this.released||this.occupant===null)return
    this.released=true
    g.crowd.disembark(this.occupant,this.site.outside,this.car.h+this.side*1.43,g.autos)
  }
  private constructor(g:Game,readonly car:Vehicle,readonly entering:boolean,readonly layout:Layout,readonly site:Site){
    const panel=this.site.side<0?DOOR_L:DOOR_R
    // Take the leaf from wherever a hand left it and keep the panel and the
    // animation on one arc, otherwise boarding an open car snaps it shut and then
    // swings it back round again.
    this.ajar=entering?car.lids[panel]:0
    car.lidLimit[panel]=site.angle
    this.occupant=entering?car.driver:null
    this.extra=this.occupant===null?0:this.side===1?1.061:.87
    if(this.extra){
      car.driver=null
      for(const distance of [.97,.803,.58]){
        if(clear(g,car,translate(site.outside,car.h,-distance),.365)){
          this.setback=distance;break
        }
      }
    }
    this.walk=entering?site.length/4.57:0
    this.span=(entering?1.34:1.26)+(this.side===1?.18:0)
    this.approaching=this.walk>.018
    this.seat=this.pose=entering?0:1
    this.slot=entering?this.side:-1
    setSpeed(car,0)
    car.spin=car.yawRate=car.steer=car.throttle=0
    // A driver change settles the tyres too, so the next occupant does not
    // inherit a loaded burnout revving the car away from a standstill.
    car.rearSpin=car.burn=0
    car.brake=true
    car.role='player'
    g.ride=null
    g.nearby=null
    g.horn=false
    g.hero.grounded=true;g.hero.swimming=false;g.hero.vy=g.hero.speed=0
    this.tick(g,0)
  }
  static begin(g:Game,c:Vehicle,entering:boolean) {
    const layout=accessLayout(c.kind)
    const site=findSite(g,c,entering,layout)
    if(!site)return null
    return new VehicleAccess(g,c,entering,layout,site)
  }
  tick(g:Game,dt:number){
    const c=this.car,h=g.hero,l=this.layout
    this.age+=dt
    setSpeed(c,0)
    c.yawRate=0;c.roll*=.886;c.pitch*=.869;c.bounce*=.852
    c.y=mix(c.y,g.city.ground(c),clamp(dt*9))
    if(this.age<this.walk){
      const s=this.site.length*(this.age/this.walk)
      const p=pathPoint(this.site.route,s)
      const a=pathPoint(this.site.route,min(this.site.length,s+.3))
      h.h=dampAngle(h.h,bearing(p,a),19,dt)
      h.x=p.x;h.z=p.z;h.y=g.city.ground(p)
      h.speed=4.57
      return false
    }
    if(!this.latched){g.cue('latch');this.latched=true}
    this.approaching=false
    const t=this.pose=this.entering?this.progress:1-this.progress
    this.open=max(smooth(.045,.27,t)*(1-smooth(.75,.998,t)),this.ajar*(1-smooth(.62,.999,t)))
    const seat=this.seat=smooth(.30,.76,t)
    this.turn=Math.sin(PI*smooth(.123,.772,t))
    this.reach=smooth(0,.119,t)*(1-smooth(.379,.584,t))+.84*smooth(.671,.825,t)*(1-smooth(.897,1,t))
    this.slot=mix(this.side,-1,smooth(.651,.947,t))
    if(this.dismount>=1)this.release(g)
    const outside=this.standing
    const at=local(c,this.slot*l.seatX,l.seatZ)
    h.x=mix(outside.x,at.x,seat);h.z=mix(outside.z,at.z,seat)
    h.y=mix(g.city.ground(outside),c.y,seat)
    h.speed=0
    const facing=c.h+this.side*1.41*this.turn
    if(this.entering&&t<.218)h.h=dampAngle(h.h,facing,22,dt)
    else h.h=facing
    return this.age>=this.duration
  }
  finish(g:Game){
    this.release(g)
    const c=this.car
    // Hand the leaf back to the bodywork at the angle it reached, so an interrupted
    // animation leaves the door standing where it stopped rather than teleporting it.
    const panel=this.side<0?DOOR_L:DOOR_R
    c.lids[panel]=this.open
    c.lidWant[panel]=0
    c.lidRev++
    c.brake=false
    if(this.entering){
      c.role='player'
      g.ride=g.lastRide=c
      g.nearby=null
      g.cue('enter')
    }else{
      c.role='parked'
      const p=this.site.outside
      Object.assign(g.hero,p,{y:g.city.ground(p),h:c.h,vy:0,speed:0,grounded:true})
      g.nearby=c
      g.cue('exit')
    }
    g.interaction=.117
    g.navigationUpdate=0
  }
}
