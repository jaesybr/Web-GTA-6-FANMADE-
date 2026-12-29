import {abs,along,bearing,clamp,cos,dampAngle,dist,distSq,max,min,sin,smooth,sq,translate} from '../core/math'
import type {Point} from '../core/math'
import {openWater} from '../world/roads'
import type {Game} from './game'
import {carHit,models} from './vehicle'
import type {CarKind,Vehicle} from './vehicle'
import {carSpecs,layoutOf,proportions} from './car-specs'
import {BONNET,BOOT,DOOR_L,DOOR_R,lidAngles,toggleLid} from './lids'

/**
 * Working a panel on the outside of a car by hand.
 *
 * Opening the bonnet is not a lever that snaps a hinge: somebody standing at the
 * nose takes a step up to the car, lays a hand on the leading edge of the panel,
 * lifts it until the gas strut takes the weight, and lets go. The same sequence
 * closes it again and pulls a door open or pushes it shut. The timeline lives in
 * the simulation so the bodywork and the arm are driven from one clock: the latch
 * releases at the moment the palm lands on the panel, and the hand follows the
 * panel's own hinge while it moves.
 */
export type PanelPhase='idle'|'approach'|'reach'|'work'|'release'

/** Where the hand takes hold of a panel, in the car's own coordinates with the
 * panel shut, plus the hinge it turns on. A door turns about Y at its front edge;
 * a lid turns about X at its cowl or roof edge. */
export interface PanelGrip {
  panel:number
  side:number
  hx:number;hy:number;hz:number
  cx:number;cy:number;cz:number
  nx:number;ny:number;nz:number
  axis:'x'|'y'
  sign:number
}

const reachTime=.32
const releaseTime=.3
/** How long the hand keeps hold of a panel while it opens, per channel. */
const openHold=[.36,.36,.46,.4]
/** A closing hand lets a door go once the push has sent it most of the way home;
 * gas-strut lids are ridden all the way down to the catch. */
const closeLetGo=[.56,.56,.03,.03]
/** A door is pulled ajar first so the hand can leave the handle before it swings wide. */
const doorAjar=.24

export interface PanelPoint {x:number;y:number;z:number}

function hull(kind:CarKind){
  const spec=carSpecs[kind],p=proportions(spec),m=models[kind]
  const L=m.length*.5,W=m.width*.5,A=m.wheelbase*.5,H=spec.belt
  // Mirror accessLayout: the door hinge sits 37 mm inboard of the flank.
  const l={...layoutOf(spec),hingeX:W-.037}
  const nose=l.front-.046
  const big=p.tall,sport=p.sport
  const station=(z:number)=>{
    const n=smooth(L-(sport?.91:.72),L,-z),tail=smooth(L-.42,L,z)
    const flare=1-smooth(.09,.83,abs(abs(z)-A))
    const waist=1-smooth(.31,1.29,abs(z))
    const hip=smooth(.24,A,z)
    const curl=1-Math.sqrt(max(0,1-sq(clamp(1-(L-abs(z))/(big?.264:.351)))))
    const haunch=kind==='hardtop'?.76*smooth(.17,1.114,z)*(1-smooth(1.97,L,z)):
      kind==='muscle'?smooth(.36,1.313,z)*(1-smooth(1.765,L-.06,z)):0
    return {
      w:W-p.inset*waist+.012*flare+.043*haunch-.024*n-.012*tail-curl*(big?.093:.124),
      top:H-p.drop*n+p.rise*hip+.012*flare+.064*haunch-(sport?.012:.03)*tail-.024*curl,
    }
  }
  return {spec,p,l,m,L,W,A,H,nose,roofEnd:p.rearGlassFoot,big,sport,station}
}

/** Contact point in car coordinates for the panel's current hinge angle. */
export function gripPoint(c:Vehicle,grip:PanelGrip,out:PanelPoint){
  const {hx,hy,hz,cx,cy,cz,axis,sign,panel}=grip
  const angle=sign*c.lids[panel]*c.lidLimit[panel]
  if(axis==='y'){
    const dx=cx-hx,dz=cz-hz,co=cos(angle),sn=sin(angle)
    out.x=hx+dx*co+dz*sn;out.y=cy;out.z=hz-dx*sn+dz*co
  }else{
    const dy=cy-hy,dz=cz-hz,co=cos(angle),sn=sin(angle)
    out.x=cx;out.y=hy+dy*co-dz*sn;out.z=hz+dy*sn+dz*co
  }
  return out
}

