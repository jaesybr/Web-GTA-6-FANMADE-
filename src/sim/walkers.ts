import {footpath} from '../world/paths'
import { abs, angle, clamp, project, approach, bearing, cos, dampAngle, dist, distSq, max, min, mix, mod, PI, Random, sin, smooth, TAU, translate } from '../core/math'
import type { Point, Pose, Rect } from '../core/math'
import {PIER_Z} from '../world/pier'
import type { City } from '../world/city'
import {shops} from '../world/shops'
import type { Shop } from '../world/shops'
import {restSpots} from '../world/rest-spots'
import type {RestMode,RestSpot} from '../world/rest-spots'
import type { Vehicle,RoadBody } from './vehicle'
import type { Falls } from './action/falls'
import { carHit } from './vehicle'
import { waterHeight } from '../world/tides'
import { circleVsSolid } from '../world/spatial'
import type { Solid } from '../world/spatial'

/** What a person has chosen to be doing right now instead of strolling. */
export interface LifeAct {
  kind:'phone'|'window'|'jog'|'shop'|'chat'|'rest'
  left:number
  stage?:number
  shop?:Shop
  other?:Walker
  x?:number
  z?:number
  /** Rest acts: how the person beds down, the heading they settle into,
   * and the stage clock/duration the render pose blends against. */
  mode?:RestMode
  h?:number
  t?:number
  dur?:number
}
export interface Walker extends Pose {
  id: number
  seed: number
  y: number
  speed: number
  stride: number
  turn: number
  block: Rect
  s: number
  side: number
  cruise: number
  dir: number
  panic: number
  idle: number
  /** Seconds until the next everyday-life decision. */
  plan: number
  act?: LifeAct
  /** A person with nowhere to be: slower shuffle, bedding-down rests. */
  bum?: boolean
  /** Inside a shop interior: not simulated on the street, not drawn. */
  hidden?: number
  escape?: Point[]
  yielding?: boolean
  blocked?: number
  /** Stood up after being struck: shakes a fist at the vehicle before fleeing. */
  outrage?: {left: number, car: RoadBody}
  /** Heads swivel toward a fresh incident even on the far pavement. */
  stare?: {left: number, x: number, z: number}
  /** Clothing saturation 0..1: rain soaks in, dry air dries it back out. */
  wet?: number
}
function followBlock(r: Rect, side: number, s: number, dir: number): Pose {
  const w = r.w-2*side, d = r.d-2*side
  let q = mod(s,2*(w+d))
  const x0 = r.x-w*.5, z0=r.z-d*.5
  const h0=dir<0?PI:0
  if (q<d) return {x:x0,z:z0+d-q,h:h0}
  q-=d
  if (q<w) return {x:x0+q,z:z0,h:h0+PI*.5}
  q-=w
  if (q<d) return {x:x0+w,z:z0+q,h:h0+PI}
  q-=d
  return {x:x0+w-q,z:z0+d,h:h0-PI*.5}
}

