import {Surf} from './surf'
import {waterRoute} from '../world/surf'
import {waterHeight} from '../world/tides'
import {Flight} from './flight'
import {helipad} from '../world/airfields'
import {Hotel} from './hotel'
import {orlaPoint} from '../world/orla'
import {Pomelo} from './pomelo'
import {fruitStand} from '../world/pomelo'
import {Motorcycles} from './motorcycles'
import {Traversal} from './vault'
import {Gait} from './gait'
import {Fleet} from './fleet'
import {Garage} from './garage'
import {Impacts,repair} from './damage'
import {TyreTrails} from './trails'
import {VehicleAccess} from './access'
import { PanelWork } from './panel-work'
import {Ferris} from './ferris'
import {defaultOutfit} from './outfit'
import { baseStats, safeSpawn } from './progress'
import {foamRoute} from '../world/foam-run'
import { Director } from './director'
import { footpath } from '../world/paths'
import { storeZone } from '../world/sunstop'
import { gateway } from '../world/pier'
import { Pursuit } from './pursuit'
import { abs, approach, clamp, damp, dist, distSq, hypot, max, Random } from '../core/math'
import type { Point, Pose } from '../core/math'
import { City } from '../world/city'
import {moveRunner} from './runner'
import {Wake} from './wake'
import { START, WEST_SHORE, district, openWater, pathLength, remainingRoute } from '../world/roads'
import type { Solid } from '../world/spatial'
import { collide, contacts, drive, neutral, resetCar, setSpeed } from './vehicle'
import type { DriveInput, Vehicle } from './vehicle'
import { Traffic } from './traffic'
import { FootTraffic } from './walkers'
import { Falls } from './action/falls'
import { StreetEffects } from './action/street-effects'
import type { Item } from './action/loadout'
import { Combat, onFoot } from './action/combat'
import { Gallery, arcadePoint } from './action/gallery'
import type { GalleryInput } from './action/gallery'
import type { Sight } from './action/trace'

export interface Input extends DriveInput {
  lift?:number
  gallery?:GalleryInput
  tumble?:boolean
  aim?:boolean
  fire?:boolean
  /** Which window the drive-by is hanging out of: −1 driver side, 1 passenger. */
  lean?:number
  /** Hip-fired blind snap through the glass while driving — loud, wide, cheap. */
  snap?:boolean
  slot?:number
  /** Weapon steps this tick; the mouse wheel can carry several notches. */
  cycle?:number
  sight?:Sight
  sprint: boolean
  jump: boolean
  /** Sustained jump/hand key held (diving while swimming uses this). */
  jumpHeld?: boolean
  interact: boolean
  action:boolean
  cancel:boolean
  horn: boolean
  recover: boolean
  camera: number
}
export function idle(): Input {
  return { ...neutral, sprint:false, jump:false,interact:false,action:false,cancel:false,horn:false,recover:false,camera:0 }
}

export interface Hero extends Pose {
  y: number; vy: number; speed: number; stride: number
  swimming: boolean; grounded: boolean; health: number
  /** Clothing/skin saturation 0..1 from rain and immersion; rendered wet. */
  wet?: number
  /** Dive depth offset while swimming (negative = under), metres. */
  dive?: number
  /** Breath while the head is under: seconds of air left before damage. */
  breath?: number
}

export type Cue = 'go'|'count'|'clean'|'gate'|'latch'|'enter'|'exit'|'impact'|'cash'|'splash'|'step'|'plant'|'land'|'notice'|'hop'|'heat'|'success'|'dayChime'|'nightChime'|'doorbell'|'sync'|'offbeat'|'dispatch'|'standdown'|'contact'
  |'altaCount'|'altaBeat'|'altaDrum'|'altaBell'
  |'incoming'|'cannon'|'clank'|'rattle'|'snap'|'smash'
  |Item|'pulse'|'equip'|'blast'|'ignite'|'extinguish'|'gunshot'|'baton'|'warning'|'hit'
