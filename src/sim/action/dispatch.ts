import {abs,angle,bearing,clamp,dist,distSq,hypot,Random,max,min,nearestOn,sq,translate} from '../../core/math'
import type {Point,Pose} from '../../core/math'
import {lanePose,openWater,pathLength} from '../../world/roads'
import type {City} from '../../world/city'
import type {Game} from '../game'
import type {Unit,UnitState} from '../pursuit'
import {Pilot} from '../pilot'
import {alphabet} from '../../world/precincts'
import type {Precinct} from '../../world/precincts'
import {policeVehicle,reinforcement,serviceModel} from './response'
import {carInterval} from './trace'
import {setSpeed} from '../vehicle'
import type {Vehicle} from '../vehicle'

export interface Report extends Pose {
  speed:number
  driving:boolean
  length:number
}

export type Scene='street'|'offroad'|'bridge'|'water'|'high'|'inside'

/** A report never references the live hero or car. Only a fresh incident or
 * a visible player refreshes it. Use actual motion when a car is reversing. */
export function remember(g:Game):Report{
  const p=g.p,c=g.roadVehicle,speed=c?hypot(c.vx,c.vz):p.speed
  const h=c&&speed>.8?Math.atan2(c.vx,-c.vz):p.h
  return {x:p.x,z:p.z,h,speed,driving:!!c,length:c?.model.length??0}
}

export function visible(g:Game,u:Unit){
  const p=g.p,a=u.officer??u.car
  const eye=a.y+(u.officer?1.59:1.37)
  const height=p.y+(g.ride?g.ride.model.height*.94:1.55)
  if(g.city.trace(a,p,(height+eye)*.5,.07,true)<.999)return false
  // Traffic can interrupt a sighting. Don't count the observer's occupied
  // car or the target itself as an intervening object.
  const dx=p.x-a.x,dz=p.z-a.z,low=min(eye,height)
  for(const v of g.autos){
    if(v===g.ride||v===u.car&&!u.officer||v.y+v.model.height<low)continue
    if(carInterval(v,a.x,eye,a.z,dx,height-eye,dz)<.999)return false
  }
  return true
}

function clear(g:Game,from:Point,to:Point){
  return !openWater(to)&&g.city.trace(from,to,1.04,1.02)>.997
}

/** How reachable the suspect is. Being off the street changes what a cruiser
 * may do rather than letting it spawn through geometry. */
export function scene(g:Game):Scene{
  const p=g.p
  if(g.room)return 'inside'
  if(openWater(p))return 'water'
  if(g.flight.active&&g.flight.y>12||p.y>3.6&&!g.driving)return 'high'
  if(g.city.roads.nearest(p).road.bridge)return 'bridge'
  return g.city.surface(p)==='asphalt'?'street':'offroad'
}

/** The lane a report corresponds to. Water, rooftops and interiors resolve to
 * their kerb, so units converge on an address they can actually drive to. */
export function access(g:Game,at:Report):Pose{
  const {road,t}=g.city.roads.nearest(at)
  const reverse=abs(angle(at.h-road.h))>1.5708
  return lanePose(road,reverse,clamp((reverse?1-t:t)*road.len,12,max(13,road.len-12)))
}

/** Metres per second a division averages with lights. */
export const pace=(heat:number)=>11.2+heat*1.25
const arrivalRadius=(heat:number)=>31+heat*6.5
/** How long a report stays a usable address before a unit must earn it again. */
export const freshWindow=(heat:number)=>5.4+heat*.9

/** Metres left along a route the pilot is already following. Walks the cached
 * polyline only, so no graph search runs on this path. */
export function routeRemaining(points:Point[],at:Point){
  if(points.length<2)return Infinity
  let best=Infinity,index=1,q=points[0]
  for(let i=1;i<points.length;i++){
    const hit=nearestOn(points[i-1],points[i],at),d=distSq(at,hit)
    if(d<best){best=d;index=i;q=hit}
  }
  let metres=dist(at,q)
  for(let i=index;i<points.length;i++)metres+=dist(points[i-1],points[i])
  return metres
}