/** Outward skin normal at the contact, turned with the panel. */
export function gripNormal(c:Vehicle,grip:PanelGrip,out:PanelPoint){
  const {nx,ny,nz,axis,sign,panel}=grip
  const angle=sign*c.lids[panel]*c.lidLimit[panel]
  if(axis==='y'){
    out.x=nx*cos(angle)+nz*sin(angle);out.y=ny;out.z=-nx*sin(angle)+nz*cos(angle)
  }else{
    out.x=nx;out.y=ny*cos(angle)-nz*sin(angle);out.z=ny*sin(angle)+nz*cos(angle)
  }
  return out
}

const toWorld=(c:Vehicle,x:number,z:number):Point=>translate(c,c.h,-z,x)
function localOf(c:Vehicle,p:Point){
  const dx=p.x-c.x,dz=p.z-c.z,co=cos(c.h),sn=sin(c.h)
  return {x:dx*co+dz*sn,z:dz*co-dx*sn}
}
function clearAt(g:Game,c:Vehicle,p:Point,r:number){
  if(openWater(p)||!g.city.isFree(p,r)||abs(g.city.ground(p)-c.y)>.83)return false
  for(const other of g.autos)if(other!==c&&distSq(other,p)<18&&carHit(other,p,r))return false
  return true
}
/** Whether the hero can walk a polyline without stepping through the car or a wall. */
function walkable(g:Game,c:Vehicle,from:Point,points:Point[]){
  const h=g.hero
  let a:Point=h
  for(const b of points){
    const n=Math.ceil(dist(a,b)/.16)
    for(let i=1;i<=n;i++){
      const p=along(a,b,i/n)
      if(carHit(c,p,.255)||!clearAt(g,c,p,.255))return false
    }
    a=b
  }
  return true
}

export class PanelWork {
  active=false
  car:Vehicle|null=null
  panel=0
  opening=false
  phase:PanelPhase='idle'
  /** Seconds inside the current phase. */
  t=0
  /** How much of the reach the arm has taken up, 0 at rest and 1 with the palm on the panel. */
  weight=0
  grip:PanelGrip|null=null
  /** The point the hero stands at, in car-local coordinates. */
  stand={x:0,z:0}
  faceH=0
  /** Seconds the hand keeps hold while the panel moves. */
  hold=.4
  /** Lid value at which a closing hand lets go. */
  letGo=.03
  /** Whether the latch has actually released under the hand. */
  touched=false

  /** Where the operation starts, so a knock or a rolling car can interrupt it. */
  private origin:{x:number;z:number}={x:0,z:0}
  private route:Point[]=[]
  private retreatGoal:Point|null=null
  private look:Point|null=null
  private retreatClock=0
  private staged=false
  private walkClock=0
  private limit=1
  private probe={x:0,y:0,z:0}