export class FootTraffic {
  people: Walker[]=[]
  rng=new Random(1051)
  private candidates: Solid[] = []
  private arrivals: Walker[]=[]
  private vacancies:Pick<Walker,'block'|'s'|'side'|'x'|'z'>[]=[]
  private nextId=0
  private readonly beach = { x:-20, z:28, w:21, d:1134 }
  private readonly spots: RestSpot[]
  constructor(readonly city: City) {
    this.spots = restSpots(city)
    for (const b of city.blocks) {
      const busy = b.i>=5&&b.i<=7&&b.j>=2&&b.j<=7
      const n = this.rng.int(5, b.i===0?17:busy?17:11)
      for(let i=0;i<n;i++) this.spawn(b)
    }
    const beach = this.beach
    for(let i=0;i<65;i++) this.spawn(beach)
    const start = city.blocks.find(b=>b.i===0&&b.j===5)!
    for(const s of [18, 34, 36, 57, 76, 91]) this.spawn(start,s)
    const boardwalk={x:-65,z:PIER_Z,w:105,d:11.32}
    const plaza={x:-117,z:PIER_Z,w:31.5,d:28.91}
    const promenade={x:-130,z:PIER_Z,w:60,d:59.8}
    for(const s of [12,43,88,107,138,160,183,195])this.spawn(boardwalk,s)
    for(const s of [17,29,36,54,76,81,85])this.spawn(plaza,s)
    for(const s of [7,30,66,85,109,137,149,169])this.spawn(promenade,s)
  }
  spawn(r: Rect, s=this.rng.range(0, (r.w+r.d-14)*2),spacing?:number) {
    const g = this.rng
    const dir = g.chance(.5)?1:-1, side = spacing??g.range(2.7,4.5)
    const pose = followBlock(r,side,s,dir)
    const bum = g.chance(.07)
    const cruise = g.range(.85,1.68)*(bum?.72:1)
    this.nextId=max(this.nextId,this.people.length)
    const w: Walker={ id:this.nextId++,seed:g.int(0,1000000), ...pose, y:this.city.ground(pose),speed:cruise,stride:g.range(0,6),turn:0,block:r,s,side,cruise,dir,panic:0,idle:g.chance(.24)?g.range(1,11):0,plan:g.range(4,46),bum}
    this.people.push(w)
    return w
  }
  retire(a:Walker){
    const index=this.people.indexOf(a)
    if(index<0)return
    this.nextId=max(this.nextId,this.people.length)
    this.people.splice(index,1)
    const arrival=this.arrivals.indexOf(a)
    if(arrival>=0)this.arrivals.splice(arrival,1)
    else this.vacancies.push({block:a.block,s:a.s,side:a.side,x:a.x,z:a.z})
  }
  /** Give a displaced driver a route out through a gap in the parked cars.
   * Joining a regular perimeter at the end keeps the same actor on the street. */
  disembark(seed:number,start:Point,h:number,autos:Vehicle[],calm=false){
    const aim=translate(start,h,9)
    const side=3.39
    const targets:{block:Rect;s:number;score:number;goal:Point}[]=[]
    const nearby=autos.filter(c=>distSq(c,start)<28**2&&(c.role==='parked'||c.role==='player'))
    const free=(p:Point)=>!nearby.some(c=>carHit(c,p,.43))
    for(const block of [...this.city.blocks,this.beach]){
      const w=block.w-2*side,d=block.d-2*side
      if(abs(aim.x-block.x)>w*.5+98||abs(aim.z-block.z)>d*.5+98)continue
      for(const [from,length] of [[0,d],[d,w],[d+w,d],[2*d+w,w]]){
        const a=followBlock(block,side,from,1),b=followBlock(block,side,from+length,1)
        const offset=from+project(a,b,aim)*length
        for(const s of [offset,offset+4,offset-4]){
          const goal=followBlock(block,side,s,1)
          if(this.city.isFree(goal,.42))targets.push({block,s,goal,score:distSq(aim,goal)+.16*distSq(start,goal)})
        }
      }
    }
    targets.sort((a,b)=>a.score-b.score)
    let best=targets[0]
    let route:Point[]=[]
    for(const t of targets.slice(0,5)){
      route=footpath(this.city,start,t.goal,.54,6,.387,free)
      if(route.length){best=t;break}
    }
    if(!best)return
    // Recycle an off-screen arrival on long sessions, preserving the normal
    // pavement crowd and keeping people in view after the car pulls away.
    let a=this.arrivals.length>=12?this.arrivals.find(p=>distSq(p,start)>160**2):undefined
    if(!a){
      a=this.spawn(best.block,best.s)
      this.arrivals.push(a)
    }
    Object.assign(a,{x:start.x,z:start.z,block:best.block,s:best.s,side,y:this.city.ground(start),h,seed,panic:calm?0:3.95,idle:0,speed:1.46,act:undefined,hidden:undefined,plan:this.rng.range(24,60)})
    a.escape=route.length?route.slice(1):[best.goal]
  }
  /** A stopped car can now cover the spot the pedestrian was walking on.
   * Preserve a driver's remaining waypoints or join the same block a little
   * farther along, only accepting paths which actually reach their goal. */
  rejoin(a:Walker,start:Point,autos:Vehicle[]){
    const cars=autos.filter(c=>distSq(c,a)<18**2)
    const clear=(p:Point)=>!cars.some(c=>carHit(c,p,.43))
    const route=(goal:Point)=>{
      if(!clear(goal)||!this.city.isFree(goal,.36))return
      const path=footpath(this.city,a,goal,.43,5,.36,clear)
      if(path.length>1&&distSq(path[path.length-1],goal)<.015)return path.slice(1)
    }
    a.panic=2.7;a.idle=0;a.blocked=0;a.yielding=true
    if(a.escape?.length){
      for(let i=0;i<a.escape.length;i++){
        const path=route(a.escape[i])
        if(path){a.escape=[...path,...a.escape.slice(i+1)];return}
      }
    }
    const local=distSq(start,followBlock(a.block,a.side,a.s,a.dir))<12**2
    for(const offset of [0,1.2,2.4,4,6,9]){
      const s=a.s+offset*a.dir
      const goal=local?followBlock(a.block,a.side,s,a.dir):translate(start,a.h,offset)
      const path=route(goal)
      if(path){a.escape=path;a.s=s;return}
    }
    a.escape=[{x:start.x,z:start.z}]
  }
  /** A strike on the pavement radiates outward: close crowds bolt, the rest
   * stop and watch the victim and the vehicle for a beat or two. */
  alarm(x: number, z: number, power: number) {
    for(const a of this.people){
      const d2 = distSq(a,{x,z})
      if(d2>784||a.outrage||a.hidden)continue
      if(!a.stare||a.stare.left<1.1)a.stare={left:1.6+min(1.9,power*.24),x,z}
      if(d2>100)continue
      a.idle=0
      if(a.panic<2.8){
        a.panic=max(a.panic,min(5.2,2.1+power*.36))
        if(!a.escape){
          const f=(a.x-x)*sin(a.h)-(a.z-z)*cos(a.h)
          if(f<-.25)a.dir*=-1
        }
      }
    }
  }
  /** Re-enter the perimeter flow where the person is actually standing, so
   * finishing an errand cannot teleport them back to an old waypoint. */
  private reattach(a:Walker){
    let best=a.block
    for(const r of this.city.blocks){
      if(r!==a.block&&abs(a.x-r.x)<=r.w*.5+7&&abs(a.z-r.z)<=r.d*.5+7){best=r;break}
    }
    a.block=best
    const r=best,side=a.side
    const w=r.w-2*side,d=r.d-2*side,x0=r.x-w*.5,z0=r.z-d*.5
    const P=2*(w+d)
    const dl=abs(a.x-x0),dr=abs(x0+w-a.x),du=abs(a.z-z0),dd=abs(z0+d-a.z)
    const m=min(dl,dr,du,dd)
    a.s= m===dl? mod(d-(a.z-z0),P) : m===dr? mod(d+w+(a.z-z0),P)
        : m===du? mod(d+(a.x-x0),P) : mod(2*d+w+(x0+w-a.x),P)
  }
  private endAct(a:Walker){
    a.act=undefined
    a.plan=a.bum?this.rng.range(12,38):this.rng.range(22,66)
    // A finished walking route re-joins the pavement flow at the arrival end.
    if(!a.escape)this.reattach(a)
  }
  doorFront(s:Shop):Point{return {x:s.x+s.face*(s.w*.5+1.35),z:s.doorZ}}
  /** Morning and evening fill the pavements with errands, calls and meetups. */
  pickAct(a:Walker,clock:number){
    const g=this.rng
    const night=clock<5.6||clock>=23
    a.plan=g.range(26,86)+(night?70:0)
    if(a.panic>0||a.outrage||a.hidden||a.escape)return
    if(a.bum){
      if(g.chance(night?.82:.6))this.rest(a)
      else a.plan=g.range(10,30)
      return
    }
    if(!g.chance(night?.44:.86))return
    const table= clock<9?[.42,.16,.1,.14,.18]:clock<12?[.1,.2,.16,.36,.18]
      :clock<15?[.05,.15,.2,.3,.3]:clock<18?[.14,.24,.16,.28,.18]
      :clock<22?[.1,.22,.24,.14,.3]:[.18,.3,.14,.08,.3]
    const r=g.range(0,1)
    let acc=0
    for(let i=0;i<5;i++){
      acc+=table[i]
      if(r>=acc)continue
      if(i===0)this.jog(a)
      else if(i===1)this.phone(a)
      else if(i===2)this.gaze(a)
      else if(i===3)this.enterShop(a)
      else this.chatMeet(a)
      return
    }
  }
  private jog(a:Walker){a.act={kind:'jog',left:this.rng.range(22,64)};a.idle=0}
  private phone(a:Walker){a.act={kind:'phone',left:this.rng.range(5,13)}}
  private gaze(a:Walker){
    const g=this.rng
    let front:Point|undefined,range=32*32
    for(const s of shops){
      const d=distSq(a,this.doorFront(s))
      if(d<range){range=d;front=this.doorFront(s)}
    }
    a.act={kind:'window',left:g.range(4,9),x:front?.x??a.block.x,z:front?.z??a.block.z}
  }
  private enterShop(a:Walker){
    const picks=shops.filter(s=>distSq(a,this.doorFront(s))<46*46)
      .sort((p,q)=>distSq(a,this.doorFront(p))-distSq(a,this.doorFront(q))).slice(0,2)
    for(const s of picks){
      const front=this.doorFront(s)
      const route=footpath(this.city,a,front,.5,7,.35)
      if(!route.length)continue
      a.act={kind:'shop',left:260,stage:0,shop:s,x:front.x,z:front.z}
      a.escape=route
      a.idle=0
      return
    }
  }
  /** Two people who happen to be nearby decide to stop and talk. */
  private chatMeet(a:Walker){
    const g=this.rng
    let best:Walker|undefined,bd=13*13
    for(const b of this.people){
      if(b===a||b.act||b.hidden||b.panic>0)continue
      const d=distSq(a,b)
      if(d<bd){bd=d;best=b}
    }
    if(!best)return
    const left=g.range(9,20),meet={x:a.x,z:a.z}
    a.act={kind:'chat',left,stage:1,other:best}
    best.act={kind:'chat',left,stage:0,other:a,x:meet.x,z:meet.z}
    const route=footpath(this.city,best,meet,.5,7,.35)
    if(route.length)best.escape=route
    else best.act.stage=1
  }
  /** Bed down for a while: walk to a bench or a sheltered wall, settle,
   * rest, then get up and shuffle off. Stages: 0 arriving, 1 settling onto
   * the spot, 2 resting, 3 rising. The render pose blends on t/dur. */
  private rest(a:Walker){
    const near=this.spots
      .filter(s=>distSq(a,s)<70*70)
      .sort((p,q)=>distSq(a,p)-distSq(a,q)).slice(0,4)
    for(const s of near){
      const fx=sin(s.h),fz=-cos(s.h)
      const stand={x:s.x+fx*.7,z:s.z+fz*.7}
      const route=footpath(this.city,a,stand,.5,7,.35)
      if(!route.length&&distSq(a,stand)>9)continue
      a.act={kind:'rest',left:300,stage:0,t:0,mode:s.mode,x:s.x,z:s.z,h:s.h}
      a.escape=route.length?route:undefined
      a.idle=0
      return
    }
  }
  private restTick(a:Walker,dt:number){
    const act=a.act!
    act.t=(act.t??0)+dt
    const stage=act.stage??0
    // Knocked away from the spot (a fall, a shove): the rest is over.
    if(stage>=1&&act.x!==undefined&&distSq(a,{x:act.x,z:act.z!})>16){this.endAct(a);return}
    if(stage>=1)a.idle=max(a.idle,.12)
    if(stage===0){
      if(!a.escape){act.stage=1;act.t=0}
    }else if(stage===1){
      const k=1-Math.exp(-dt*3.2)
      a.x+=(act.x!-a.x)*k;a.z+=(act.z!-a.z)*k
      a.h=dampAngle(a.h,act.h!,7,dt)
      if(act.t>1.15){act.stage=2;act.t=0;act.left=this.rng.range(18,64)}
    }else if(stage===2){
      a.h=dampAngle(a.h,act.h!,5,dt)
      act.left-=dt
      if(act.left<=0){act.stage=3;act.t=0;act.dur=1.35}
    }else if(stage===3){
      if(act.t>(act.dur??1.3))this.endAct(a)
    }
  }
  /** Advance a shop visit: arrive at the door, pause facing in, push
   * through the leaves to just inside the threshold, then browse unseen.
   * Stages: 0 arriving, 1 door pause, 2 walking in, 3 inside, 4 leaving. */
  private shopTick(a:Walker,dt:number){
    const act=a.act
    if(!act||act.stage===3)return
    if(act.left<=0){this.endAct(a);return}
    // Being nudged off the last waypoint by a standing player counts as arriving.
    if(act.stage===0&&a.escape?.length===1&&act.x!==undefined&&distSq(a,{x:act.x,z:act.z!})<1.6)a.escape=undefined
    if(a.escape)return
    const s=act.shop!
    if(act.stage===0){
      act.stage=1;act.t=0;act.dur=this.rng.range(.6,1.6)
      act.h=bearing(a,{x:s.x+s.face*(s.w/2-1),z:s.doorZ})
    }else if(act.stage===1){
      act.t=(act.t??0)+dt
      a.h=dampAngle(a.h,act.h!,8,dt)
      a.idle=max(a.idle,.12)
      if(act.t>=(act.dur??1)){
        const inside={x:s.x+s.face*(s.w/2-1.15),z:s.doorZ}
        const route=footpath(this.city,a,inside,.5,7,.35)
        if(!route.length){this.endAct(a);return}
        a.escape=route
        a.blocked=undefined
        a.idle=0
        act.stage=2
      }
    }else if(act.stage===2){
      a.hidden=this.rng.range(16,64)
      act.stage=3
    }else if(act.stage===4)this.endAct(a)
  }
  private shopOut(a:Walker){
    const act=a.act
    if(!act||act.stage!==3){this.endAct(a);return}
    const route=footpath(this.city,a,this.doorFront(act.shop!),.5,7,.35)
    a.escape=route.length?route:[this.doorFront(act.shop!)]
    a.blocked=undefined
    act.stage=4
  }
  step(dt: number, p: Point, vehicle: RoadBody | null, honk: boolean,autos:Vehicle[]=[],fallen?:Falls,bikes:RoadBody[]=[],clock=12,rain=0,absTime=0) {
    // Restore the street population with a new identity only after both
    // the incident and the original walking route are out of sight.
    for(let i=this.vacancies.length-1;i>=0;i--){
      const v=this.vacancies[i]
      if(distSq(v,p)<160**2||distSq(followBlock(v.block,v.side,v.s,1),p)<160**2)continue
      this.spawn(v.block,v.s,v.side)
      this.vacancies.splice(i,1)
    }
    const nearby:RoadBody[]=autos.filter(c=>distSq(c,p)<36*36)
    for(const b of bikes)if(distSq(b,p)<36*36)nearby.push(b)
    for(const a of this.people) {
      const d2=distSq(a,p)
      if(d2>140*140||fallen?.has(a)) continue
      a.panic=max(0,a.panic-dt)
      a.idle=max(0,a.idle-dt)
      // Browsing inside a shop interior: frozen out of the street entirely.
      if(a.hidden!==undefined){
        a.hidden-=dt
        if(a.hidden<=0)this.shopOut(a)
        a.wet=clamp((a.wet??0)-dt*.02,0,1)
        continue
      }
      // Rain soaks street clothes through in ~25 s; wading the surf line
      // saturates from the hem up. Dry spells win it back slowly.
      a.wet=clamp((a.wet??0)+(rain>0?dt*.045*rain:-dt*.007),0,1)
      if(absTime&&waterHeight(a,absTime,rain)>a.y+.28)a.wet=1
      if(a.stare&&!a.outrage){
        a.stare.left-=dt
        if(a.stare.left<=0)a.stare=undefined
      }
      // The one who got hit: plant feet, track the vehicle, then bolt.
      if(a.outrage){
        a.outrage.left-=dt
        if(a.outrage.left<=0){
          a.outrage=undefined
          this.rejoin(a,a,autos)
          a.panic=max(a.panic,3.2)
        }else{
          a.speed=approach(a.speed,0,dt*9)
          a.h=dampAngle(a.h,bearing(a,a.outrage.car),6,dt)
          a.y=this.city.ground(a)
          a.stride+=dt*.7
          continue
        }
      }
      if (!a.escape&&vehicle && d2<13*13 && (honk || abs(vehicle.speed)>4 && d2<75 || d2<10)) {
        a.panic=1.7
        const f = (a.x-p.x)*sin(a.h)-(a.z-p.z)*cos(a.h)
        if(f<-.3) a.dir *= -1
      }
      // Everyday life: calls, window-shopping, errands, meetups and jogs.
      if(a.act){
        const held=a.act
        if(a.panic>0&&held.kind==='rest'&&(held.stage??0)>=1&&(held.stage??0)<3){
          // Startled awake: scramble up fast instead of snapping upright.
          held.stage=3;held.t=0;held.dur=.5
          this.restTick(a,dt)
        }
        else if(a.panic>0)this.endAct(a)
        else if(held.kind==='rest')this.restTick(a,dt)
        else{
          a.act.left-=dt
          const act=a.act
          if(act.kind==='shop')this.shopTick(a,dt)
          else if(act.kind==='jog'){
            if(act.left<=0)this.endAct(a)
            else a.idle=0
          }else{
            if(act.left<=0)this.endAct(a)
            else if(act.kind==='phone')a.idle=max(a.idle,.12)
            else if(act.kind==='window'){
              a.idle=max(a.idle,.12)
              if(!a.stare)a.h=dampAngle(a.h,bearing(a,{x:act.x!,z:act.z!}),4.5,dt)
            }else if(act.kind==='chat'){
              const o=act.other
              if(!o)this.endAct(a)
              else if(act.stage===0){
                // Standing too close for the final waypoint counts as arriving.
                if(!a.escape||(act.x!==undefined&&distSq(a,{x:act.x,z:act.z!})<1.21))act.stage=1,a.escape=undefined
              }
              else{
                a.idle=max(a.idle,.12)
                a.h=dampAngle(a.h,bearing(a,o),5,dt)
              }
            }
          }
        }
      }else{
        a.plan-=dt
        if(a.plan<=0&&a.panic<=0)this.pickAct(a,clock)
      }
      a.speed=approach(a.speed, a.panic>0?4.8:a.act?.kind==='jog'?2.7:a.idle>0?0:a.cruise,dt*6)
      const heading=a.h
      const joining=a.blocked!==undefined?a.escape?.[0]:undefined
      const gapBefore=joining?dist(a,joining):0
      if(a.escape?.length){
        const target=a.escape[0]
        a.h=dampAngle(a.h,bearing(a,target),14,dt)
        const gap=dist(a,target)
        const t=min(1,a.speed*dt/max(.001,gap))
        a.x=mix(a.x,target.x,t);a.z=mix(a.z,target.z,t)
        if(gap<(joining ? .08 : .16))a.escape.shift()
        if(!a.escape.length){
          a.escape=undefined;a.blocked=undefined
          if(!a.act)this.reattach(a)
        }
      }else if(a.act?.kind==='rest'&&(a.act.stage??0)>=1){
        // Bedded down: rooted to the spot until the rise finishes.
        a.yielding=false
      }else{
        if(!a.yielding)a.s+=a.dir*a.speed*dt
        const target=followBlock(a.block,a.side,a.s,a.dir)
        fallen?.detour(target,a.y)
        if(a.yielding&&distSq(a,target)>.01){
          const t=min(1,max(1.2,a.speed)*dt/dist(a,target))
          a.x=mix(a.x,target.x,t);a.z=mix(a.z,target.z,t)
          a.h=dampAngle(a.h,bearing(a,target),9,dt)
        }else{
          a.yielding=false
          a.h=dampAngle(a.h,target.h,9,dt)
          a.x=target.x; a.z=target.z
        }
      }
      if(fallen?.giveRoom(a))a.yielding=true
      if(d2<32*32)for(const other of nearby){
        const hit=carHit(other,a,.415)
        if(hit){a.x+=hit.nx*hit.depth;a.z+=hit.nz*hit.depth}
      }
      if(!vehicle&&d2<.7){
        const d=dist(a,p)
        if(d) { a.x=p.x+(a.x-p.x)/d*.84; a.z=p.z+(a.z-p.z)/d*.84 }
      }
      for (const s of this.city.grid.query(a.x,a.z,.7,.7,this.candidates)) {
        if(s.bottom!==undefined&&s.bottom>a.y+1.82)continue
        const hit=circleVsSolid(a,.33,s)
        if(hit) {a.x+=hit.nx*hit.depth;a.z+=hit.nz*hit.depth}
      }
      // Rubbernecking: heads turn to the incident even on the far pavement.
      if(a.stare&&a.panic<=0)a.h=dampAngle(a.h,bearing(a,a.stare),4.5,dt)
      a.y=this.city.ground(a)
      // The gait phase never stalls, even at rest, so a standing crowd keeps
      // breathing and shifting weight, and nobody walks to the same beat.
      // Distance-matched cadence: phase advances by ground covered over the
      // cycle length for this speed (same curve the crowd shader derives its
      // stance travel from), so planted feet track the body instead of skating.
      // At rest the phase keeps ticking slowly so idle sway/breathing continues.
      const cycleLen=(1.05+.55*smooth(0,1.8,a.speed)+1.15*smooth(1.8,4.8,a.speed))*(.94+(a.seed%13)*.01)
      a.stride+=a.speed>0.03?(a.speed*dt/cycleLen)*TAU:dt*.85
      a.turn+=(angle(a.h-heading)/max(dt,.004)-a.turn)*min(1,dt*7)
      if(a.blocked!==undefined&&joining&&a.escape?.[0]===joining){
        a.blocked=gapBefore-dist(a,joining)<.004?a.blocked+dt:0
        if(a.blocked>.55)this.rejoin(a,a,autos)
      }
    }
  }
}