interface Call {
  service:Vehicle['service']
  /** Precinct index. -1 marks a cruiser already on the street. */
  station:number
  car:Vehicle|null
  sign:string
  release:number
  report:Report
  metres:number
  eta:number
  /** Failed attempts to find a legal bay. A wave that cannot be fielded is
   * dropped rather than left to block every wave behind it. */
  tries:number
}

/** A beat car nobody has called yet: division livery, still driving like
 * ordinary traffic. Dispatch claims the body itself, not a fresh one. */
export const available=(c:Vehicle)=>c.kind==='patrol'&&!c.service&&(c.role==='traffic'||c.role==='parked')

export class Cad {
  incident:Report|null=null
  /** Seconds since anything real refreshed the report. */
  age=Infinity
  /** Seconds before the filed report is paged out. A crime is not a response:
   * somebody calls it in, the desk takes it, and only then do cars roll. Units
   * hold in the yard until this clears, so the first siren is never instant. */
  hold=0
  /** Units each division has sent out on the current incident. The station
   * frontage empties by this much — the meeting breaks up as cars go. */
  readonly raised:number[]
  /** Nearest unit still travelling: sirens arrive before the cars do. */
  incoming:{sign:string,distance:number,bearing:number,seconds:number}|null=null
  responding=0
  heat=1
  /** Whether the suspect is reachable by car at all. Cached for the frame
   * because `nearest` walks every street in the city. */
  kind:Scene='street'
  private calls:Call[]=[]
  private claimed=new Set<Vehicle>()
  private roster:Vehicle[][]
  private rng=new Random(90218)
  private restock=3
  readonly stations:Precinct[]
  constructor(readonly city:City){
    this.stations=city.precincts
    this.roster=this.stations.map(()=>[] as Vehicle[])
    this.raised=this.stations.map(()=>0)
  }
  private home(p:Point){
    let best=0
    for(let i=1;i<this.stations.length;i++)
      if(distSq(p,this.stations[i])<distSq(p,this.stations[best]))best=i
    return best
  }
  /** The cruisers that shipped with the world carry no registry, so adopt them
   * once by nearest division rather than keeping a second list. */
  private adopt(g:Game){
    for(const c of g.autos){
      if(!available(c)||this.claimed.has(c))continue
      this.roster[this.home(c)].push(c)
    }
  }
  /** A bust empties the frontages. Refill them while the city is quiet so the
   * next call still has somebody to raise. Runs a few times a minute. */
  topUp(g:Game,dt:number){
    this.restock-=dt
    if(this.restock>0)return
    this.restock=2.7
    if(g.law.active||g.heat)return
    if(!this.roster.some(r=>r.length)){this.adopt(g);return}
    const alive=new Set(g.autos)
    for(let i=0;i<this.roster.length;i++){
      this.roster[i]=this.roster[i].filter(c=>alive.has(c)&&available(c))
      // Bring the division back up to its standing presence rather than only
      // replacing a total wipe, so repeat calls do not de-police the city.
      const missing=this.stations[i].cars-this.roster[i].length
      if(missing>0)this.roster[i]=this.roster[i].concat(g.traffic.restage(i,missing))
    }
  }
  /** Raise or refresh the incident. A boat, a rooftop or a shop interior is
   * filed as the kerb outside it: cars answer addresses they can drive to. */
  report(g:Game,at:Report,heat:number){
    const stuck=this.kind==='water'||this.kind==='high'||this.kind==='inside'
    const spot=stuck?access(g,at):null
    this.incident=spot?{...at,x:spot.x,z:spot.z,h:spot.h}:at
    this.age=0
    this.heat=heat
  }
  /** `nearest` walks every street in the city, so the scene is settled once. */
  observe(g:Game){
    this.kind=scene(g)
  }
  /** Stars decide how many cars answer, never how close they start. */
  needed(heat:number){
    return heat===5?6:heat===4?5:heat
  }
  /** Open one call per tick so a four-star never prices six routes in a frame.
   * The queue may hold the whole deficit: a wave that cannot find a bay must not
   * stall every wave behind it. */
  task(g:Game,units:Unit[],want:number,heat:number){
    const report=this.incident
    if(!report||this.hold>0)return
    const live=units.filter(u=>u.state!=='returning').length
    const short=want-live
    if(short<1||this.calls.length>=short)return
    this.calls.push(this.plan(g,report,heat,live+this.calls.length))
  }
  /** Beat car first, then the closest division, then the next one out. Which
   * unit answers matters more than how fast it is. */
  private plan(g:Game,report:Report,heat:number,wave:number):Call{
    const rng=this.rng
    // A car already on the street answers the opening waves whatever the star
    // level. Heavy units gate on heat, not the nearest cruiser's availability,
    // and `reinforcement` is re-priced from the live roster on the next wave.
    const beat=wave<this.beatCars(heat)?this.streetUnit(g,report):null
    if(beat){
      this.claimed.add(beat.car)
      return {service:undefined,station:-1,car:beat.car,sign:this.callsign(this.home(beat.car),wave),
        release:.4+rng.range(0,.6),report,metres:beat.metres,eta:beat.metres/pace(heat),tries:0}
    }
    const service=reinforcement(heat,g.law.units)
    // Different divisions answer different waves, so backup comes off more than
    // one street instead of arriving in a single column.
    const station=this.order(g,report)[wave%3]
    const metres=this.cost(g,station,report),eta=metres/pace(heat)
    return {service,station,car:null,sign:this.callsign(station,wave),
      release:2.1+wave*max(1.5,4.2-heat*.44)+rng.range(0,1.4),
      report,metres,eta,tries:0}
  }
  /** How many of the opening waves go to cars already on the street. One or two,
   * never the whole response: divisions carry the call, a beat car just buys
   * time on the way there. */
  private beatCars(heat:number){
    return clamp(1+Math.floor(heat/3),1,2)
  }
  private callsign(index:number,wave:number){
    const p=this.stations[index]
    return `${p.number}-${alphabet[(p.number+wave)%alphabet.length]}`
  }
  /** Only the credible responders get a route priced. Straight-line ranking is
   * wrong often enough across the channel to be worth checking. */
  private order(g:Game,report:Report){
    const list=this.stations.map((p,i)=>[i,distSq(p,report)] as [number,number])
    list.sort((l,r)=>l[1]-r[1])
    const priced=list.slice(0,3).map(e=>({i:e[0],metres:this.cost(g,e[0],report)}))
    priced.sort((l,r)=>l.metres-r.metres)
    return priced.map(e=>e.i)
  }
  private cost(g:Game,station:number,report:Report){
    return pathLength(g.city.roads.path(this.egress(g,station,report),report))
  }
  /** The frontage lane that faces the incident, so a car pulls out of the bay
   * rather than into the kerb. */
  private egress(g:Game,station:number,report:Report):Pose{
    const p=this.stations[station]
    return distSq(p.egress[0],report)<distSq(p.egress[1],report)?p.egress[0]:p.egress[1]
  }
  /** Price the nearest few beat cars on the network, not as the crow flies. */
  private streetUnit(g:Game,report:Report){
    const near:Vehicle[]=[]
    for(const c of g.autos){
      if(!available(c)||this.claimed.has(c)||distSq(c,report)>sq(660))continue
      near.push(c)
      if(near.length>7)break
    }
    let chosen:{car:Vehicle,metres:number}|undefined
    for(const car of near){
      const metres=pathLength(g.city.roads.path(car,report))
      if(metres>660)continue
      if(!chosen||metres<chosen.metres)chosen={car,metres}
    }
    return chosen
  }
  /** Put queued calls on the air as their release time arrives. */
  release(g:Game,units:Unit[],dt:number){
    for(let i=this.calls.length-1;i>=0;i--){
      const call=this.calls[i]
      call.release-=dt
      if(call.release>0)continue
      const unit=this.field(g,call)
      // The bay is blocked or the beat car got destroyed. Retry shortly, and
      // drop the wave after a few failed attempts so one unfieldable call cannot
      // hold the whole response behind it.
      if(!unit){
        call.release=.8
        if(++call.tries>4)this.calls.splice(i,1)
        continue
      }
      this.calls.splice(i,1)
      units.push(unit)
    }
  }
  /** Bind a vehicle to the call. A beat car keeps its body and is lifted out of
   * the traffic stream; a division car is built on its own frontage. */
  private field(g:Game,call:Call):Unit|undefined{
    let c=call.car
    if(c){
      if(!available(c)){this.claimed.delete(c);return undefined}
      g.traffic.removeDriver(c)
      c.role='police'
      setSpeed(c,clamp(c.speed,4,13))
    }else{
      const at=this.stage(g,call)
      if(!at)return undefined
      c=policeVehicle(g,at,call.service)
      setSpeed(c,call.service?8.5:12.5)
    }
    this.claimed.add(c)
    if(call.station>=0)this.raised[call.station]++
    return {
      car:c,pilot:new Pilot(c),officer:null,out:0,disabled:0,seen:false,
      state:'assigned',home:call.station,sign:call.sign,
      known:{...call.report},knownAge:call.eta,metres:call.metres,eta:call.eta,
      live:0,sweep:0,feed:0,away:0,
    }
  }
  /** A legal kerb pose on the division frontage, walked along the street until
   * the bay is clear so no cruiser is built inside a parked car. A division car
   * always starts at its own station: distance the player has to wait is decided
   * by the route, never by moving the car closer. */
  private stage(g:Game,call:Call):Pose|undefined{
    const p=this.stations[call.station]
    const toward=distSq(p.egress[0],call.report)<distSq(p.egress[1],call.report)?0:1
    const length=serviceModel(call.service).length
    const options:Pose[]=[p.egress[toward],p.egress[toward===1?0:1]]
    for(const reverse of [toward===1,toward===0]){
      for(const shift of [0,p.span*.5,-p.span*.5,p.span,-p.span])
        options.push(lanePose(p.road,reverse,clamp(p.road.len*.5+shift,12,max(13,p.road.len-12))))
    }
    // A tracked unit is too long for a kerb slot and too wide for the margin
    // around it, so it rolls from the carriageway rather than the bay.
    if(call.service!=='tank')for(const stall of p.stalls)options.push(stall)
    for(const pose of options){
      if(openWater(pose)||!g.city.isFree(pose,1.35))continue
      if(!g.traffic.clearForSpawn(pose,null))continue
      if(g.autos.some(v=>distSq(v,pose)<sq(max(7,(v.model.length+length)*.5+.2))))continue
      return pose
    }
  }
  /** The response shrank. Cancel queued calls first, then stand the excess cars
   * down, furthest from the address first, through the states they came in on. */
  stand(g:Game,units:Unit[],want:number){
    while(this.calls.length>want-this.unitsLive(units))this.calls.pop()
    const live=units.filter(u=>u.state!=='returning')
    const spare=live.length-want
    if(spare<1)return
    live.sort((l,r)=>r.eta-l.eta)
    for(let i=0;i<spare;i++)this.send(live[i],g)
    g.cue('standdown')
  }
  private unitsLive(units:Unit[]){
    return units.filter(u=>u.state!=='returning').length
  }
  /** Stand a single unit down. An officer still afoot rejoins before the car
   * moves, which the foot planner handles through the same state. */
  send(u:Unit,g:Game){
    if(u.state==='returning')return
    u.state='returning'
    u.live=0
    u.away=0
    u.seen=false
  }
  /** Where a standing-down car is going. Both figures are cheap lookups. */
  stall(u:Unit){
    const p=this.stations[max(0,u.home)]
    return distSq(p.egress[0],u.car)<distSq(p.egress[1],u.car)?p.egress[0]:p.egress[1]
  }
  forget(c:Vehicle){
    this.claimed.delete(c)
  }
  clear(){
    this.calls.length=0
    this.claimed.clear()
    this.incident=null
    this.age=Infinity
    this.hold=0
    this.raised.fill(0)
    this.incoming=null
    this.responding=0
  }
  /** Once per frame over units only. Reads cached figures, never the graph. */
  tick(g:Game,units:Unit[],dt:number){
    // The page goes out on its own beat: radio blip, then cars start rolling.
    if(this.hold>0){
      this.hold=max(0,this.hold-dt)
      if(!this.hold){
        g.cue('dispatch')
        g.say('Dispatch to all units','Cars respond to the reported sighting',2.3)
      }
    }
    this.responding=0
    let nearest:{sign:string,distance:number,bearing:number,seconds:number}|null=null
    for(const u of units){
      if(u.state==='returning')continue
      this.responding++
      if(u.state==='engaged')continue
      const d=dist(u.car,g.p),seconds=max(0,u.eta)
      // Bearing is relative to where the player is looking, so the arrow and the
      // stereo pan both read it without knowing about the camera.
      if(!nearest||d<nearest.distance)
        nearest={sign:u.sign,distance:d,bearing:angle(bearing(g.p,u.car)-g.p.h),seconds}
    }
    this.incoming=nearest
    if(this.incident)this.age+=dt
  }
}