  /** Plan and start the hand sequence. Returns false when there is nowhere to stand. */
  begin(g:Game,c:Vehicle,panel:number,opening:boolean,limit:number):boolean {
    if(this.active||c.driver!==null||c.role==='rival')return false
    if(abs(c.speed)>(panel<=DOOR_R?7.7:11.6))return false
    const h=g.hero,shape=hull(c.kind),l=shape.l
    const here=localOf(c,h)
    let grip:PanelGrip
    let stand:{x:number;z:number}
    let retreat:{x:number;z:number}|null=null
    if(panel===BONNET||panel===BOOT){
      const front=panel===BONNET,L=shape.L,zEdge=front?-L+.058:L-.062
      const at=shape.station(zEdge)
      const cx=clamp(here.x,-at.w*.52,at.w*.52),cy=at.top+.012
      const cowl=shape.station(shape.nose),deck=shape.station(shape.roofEnd)
      grip=front
        ?{panel,side:0,hx:0,hy:cowl.top-.013,hz:shape.nose-.018,cx,cy,cz:zEdge,nx:0,ny:1,nz:0,axis:'x',sign:1}
        :{panel,side:0,hx:0,hy:deck.top-.011,hz:shape.roofEnd+.016,cx,cy,cz:zEdge,nx:0,ny:1,nz:0,axis:'x',sign:-1}
      // Stand a hand's length off the lip to lift it, a little closer to push it home.
      const gap=opening?.43:.35
      stand={x:cx,z:front?-L-gap:L+gap}
    }else{
      const side=panel===DOOR_L?-1:1
      const zH=l.back-.17,wH=shape.station(zH).w
      const yH=shape.H-(shape.big?.202:.168)
      grip={panel,side,hx:l.hingeX*side,hy:0,hz:l.front,
        cx:side*(wH+.012),cy:yH,cz:zH,nx:side,ny:0,nz:0,axis:'y',sign:side}
      if(opening){
        stand={x:side*(wH+.44),z:zH}
        // Where the swung panel leaves room to stand, plus a pace of air.
        const p=gripPoint(c,grip,{x:0,y:0,z:0})
        const edge=side*(l.hingeX+(l.back-l.front)*sin(limit))
        for(const gap of [.3,.17,.04]){
          const r={x:edge+side*gap,z:p.z+.12}
          if(clearAt(g,c,toWorld(c,r.x,r.z),.24)&&!carHit(c,toWorld(c,r.x,r.z),.26)){
            retreat=r;break
          }
        }
      }else{
        const p=gripPoint(c,grip,{x:0,y:0,z:0})
        stand={x:p.x+side*.36,z:p.z+.14}
      }
    }
    const contact=gripPoint(c,grip,{x:0,y:0,z:0})
    const contactWorld=toWorld(c,contact.x,contact.z)
    const standWorld=toWorld(c,stand.x,stand.z)
    // A clear straight walk-up, or an L-shaped walk around the nose when the straight
    // line would cut through a corner of the car.
    let target=stand,route:Point[]|null=null
    if(walkable(g,c,h,[standWorld]))route=[standWorld]
    else if(panel===BONNET||panel===BOOT){
      const cornerWorld=toWorld(c,here.x,stand.z)
      if(walkable(g,c,h,[cornerWorld,standWorld]))route=[cornerWorld,standWorld]
    }
    if(!route){
      // Nowhere to walk to: work the panel from where the player is if it is in reach.
      const reach=Math.hypot(contactWorld.x-h.x,contactWorld.z-h.z)
      if(reach<.8){target=here;stand=here;route=[]}
      else return false
    }
    this.active=true;this.car=c;this.panel=panel;this.opening=opening
    this.grip=grip;this.stand=target;this.limit=limit
    this.hold=openHold[panel];this.letGo=closeLetGo[panel]
    this.route=route.map(p=>({x:p.x,z:p.z}))
    this.origin={x:c.x,z:c.z}
    this.retreatGoal=retreat?toWorld(c,retreat.x,retreat.z):null
    this.look=panel<=DOOR_R?toWorld(c,0,shape.l.seatZ):null
    this.retreatClock=0;this.staged=false;this.t=0;this.walkClock=0;this.weight=0;this.touched=false
    this.phase=this.route.length?'approach':'reach'
    const facing=bearing(h,contactWorld)
    if(this.phase==='approach')this.faceH=facing
    else{h.h=facing;this.faceH=facing}
    return true
  }

  /** Walk the planned line to the panel. */
  private walk(g:Game,dt:number){
    const h=g.hero,c=this.car!,goal=this.route[0]
    const dx=goal.x-h.x,dz=goal.z-h.z,remaining=Math.hypot(dx,dz)
    const last=this.route.length===1
    if(remaining<.03){
      if(last){h.x=goal.x;h.z=goal.z;h.y=g.city.ground(goal);h.speed=0;this.arrive(g)}
      else this.route.shift()
      return
    }
    const speed=clamp(remaining*5.4,.6,2.8)
    const go=min(remaining,speed*dt)
    h.x+=dx/remaining*go;h.z+=dz/remaining*go
    h.y=g.city.ground(h)
    h.speed=speed
    const lastLeg=last&&remaining<.52
    h.h=dampAngle(h.h,lastLeg?this.faceH:bearing(h,goal),lastLeg?15:11.5,dt)
    if(remaining-go<.008){
      if(last){h.x=goal.x;h.z=goal.z;h.y=g.city.ground(goal);h.speed=0;this.arrive(g)}
      else{this.route.shift();h.x=goal.x;h.z=goal.z}
    }
  }
  private arrive(g:Game){
    const c=this.car!
    // Face the point being worked from where the hero ended up.
    const contact=gripPoint(c,this.grip!,{x:0,y:0,z:0})
    this.faceH=bearing(g.hero,toWorld(c,contact.x,contact.z))
    this.phase='reach';this.t=0
  }