export interface Message { title:string; sub:string; life:number; span:number }
export interface Waypoint extends Point { name:string; key?:string; job?:boolean; y?:number }
export const STEP = 1/60
export class Game {
  readonly city = new City()
  readonly traffic = new Traffic(this.city)
  readonly impacts=new Impacts()
  readonly trails=new TyreTrails()
  readonly crowd = new FootTraffic(this.city)
  readonly hotel = new Hotel()
  readonly pomelo = new Pomelo(this.crowd)
  readonly falls=new Falls()
  readonly combat=new Combat()
  readonly effects=new StreetEffects()
  readonly gallery=new Gallery()
  readonly bikes=new Motorcycles(this.city)
  readonly flight=new Flight()
  readonly surf=new Surf()
  readonly gait=new Gait()
  readonly traversal=new Traversal()
  readonly wake=new Wake()
  readonly random = new Random(81486)
  readonly hero: Hero = { ...START,y:0,vy:0,speed:0,stride:0,swimming:false,grounded:true,health:100 }
  access:VehicleAccess|null=null
  /** A hand working a door, bonnet or boot lid from outside the car. */
  readonly panel=new PanelWork()
  ride: Vehicle | null
  home: Vehicle
  lastRide: Vehicle
  nearby: Vehicle | null = null
  time = 0
  clock = 16.05
  timeScale:1|10 = 1
  private pendingTicks = 0
  rain = 0
  storm = false
  wet = 0
  outfit=defaultOutfit()
  /** The quick wheel can take the glasses off. The face remembers either way. */
  shadesOn=true
  stats=baseStats()
  funds = 250
  crimes = 0
  heat = 0
  law=new Pursuit(this.city)
  wheel=new Ferris()
  jobs=new Director(this)
  fleet=new Fleet()
  garage=new Garage(this)
  active = false
  notice: Message = {title:'',sub:'',life:0,span:0}
  goal: Waypoint | null = null
  route: Point[]=[]
  distance = 0
  street = 'Lungomare'
  district = 'Cala Lume'
  navigationUpdate = 0
  shake = 0
  interaction = 0
  horn = false
  submerged = 0
  /** Air left while trapped in a flooding cabin. */
  air = 12
  cues: Cue[] = []
  private solids: Solid[] = []
  constructor() {
    this.home = this.ride = this.lastRide = this.traffic.create(START,'evsedan','player',0x1f6f6b)
    this.jobs.track(this.jobs.night)
  }
  get p() {return this.ride ?? this.hero}
  get roadVehicle(){return this.ride??this.bikes.active}
  get driving() {return !!this.roadVehicle||this.flight.active||!!this.surf.active}
  get room(){return this.interior??this.hotel.getName(this)}
  get interior() {return this.driving?null:storeZone(this.hero)}
  get autos() {return this.traffic.autos}
  get mph() {return this.ride ? Math.round(hypot(this.ride.vx,this.ride.vz)*2.23694) : this.flight.active?this.flight.mph:this.surf.active?this.surf.mph:this.bikes.mph}
  say(title: string, sub = '', life = 3) {
    this.notice = {title,sub,life,span:life}
  }
  cue(type: Cue) {if(this.cues.length < 15) this.cues.push(type)}
  /**
   * Say out loud what a crash just cost.
   *
   * The trim list is drained here rather than in the renderer because a fitting can come off
   * a car nobody is looking at, and the noise of it still has to reach the street the player
   * is standing in. Only the car the player is driving gets a line on screen, so a fight
   * going on behind the buildings cannot fill the banner with other people's dents.
   */
  private reportTrim(){
    const list=this.impacts.parts
    for(const e of list){
      if(hypot(e.x-this.p.x,e.z-this.p.z)>62)continue
      // A mirror takes its glass with it; a bumper cover is sheet plastic and clips.
      this.cue(e.slot<2?'snap':'smash')
      if(e.carId!==this.ride?.id)continue
      if(e.slot<2)this.say(e.state===2?'Bumper torn off':'Bumper cracked loose',
        e.state===2?'That is the whole end of it':'It hangs from its clips',2.2)
      else this.say(e.state===2?'Mirror gone':'Mirror hanging by a wire',
        e.state===2?'Glass is on the road behind you':'It drags in the slipstream',2.2)
    }
    list.length=0
  }
  toggleSpeed() {
    this.timeScale=this.timeScale===1?10:1
  }
  private plan(target:Waypoint){
    if(this.flight.active)return [{x:this.p.x,z:this.p.z},target]
    if(target.key?.startsWith('skimmer-')||foamRoute(target.key)){
      if(this.surf.active||this.hero.swimming&&this.p.x<WEST_SHORE)return waterRoute(this.p,target)
      // Leave Lungomare before the lifeguard cabin and walk past the steps.
      const land={x:WEST_SHORE+.31,z:target.z}
      const near=!this.driving&&this.p.x<4&&distSq(this.p,land)<94**2
      const start=near?this.p:{x:-6,z:target.z+5.5}
      const path=footpath(this.city,start,land,.68,6)
      const coast=path.length?path.slice(!near&&distSq(path[0],start)<.01?1:0):[{x:-44,z:target.z+5.5},{x:-60,z:target.z+5.5},land]
      return [...(near?[]:this.city.roads.path(this.p,start)),...coast,target]
    }
    if(target.key===arcadePoint.key&&this.district!=='Lume Pier'){
      return [...this.city.roads.path(this.p,gateway),{x:-102,z:gateway.z},target]
    }
    if(this.district==='Lume Pier'&&district(target)==='Lume Pier'&&distSq(this.p,target)>39*39){
      // The road graph ends on Lungomare. Stay on the planks for local routes.
      const joint={x:-102,z:-180}
      return [{x:this.p.x,z:this.p.z},...((this.p.x>=-99)!==(target.x>=-99)?[joint]:[]),target]
    }
    if(!this.driving&&distSq(this.p,target)<39*39){
      const nav=footpath(this.city,this.p,target,.46,10)
      if(nav.length)return nav
    }
    return this.city.roads.path(this.p,target)
  }
  waypoint(target: Waypoint | null) {
    if(this.flight.auto&&this.flight.destination?.key!==target?.key)this.flight.manual()
    this.goal = target
    this.route = target ? this.plan(target):[]
    this.distance = pathLength(this.route)
    this.navigationUpdate = 0
  }
  wetWeather(rain = !this.storm) {
    this.storm=rain
    this.say(rain?'Tropical shower':'Clear skies',this.district,2)
  }
  notifyHeat(value: number) {this.law.raise(this,value)}
  rescue(){
    if(this.heat){this.law.busted(this,true);return}
    // Recover the occupied transport before assigning the home car.
    // Otherwise an interrupted flight leaves the hero in both vehicles.
    if(this.jobs.busy)this.jobs.end(false,'Returned to the clinic.')
    if(this.flight.active)this.flight.clear()
    if(this.surf.active)this.surf.reset()
    if(this.bikes.active)this.bikes.clear(this)
    this.finishAccess()
    this.falls.cancel(this.hero)
    this.combat.clear()
    this.hero.health=100
    if(this.ride&&this.ride!==this.home)this.ride.role='loose'
    this.ride=this.lastRide=this.home
    this.home.role='player'
    repair(this.home)
    this.recover()
    this.say('Back from the clinic','Car recovered')
  }
  recover() {
    this.hotel.cancel()
    this.gallery.close()
    if(this.combat.defeated){this.rescue();return}
    if(this.jobs.cloud.active){this.jobs.cloud.reset(this);return}
    if(this.jobs.foam.active){this.jobs.foam.reset(this);return}
    if(this.flight.active){this.flight.recover(this);return}
    if(this.surf.active){this.surf.returnToFlag(this);return}
    if(this.bikes.active)this.bikes.clear(this)
    if(this.ride?.ignition!==undefined)return
    this.falls.cancel(this.hero)
    if(this.garage.active)this.garage.close()
    this.gait.reset()
    this.traversal.reset()
    this.wake.clear()
    if(this.jobs.race.active){this.jobs.race.reset(this);return}
    if(this.jobs.tide.active)this.jobs.end(false,'You left High Tide.')
    if(this.jobs.cut.active)this.jobs.end(false,'You left Cut Through.')
    this.panel.cancel(this)
    const cancelled=this.jobs.sunline.active?'Vesper Line fare cancelled':this.jobs.fresh.active?'Fresh Route cancelled':''
    if(cancelled)this.jobs.end(false,cancelled)
    this.finishAccess()
    if(this.wheel.active){this.wheel.exit(this);return}
    const pose=safeSpawn(this,this.p,this.ride)
    if(this.ride) resetCar(this.ride,pose)
    else Object.assign(this.hero,pose,{speed:0,y:0,vy:0,grounded:true,swimming:false})
    this.shake = this.submerged = 0
    this.navigationUpdate=0
    this.say('Back on the road',cancelled||this.city.roads.nearest(pose).road.name,2)
  }
  finishAccess(){
    this.access?.finish(this)
    this.access=null
  }
  interact() {
    if(this.falls.has(this.hero)||this.combat.defeated)return
    if(this.ride?.ignition!==undefined||this.garage.active||this.interaction>0||this.access||this.panel.active||this.traversal.active||this.wheel.active||this.jobs.locked)return
    if(this.jobs.cloud.active){this.jobs.cloud.reset(this);return}
    if(this.jobs.foam.active){this.jobs.foam.reset(this);return}
    if(this.jobs.race.active||this.jobs.tide.active||this.jobs.cut.active){this.say('Race in progress','Leave the race from the map.',2);return}
    if(this.jobs.sunline.active){this.say('Passenger on board','Stop at the drop-off or abandon the job from the map.',2.8);return}
    if(this.hotel.getName(this)){
      if(this.hotel.terrace(this))this.flight.interact(this)
      return
    }
    if(this.surf.interact(this)||this.flight.interact(this)||this.bikes.interact(this))return
    const exiting=!!this.ride
    const c=this.ride??this.traffic.closest(this.hero,3.67)
    if(!c||!exiting&&(this.hero.swimming||!this.hero.grounded||this.city.trace(this.hero,c,1.2,.06,true)<1)){
      this.say('Get closer','Stand next to a stopped car',1.6);return
    }
    if(exiting&&hypot(c.vx,c.vz)>4.9){this.say('Slow down','Stop to leave the car',1.8);return}
    if(c.role==='rival'){this.say('Driver busy','Find another car',1.6);return}
    const access=VehicleAccess.begin(this,c,!exiting)
    if(!access) {this.say('Door blocked',exiting?'Find an open spot':'Try another side',1.8);return}
    this.access=access
    if(exiting)this.lastRide=c
    else {
      this.traffic.removeDriver(c)
      if(!c.owner&&!c.hot){
        c.hot=true
        this.law.report(this,1)
        this.say('Car reported',c.model.name,2.2)
      }else this.say(c.model.name,this.street,2)
      if(c!==this.lastRide)this.stats.changes++
    }
    this.navigationUpdate=0
  }
  private movePerson(i: Input,dt: number) {
    const h=this.hero,inside=!!this.room
    moveRunner(this,i,dt,this.solids,this.jobs.caffeine>0)
    if(!inside&&this.room)this.cue(this.interior?'doorbell':'sync')
    this.nearby=this.room||h.swimming||!h.grounded||this.traversal.active?null:this.traffic.closest(h,3.67)
  }
  readonly breakPost=(s:Solid,heading:number,speed:number)=>this.effects.debris.strike(this,s,heading,speed)
  private dynamics(input: Input,dt: number) {
    for(const c of this.autos) {
      c.lastHit = max(0,c.lastHit-dt)
      c.impact = 0
      if(c.role==='loose') {
        drive(c,{...neutral,handbrake:true},this.city,this.wet,dt,this.breakPost,this.time,this.rain)
        if(hypot(c.vx,c.vz)<.1&&abs(c.spin)<.07) {
          c.role='parked'; c.brake=false; setSpeed(c,0)
        }
      }
    }
    if(this.access){
      if(this.access.tick(this,dt))this.finishAccess()
      return
    }
    const c=this.ride
    if(!c) {
      if(this.panel.active){
        if(this.flight.active||this.surf.active||this.bikes.active||this.wheel.active||this.falls.has(this.hero))this.panel.cancel(this)
        else { this.panel.tick(this,dt); return }
      }
      if(this.flight.active)this.flight.move(this,this.jobs.cloud.control(this,input),dt)
      else if(this.surf.active)this.surf.move(this,input,dt)
      else if(this.bikes.active)this.bikes.move(this,input,dt)
      else if(!this.wheel.active&&!this.falls.has(this.hero))this.movePerson(input,dt)
      return
    }
    if(c.wreckedAt!==undefined){setSpeed(c,0);return}
    drive(c,input,this.city,this.wet,dt,this.breakPost,this.time,this.rain)
    this.horn=input.horn
    for(const b of this.autos) {
      if(c===b)continue // contacts already culls using both vehicle lengths
      const hit=contacts(c,b)
      if(!hit) continue
      // Relative speed includes the other driver's contribution. A car
      // backing into us or brushing the door is not a high-speed ram.
      const approach=c.vx*hit.nx+c.vz*hit.nz
      // A remote player's car is authoritative on their machine: take the
      // local bounce, then hand their body back untouched.
      const kept=b.remote?{x:b.x,z:b.z,vx:b.vx,vz:b.vz,spin:b.spin}:null
      const force=collide(c,b,hit)
      if(kept)Object.assign(b,kept)
      this.traffic.afterContact(b,force,hit.depth)
      if(!b.remote&&approach>20&&force>22&&!this.jobs.race.active&&c.lastHit<=0&&
        b.role!=='police'&&b.role!=='rival'&&(!this.heat||this.law.sinceIncident>11)){
        this.law.report(this,1)
      }
    }
    if(c.impact>2 && c.lastHit<=0) {
      c.lastHit=.36
      c.health=clamp(c.health-max(c.impact-5,0)*.6,0,100)
      if(!c.health&&c.impact>4)this.effects.ignite(this,c)
      // Grazes should thud, not rattle the whole frame. Only a real crash shakes.
      this.shake=clamp((c.impact-1.5)/30,.03,.82)
      this.cue('impact')
    }
    if(waterHeight(c,this.time,this.rain)>c.y+.4) {
      if (this.submerged===0) this.cue('splash')
      this.submerged+=dt
      // No tow truck: the car floats, floods and sinks on its own curve
      // (vehicle.ts). Staying in a submerged cabin burns air, then health;
      // getting out (F) and swimming up is the way out, GTA-style.
      const cabinUnder=c.y+c.model.height*.72<waterHeight(c,this.time,this.rain)
      if(this.driving&&cabinUnder){
        this.air-=dt
        if(this.air<0){
          this.hero.health=Math.max(0,this.hero.health-dt*9)
          if(!this.hero.health){this.recover();this.say('Pulled from the water',this.street)}
        }
      } else this.air=Math.min(12,this.air+dt*2)
    } else { this.submerged=0; this.air=Math.min(12,this.air+dt*2) }
    if(this.hero.swimming&&(this.hero.breath??14)<0&&this.hero.health<=0) this.recover()
  }
  private navigation() {
    const s=this.city.roads.nearest(this.p)
    this.street=s.road.name
    this.district=district(this.p)
    if(this.surf.active){this.street=this.surf.active.home.name;this.district='Offshore'}
    if(this.district==='Lume Pier')this.street=this.wheel.active?'Windward Star':this.p.x<-99?'The Midway':'Boardwalk'
    if(!this.goal) return
    if(this.flight.active){
      this.route=this.plan(this.goal)
      this.distance=dist(this.p,this.goal)
      if(helipad(this.goal.key))return
    }
    if(this.goal.key==='aircraft'&&distSq(this.flight,this.goal)>1){
      this.goal=this.flight.waypoint
      this.route=this.plan(this.goal)
    }
    if(this.goal.key?.startsWith('bike-')){
      const bike=this.bikes.all.find(b=>'bike-'+b.kind===this.goal!.key)
      if(bike&&distSq(bike,this.goal)>1.5**2){
        Object.assign(this.goal,{x:bike.x,z:bike.z})
        this.route=this.plan(this.goal)
      }
    }
    const rem=remainingRoute(this.route,this.p)
    this.route=rem.distance>(this.room?1.28:6)?this.plan(this.goal):rem.points
    this.distance=pathLength(this.route)
    const close=this.goal.key===orlaPoint.key||this.goal.key===fruitStand.key||this.goal.key===arcadePoint.key||this.goal.key?.startsWith('bike-')||this.goal.key?.startsWith('skimmer-')
    if(!this.goal.job&&dist(this.goal,this.p)<(close?2.2:8)) {
      this.say('You’ve arrived',this.goal.name,3)
      this.cue('success')
      this.waypoint(null)
    }
  }
  // Scale elapsed time once, keeping physics and input edges at the fixed tick rate.
  advance(seconds:number,sample:()=>Input) {
    this.pendingTicks+=seconds*this.timeScale/STEP
    const ticks=Math.floor(this.pendingTicks+1e-9)
    this.pendingTicks-=ticks
    for(let i=0;i<ticks;i++)this.step(sample())
  }
  step(input: Input,dt=STEP) {
    if(this.garage.active||this.hotel.control(this,input,dt))return
    input=this.hotel.round?this.hotel.takePosition(this,idle(),dt):this.gallery.control(this,input,dt)??idle()
    this.time+=dt
    this.clock=(this.clock+dt/120)%24
    this.rain=approach(this.rain,this.storm?1:0,dt*.24)
    this.wet=approach(this.wet,this.rain,dt*(this.storm?.17:.045))
    this.shake=damp(this.shake,0,7,dt)
    this.interaction=max(0,this.interaction-dt)
    this.notice.life=max(0,this.notice.life-dt)
    const onWheel=this.wheel.active
    const loading=this.jobs.sunline.transferring
    if(input.tumble&&this.hero.grounded&&!this.jobs.busy&&!input.recover){
      this.falls.knock(this,this.hero,this.hero.h,3.7+this.hero.speed*.49,.98)
    }
    const down=this.falls.has(this.hero)||this.combat.defeated>0
    const control=this.jobs.locked||onWheel||this.access||this.panel.active||loading||down?idle():input
    this.wheel.tick(this,input,dt)
    if(control.interact) this.interact()
    if(control.recover||input.recover&&(this.access||loading||down)) this.recover()
    const pedestrian=this.flight.active||this.surf.active?undefined:this.ride?(this.jobs.sunline.transferring?this.jobs.sunline.rider!:undefined):this.hero
    const f=this.flight
    const landing=f.y<13&&(f.landed||f.mode==='here'||f.speed<5&&f.vy<0)?f:undefined
    this.traffic.update(this.time,dt,this.p,pedestrian,landing)
    // The right button can still orbit the camera in water and during races.
    this.dynamics(control.aim&&onFoot(this)?{...control,sprint:false}:control,dt)
    this.bikes.update(this,dt)
    this.flight.update(this,dt)
    this.surf.update(this,dt)
    this.falls.update(this,dt)
    this.combat.update(this,control,dt)
    this.law.update(this,dt)
    this.effects.update(this,dt)
    this.combat.respond(this,dt)
    const fallen=this.falls.has(this.hero)||this.combat.defeated>0
    this.jobs.update(fallen?idle():input,dt)
    if(!fallen&&!this.bikes.active&&!this.flight.active&&!this.surf.active){
      this.gait.update(this,dt)
      this.traversal.guide(this)
    }
    this.wake.update(this)
    this.impacts.update(this.autos,this.time,dt)
    this.reportTrim()
    this.trails.update(this.city,this.autos,this.p,this.roadVehicle,this.time,dt,this.wet)
    if(this.active||this.jobs.busy||this.p.speed>.01){
      const stats=this.stats
      stats.seconds+=dt
      if(this.ride){
        stats.metres+=hypot(this.ride.vx,this.ride.vz)*dt
        stats.fastest=max(this.mph,stats.fastest)
      }else if(this.bikes.active)stats.fastest=max(stats.fastest,this.mph)
      else if(this.hero.swimming)stats.swam+=this.gait.distance
      else if(!this.driving)stats.walked+=this.gait.distance
    }
    this.crowd.step(dt,this.p,this.roadVehicle,this.horn,this.autos,this.falls,this.bikes.all,this.clock,this.rain,this.time)
    this.navigationUpdate-=dt
    if(this.navigationUpdate<=0) {this.navigation(); this.navigationUpdate=.22}
  }
}