/** Whether this unit can perceive the suspect unaided: sight, or sound at close
 * range through an open street. Nothing hands a cruiser the live position. */
export function perceive(g:Game,u:Unit,heat:number){
  const a=u.officer??u.car
  const d=g.flight.active?hypot(a.x-g.p.x,a.y-g.p.y,a.z-g.p.z):dist(a,g.p)
  if(d<(g.law.searching?40:59)+heat*5.5&&visible(g,u))return true
  // Engines and tyres carry a sighting inward of a wall, and a fast car is
  // loud. This never reads through geometry.
  const ride=g.roadVehicle
  const voice=ride?15+min(15,hypot(ride.vx,ride.vz)*.85):9.5
  return d<voice&&g.city.trace(a,g.p,min(a.y,g.p.y)+1.3,.07,true)>.997
}

/** One tick of the response state machine for a single car. Returns true when
 * the unit is close enough and slow enough to put an officer on the street. */
export function advance(g:Game,u:Unit,index:number,dt:number){
  const heat=g.heat
  u.live+=dt
  if(u.state!=='engaged')u.knownAge+=dt
  u.feed-=dt
  measure(g,u)
  // A sighting re-files the address for this unit alone. `seen` is settled by
  // the pursuit loop once per frame, so perception is never paid for twice.
  if(u.seen){u.known=remember(g);u.knownAge=0}
  switch(u.state){
    // The call is acknowledged and the car is pulling out of the bay. It only
    // counts as travelling once it is physically rolling on its route.
    case 'assigned':
      approach(g,u,dt,7.4+heat*1.2)
      if(u.seen)return engage(g,u,index,dt)
      if(abs(u.car.speed)>4.4||u.live>2.4)go(u,'enroute')
      return false
    case 'enroute':
      approach(g,u,dt,13.6+heat*2.3)
      // A cruiser never chases from approach without perception. It either
      // earns the position or it finishes the drive and starts looking.
      if(u.seen)return engage(g,u,index,dt)
      if(u.metres<28||dist(u.car,u.known)<arrivalRadius(heat)||
        u.live>max(45,u.eta*2.2))go(u,'searching')
      return false
    case 'searching':
      if(u.seen||relay(g,u))return engage(g,u,index,dt)
      // Still driving to a report dispatch stands behind. Then it must search.
      if(u.knownAge<freshWindow(heat)){
        approach(g,u,dt,12.4+heat*1.9)
        return false
      }
      return hunt(g,u,dt)
    case 'engaged':
      if(u.seen||relay(g,u))return drivePatrol(g,u,index,dt)
      go(u,'searching')
      return hunt(g,u,dt)
    case 'returning':
      u.away+=dt
      home(g,u,dt)
      return false
  }
}