  tick(g:Game,dt:number){
    if(!this.active||!this.car)return
    const c=this.car,h=g.hero
    if(g.falls.has(h)||h.swimming||!h.grounded||c.speed>1.2||Math.hypot(c.x-this.origin.x,c.z-this.origin.z)>.6){
      this.cancel(g);return
    }
    if(this.phase==='approach'){
      this.walkClock+=dt
      if(this.walkClock>2.6){h.speed=0;this.arrive(g);return}
      this.walk(g,dt)
      return
    }
    h.speed=0
    if(this.phase==='reach'){
      this.t+=dt
      h.h=dampAngle(h.h,this.faceH,16,dt)
      this.weight=smooth(0,reachTime*.86,this.t)
      if(this.t>=reachTime){
        if(this.opening&&this.panel<=DOOR_R){
          // Ease the catch off the striker: the door comes ajar under the hand and
          // is swung out once the hero has stepped clear of its arc.
          c.lidLimit[this.panel]=min(lidAngles[this.panel],this.limit)
          c.lidWant[this.panel]=doorAjar;c.lidRev++
          this.staged=true
        }else if(!toggleLid(c,this.panel,this.opening,this.limit)){
          this.phase='release';this.t=0;return
        }
        g.cue('latch')
        this.touched=true;this.phase='work';this.t=0;this.weight=1
      }
      return
    }
    if(this.phase==='work'){
      this.t+=dt
      this.weight=1
      if(!this.touched)return
      // Keep square to the point being worked while it travels.
      const p=gripPoint(c,this.grip!,this.probe)
      const face=toWorld(c,p.x,p.z)
      h.h=dampAngle(h.h,bearing(h,face),15,dt)
      if(this.opening&&this.panel<=DOOR_R){
        if(this.staged&&this.t>=.17){c.lidWant[this.panel]=1;c.lidRev++;this.staged=false}
        if(!this.staged){this.phase='release';this.t=0;this.retreatClock=0}
        return
      }
      if(this.opening){
        // Let go as soon as the panel has swung out of a comfortable arm's reach.
        const out=Math.hypot(face.x-h.x,face.z-h.z)>.72
        if(this.t>=this.hold||out){this.phase='release';this.t=0}
      }else if(c.lids[this.panel]<=this.letGo||this.t>1.35){this.phase='release';this.t=0}
      return
    }
    if(this.phase==='release'){
      this.t+=dt
      if(this.retreatGoal){
        // Opening a door: turn away with it and step clear of the swing.
        const goal=this.retreatGoal,dx=goal.x-h.x,dz=goal.z-h.z,rem=Math.hypot(dx,dz)
        if(rem>.04){
          const speed=clamp(rem*4.6,.55,2.1),go=min(rem,speed*dt)
          h.x+=dx/rem*go;h.z+=dz/rem*go;h.y=g.city.ground(h)
          h.h=dampAngle(h.h,bearing(h,goal),13,dt)
          this.retreatClock=0
        }else{
          h.x=goal.x;h.z=goal.z;h.y=g.city.ground(goal)
          this.retreatClock+=dt
          if(this.look)h.h=dampAngle(h.h,bearing(h,this.look),8.5,dt)
        }
        this.weight=1-smooth(0,.2,this.t)
        if(this.t>=1.1||this.retreatClock>.38)this.finish(g)
        return
      }
      this.weight=1-smooth(0,releaseTime,this.t)
      if(this.t>=releaseTime)this.finish(g)
    }
  }

  /** Let go without a sound: a knock, a teleport or a car waking up. */
  cancel(g:Game){
    if(!this.active)return
    const c=this.car
    this.active=false;this.phase='idle';this.weight=0;this.car=null;this.grip=null
    this.retreatGoal=null;this.look=null;this.staged=false
    if(c&&c!==g.ride)g.nearby=g.traffic.closest(g.hero,3.67)
  }
  private finish(g:Game){
    const c=this.car
    this.active=false;this.phase='idle';this.weight=0;this.car=null;this.grip=null
    this.retreatGoal=null;this.look=null;this.staged=false
    if(c&&c!==g.ride)g.nearby=g.traffic.closest(g.hero,3.67)
  }
}