/** A state may only change through here, so the cause is always the same one
 * the transition is named for. */
function go(u:Unit,state:UnitState){
  u.state=state
  u.live=0
  if(state==='searching')u.sweep++
  if(state==='engaged')u.knownAge=0
}

function measure(g:Game,u:Unit){
  const path=u.pilot.path
  // Whatever the pilot is actually driving is the only honest number. Capping
  // this against the straight-line gap is how a car ends up promised in nine
  // seconds and arriving in forty.
  u.metres=path.length>1?routeRemaining(path,u.car):dist(u.car,u.known)
  u.eta=u.metres/pace(g.heat)
}

/** Drive the route dispatch issued. Never direct, so the street network decides
 * the line and an approaching car cannot cut across a channel it cannot cross. */
function approach(g:Game,u:Unit,dt:number,top:number){
  const c=u.car
  u.pilot.drive(g.city,g.autos,u.known,min(c.model.maxSpeed,top),dt,{
    breakPost:g.breakPost,direct:false,arrive:0,pressure:false,targetCar:null,clock:g.time,
  })
}

/** Only the ship may hand over a live position, and only once it is actually
 * working the scene rather than climbing out of an airfield. */
function relay(g:Game,u:Unit){
  const air=g.law.helicopter,cad=g.law.cad
  if(!air||!air.onStation||!cad.incident||u.feed>0)return false
  u.feed=2.6+(u.car.id%5)*.34
  if(u.state==='enroute')return false
  u.known={...cad.incident}
  u.knownAge=cad.age
  return cad.age<1.4
}

function engage(g:Game,u:Unit,index:number,dt:number){
  go(u,'engaged')
  if(!u.seen)g.law.contact(g,u)
  return drivePatrol(g,u,index,dt)
}

/** A stale report becomes a pattern over the streets around it, never a line on
 * the live hero. Advanced one cursor at a time off a cached junction ring. */
function hunt(g:Game,u:Unit,dt:number){
  const c=u.car
  if(!u.sweepTo||distSq(c,u.sweepTo)<sq(13)||u.live>5.4){
    u.live=0
    u.sweep++
    u.sweepTo=sweepPoint(g,u)
  }
  const target=u.sweepTo
  const direct=distSq(c,target)<sq(44)&&clear(g,c,target)
  u.pilot.drive(g.city,g.autos,target,min(c.model.maxSpeed,10.8+g.heat*1.5),dt,{
    breakPost:g.breakPost,direct,arrive:2.8,pressure:false,targetCar:null,clock:g.time,
  })
  // Close enough and slow enough to walk the rest of it on foot.
  return c.service!=='tank'&&dist(c,u.known)<(g.heat>=2?19:14.5)&&abs(c.speed)<3.8&&u.disabled<=0
}

/** Walk the streets meeting the reported block. Deterministic from the unit id,
 * so two cruisers searching the same report cover different ground. */
function sweepPoint(g:Game,u:Unit):Point{
  const near=g.city.roads.nearest(u.known),road=near.road
  const ring=[road]
  for(const j of [road.a,road.b])
    for(const r of j.roads)if(!ring.includes(r)&&!r.bridge)ring.push(r)
  const r=ring[(u.sweep+u.car.id)%ring.length]
  const step=(((u.sweep+u.car.id)*.382)%1)
  const at=clamp(r.len*(u.sweep%2?.16+step*.68:.9-step*.68),12,max(13,r.len-12))
  return lanePose(r,(u.sweep>>1)%2===0,at)
}

/** Stand down is a drive, not a deletion. The car returns to its division and
 * is only removed once it is distant and unobserved. */
function home(g:Game,u:Unit,dt:number){
  const at=g.law.cad.stall(u)
  u.known.x=at.x
  u.known.z=at.z
  u.known.h=at.h
  u.known.driving=false
  u.known.speed=0
  u.metres=dist(u.car,at)
  u.pilot.drive(g.city,g.autos,at,min(u.car.model.maxSpeed,11.6),dt,{
    breakPost:g.breakPost,direct:false,arrive:2.4,pressure:false,targetCar:null,clock:g.time,
  })
}

/** Clear to leave the street: standing down for a moment, well out of range,
 * nobody watching, and most of the way back to the division. */
export function canRetire(g:Game,u:Unit){
  if(u.away<2.4||u.officer)return false
  const d=dist(u.car,g.p)
  if(d<96||u.seen)return false
  if(u.metres>44)return false
  if(d<170&&g.city.trace(u.car,g.p,u.car.y+1.55,.07,true)<1)return false
  return true
}

/** The lead car stays close. Support cars aim for staggered positions
 * when there is room, and queue farther back at a standstill. */
export function drivePatrol(g:Game,u:Unit,index:number,dt:number){
  const c=u.car
  const last=u.known,unseen=u.knownAge
  const range=dist(c,last)
  const {driving,speed,h}=last
  const spread=index?min(3.25,1.55+.52*index)*(index%2?1:-1):0
  const moving=speed>5
  let goal:Point=last
  if(!u.seen){
    // Extrapolate briefly from the last observation, then inspect that
    // neighbourhood. Neither the destination nor speed reads a hidden player.
    const push=min(7,speed*.44)*clamp(1-unseen/1.5)
    const probe=translate(last,h,push,range<19?spread:0)
    if(clear(g,last,probe))goal=probe
  }else if(moving&&range<70){
    const lead=driving?clamp((speed-4)*(.32+min(2,index)*.19),0,13):min(4.5,speed*.48)
    const probe=translate(last,h,lead,spread)
    if(clear(g,last,probe)&&g.city.isFree(probe,1.09))goal=probe
  }else if(index&&range<32){
    const probe=translate(last,h,0,spread)
    if(clear(g,last,probe)&&g.city.isFree(probe,1.1))goal=probe
  }
  const direct=distSq(c,goal)<58**2&&clear(g,c,goal)
  const close=driving?(c.model.length+last.length)*.5+.55:g.heat>=2?8.4:4.2
  const spacing=close+min(index,3)*(driving?3.5:1.8)
  // A tank holds its road position. It has no officer to dismount, so
  // waiting for the player must not trigger the car pilot's jam recovery.
  if(c.service==='tank'&&!driving&&u.seen&&range<spacing+1.1&&abs(c.speed)<.88){
    setSpeed(c,0)
    c.throttle=0
    c.brake=true
    c.pitch=c.roll=0
    return false
  }
  const carry=u.seen?speed:speed*clamp(1-unseen/1.8)
  const top=u.disabled?0:clamp(carry+5.8+range*.17+g.heat*1.43,14.2,min(c.model.maxSpeed,20.7+g.heat*5.07))
  u.pilot.drive(g.city,g.autos,goal,top,dt,{
    breakPost:g.breakPost,direct,arrive:!u.seen?2.45:!driving||carry<7?spacing:0,
    pressure:driving&&u.seen,targetCar:u.seen?g.ride:null,urgent:true,clock:g.time
  })
  // Once close to the last reported on-foot position, stop driving and
  // continue around props on foot. Never deploy from a moving patrol.
  return c.service!=='tank'&&!driving&&range<(g.heat>=2?19:14.5)&&abs(c.speed)<3.8&&u.disabled<=0
}
