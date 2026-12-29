import { abs, bearing, clamp, dist, distSq, hypot, max, min, sin, sq, translate } from '../core/math'
import type { Point, Pose } from '../core/math'
import { START, lanePose, openWater } from '../world/roads'
import type { City } from '../world/city'
import { closestPad } from '../world/airfields'
import type { Game } from './game'
import { carHit, collide, contacts, resetCar, setSpeed } from './vehicle'
import type { Vehicle } from './vehicle'
import {Cad, advance, available, canRetire, perceive, remember} from './action/dispatch'
import type {Report} from './action/dispatch'
import {AirSupport} from './action/air-support'
import {VehicleAccess} from './access'
import {followOnFoot} from './action/officers'
import type {Intent} from './action/officers'
import {repair} from './damage'
import { Pilot } from './pilot'
import {TankFire} from './action/tank-fire'

export interface Officer extends Pose {
  y:number
  stride:number
  speed:number
  attackEnd?:number
  /** Seconds the cuffs are still being worked on the suspect; the scene
   * drives this officer's body directly while it is set. */
  cuff?:number
  /** Countdown on the drive-through grab before the knees go down. */
  grab?:number
  path:Point[]
  replan:number
  intent?:Intent
  destination?:Point
  sweep?:Point
  turn?:number
}
/** How close a car is to having the suspect. `assigned` is a call sitting on a
 * division board, `enroute` is driving the network route, `searching` has
 * arrived and lost the address, `engaged` is on the suspect, and `returning`
 * has been stood down and is driving back to its own frontage. */
export type UnitState='assigned'|'enroute'|'searching'|'engaged'|'returning'
export interface Unit {
  car:Vehicle
  pilot:Pilot
  officer:Officer|null
  out:number
  disabled:number
  seen:boolean
  state:UnitState
  /** Precinct index this car belongs to. -1 means it came off the street. */
  home:number
  /** CAD designator, e.g. `21-Adam`. */
  sign:string
  /** Where this unit believes the suspect is. Never the live hero. */
  known:Report
  /** Seconds since anything real refreshed `known`. */
  knownAge:number
  /** Metres of road left to drive, and the seconds that will take. */
  metres:number
  eta:number
  /** Seconds in the current state, and how many street sweeps this car ran. */
  live:number
  sweep:number
  /** Countdown before the aircraft may hand this car another fix. */
  feed:number
  /** Seconds spent standing down, for the leave-the-street check. */
  away:number
  sweepTo?:Point
}
export class Pursuit {
  readonly tanks=new TankFire()
  readonly cad:Cad
  units:Unit[]=[]
  helicopter:AirSupport|null=null
  age=0
  arrest=0
  unseen=0
  duration=0
  evaded=0
  arrests=0
  triggerGrace=0
  cooldown=0
  sinceIncident=0
  closest=Infinity
  active=false
  /** How convinced the department is of the suspect's face, 0..1. It outlives
   * any single incident: a booked face never fully fades, and a known face
   * keeps every future call shorter to earn. */
  known=0
  /** The outfit last matched to that face. New clothes spoil the match, not
   * the memory, so the description on file goes stale under a fresh fit. */
  fit=''
  /** Enough of a face on file for the prints to be going up. */
  get posted(){return this.known>=.5}
  /** A weapon went off during this incident. Stays lit until the file closes. */
  armed=false
  /** Seconds since a unit last had eyes on the suspect. Drives the street board. */
  witness=0
  /** Has any unit actually laid eyes on the suspect during this incident? The
   * board stays blank until somebody radios a sighting — a filed report alone
   * earns no stars on screen, because nobody has connected you to it yet. */
  spotted=false
  /** A staged cuffing, not a teleport. One command, then whatever the suspect
   * does decides the order of the rest: a shot across, the Taser, the ground.
   * `0` when nobody is being arrested. */
  cuffPhase=0
  /** Frozen solid: the suspect is down and the wrists are being worked. */
  get cuffPinned(){return this.cuffPhase>=2}
  get cuffing(){return this.cuffPhase>0}
  private cuffT=0
  private cuffWarned=false
  private cuffHard=false
  private cuffSaid=false
  /** The one cop holding the suspect down. Everyone else stands guard. */
  private cuffOfficer:Officer|null=null
  private reports=0
  private lastKnown:Report={...START,speed:0,driving:true,length:4.88}
  private lastContact=-9
  /** How many cars dispatch may keep on this incident right now. Star level sets
   * the ceiling; a cold trail shaves it one cruiser at a time. */
  private budget=0
  private cooling=0
  constructor(city:City){this.cad=new Cad(city)}
  get searching(){return this.active && this.unseen>=1.5}
  /** The window before a trail counts as cold. A division car closing with
   * lights on is not a cold trail, and it cannot be: dispatch now prices real
   * routes from real stations, so without the inbound time a four-star filed
   * anywhere off the beaten path would close before the first cruiser arrived.
   * Capped, because hiding does have to work eventually. */
  get fade(){
    const inbound=this.cad.incoming?min(30,this.cad.incoming.seconds):0
    // A recognised face keeps the report warm: the trail still goes cold, but a
    // department that knows who it is chasing does not give up on the address.
    return clamp((this.unseen-1.5)/max(1,this.duration+inbound)*(1-this.known*.42))
  }
  // Reports are already batched by the source. Higher responses need a
  // sustained incident, even when a weapon fires many times per second.
  report(g:Game,severity:1|2|3) {
    if(this.cooldown>0)return
    if(severity===3)this.armed=true
    const grace=this.triggerGrace,ongoing=this.active
    let levels=max(0,severity-g.heat)
    if(!levels&&g.heat<5&&(severity>1||g.heat<2)){
      const threshold=[1,1,2,3,5][g.heat]
      if(++this.reports>=threshold)levels=1
    }
    this.raise(g,levels)
    // Continue tracking new reports without restarting arrest protection.
    if(ongoing)this.triggerGrace=grace
  }
  raise(g:Game,value:number) {
    if(this.cooldown>0)return
    if(!this.active){
      this.active=true
      this.age=0;this.unseen=0;this.arrest=0
      this.budget=0;this.cooling=0
      // The opening report describes what the caller can see right now, so the
      // file starts with a live fit rather than a blank the first sighting has
      // to guess at.
      if(!this.fit)this.fit=g.outfit.top+'|'+g.outfit.shorts
      this.cad.clear()
    }
    this.lastKnown=remember(g)
    const was=g.heat
    g.heat=clamp(g.heat+value,1,5)
    g.crimes++
    // Every filed incident feeds the description, even one nobody watched.
    this.known=clamp(this.known+.028*value)
    this.duration=4.2+g.heat*1.51
    this.sinceIncident=0
    this.unseen=0
    this.triggerGrace=max(this.triggerGrace,2.55)
    // Dispatch holds the address, so the incident is filed before any car is
    // chosen. `observe` settles the street reachability once for the frame.
    this.cad.observe(g)
    this.cad.report(g,this.lastKnown,g.heat)
    this.budget=max(this.budget,this.cad.needed(g.heat))
    this.cooling=0
    if(was<g.heat) {
      this.reports=0
      if(!was){
        // A crime is not a response. Somebody phones it in, the desk takes the
        // report, and only then does the page go out. A patrol that was close
        // enough to hear it happen radios straight away; everything else buys
        // the caller a walk to a phone.
        const earshot=g.autos.some(c=>available(c)&&distSq(c,g.p)<sq(95))
        this.cad.hold=earshot?1.3:2.6+(6-g.heat)*.95+(g.time*13%1)*1.4
        g.cue('notice')
        g.say('Somebody called it in','Dispatch is taking the report',2.4)
      } else g.cue('heat')
      if(was)g.say('Pursuit escalated','More units on the street',1.8)
    }
  }
  /** First visual on the suspect by any unit. Radio traffic is throttled so a
   * four-star trickling in does not chatter a line for every arriving car. */
  contact(g:Game,u:Unit) {
    if(g.time-this.lastContact<3.4)return
    this.lastContact=g.time
    g.cue('contact')
    if(!this.searching)g.say(this.known>=.6?u.sign+' knows the face':u.sign+' has visual',
      this.known>=.6?'The BOLO matches you on the street':'Report updated from the street',1.6)
  }
  private deploy(g:Game,u:Unit) {
    const c=u.car
    for(const side of [-1,1]){
      const p=translate(c,c.h,.36,side*1.53)
      if(openWater(p)||!g.city.isFree(p,.38)||g.autos.some(v=>carHit(v,p,.38)))continue
      u.officer={...p,y:g.city.ground(p),h:bearing(p,u.seen?g.p:u.known),stride:0,speed:0,path:[],replan:0}
      setSpeed(c,0);c.brake=true
      return
    }
  }
  private guide(g:Game,u:Unit,index:number,dt:number) {
    const c=u.car,p=g.p
    const deploy=advance(g,u,index,dt)
    c.lastHit=max(0,c.lastHit-dt)
    for(const b of g.autos){
      if(b===c||b===g.ride||b===g.access?.car)continue
      const hit=contacts(c,b)
      if(!hit)continue
      const impact=collide(c,b,hit)
      g.traffic.afterContact(b,impact,hit.depth)
      if(impact>6&&distSq(p,c)<sq(21)&&c.lastHit===0) {
        g.cue('impact');c.lastHit=.37
      }
    }
    if(deploy){
      u.out+=dt
      if(u.out>.36)this.deploy(g,u)
    }else u.out=0
  }
  private removeUnit(g:Game,u:Unit,leaveCar=false) {
    if(u.officer)g.falls.cancel(u.officer)
    if(leaveCar&&u.car.role==='police')u.car.role='loose'
    if(u.car.role==='police')g.traffic.remove(u.car)
    this.cad.forget(u.car)
    const k=this.units.indexOf(u)
    if(k>=0)this.units.splice(k,1)
  }
  /** A stood-down car goes back the way it came. A cruiser pulled off a beat
   * rejoins the traffic stream; a division reserve is deleted, but only once
   * `canRetire` says nobody can see the kerb it parked at. */
  private release(g:Game,u:Unit) {
    const k=this.units.indexOf(u)
    if(k>=0)this.units.splice(k,1)
    if(u.officer)g.falls.cancel(u.officer)
    if(u.home<0&&u.car.role==='police'){
      u.car.role='loose'
      g.traffic.resume(u.car)
      this.cad.forget(u.car)
      return
    }
    this.removeUnit(g,u)
  }
  loseOfficer(g:Game,u:Unit){
    if(!u.officer)return
    g.combat.standDown(u.officer)
    u.seen=false
    // The body now belongs to the street. Retire the whole unit so this
    // empty car cannot spot the player or deploy another officer.
    u.officer=null
    this.removeUnit(g,u,true)
    g.traffic.abandon(u.car)
    this.cad.forget(u.car)
  }
  clear(g:Game) {
    this.tanks.clear(g)
    g.combat.clear()
    for(const u of this.units.slice()){
      // A cruiser pulled off a beat is a street car, not a prop. Give it back to
      // the traffic stream when the incident closes instead of deleting it, or
      // every call-out permanently thins the patrols.
      if(u.home<0&&!u.officer&&u.car!==g.ride)this.release(g,u)
      else this.removeUnit(g,u,u.car===g.ride)
    }
    this.active=false
    this.reports=0
    this.spotted=false
    this.cuffPhase=0
    this.cuffT=0
    this.cuffWarned=false
    this.cuffHard=false
    this.cuffSaid=false
    this.cuffOfficer=null
    this.armed=false
    this.witness=0
    this.helicopter=null
    this.closest=Infinity
    this.duration=this.unseen=this.arrest=this.triggerGrace=0
    this.budget=0;this.cooling=0
    this.cad.clear()
    g.heat=0
    this.cooldown=2
  }
  evade(g:Game) {
    const level=g.heat
    this.clear(g)
    this.evaded++
    const bonus=35*level
    g.funds+=bonus
    g.cue('success')
    g.say('In the clear','Escape bonus  +$'+bonus,3.52)
  }
  busted(g:Game,crash=false) {
    const scene={x:g.p.x,z:g.p.z}
    // Booking is a photograph and a set of fingerprints. Escaping a chase can
    // cool a trail; sitting in a station cell never can.
    this.known=clamp(max(this.known,.7)+.12)
    if(g.surf.active)g.surf.reset()
    g.falls.cancel(g.hero)
    g.finishAccess()
    g.traversal.reset()
    const fine=min(g.funds,40+g.heat*25)
    const station=g.city.precincts[0]
    this.clear(g)
    this.arrests++
    g.funds-=fine
    if(g.ride&&g.ride!==g.home){g.ride.role='loose';setSpeed(g.ride,0)}
    g.lastRide=g.ride=g.home
    g.home.role='player'
    repair(g.home);g.hero.health=100
    const road=g.city.roads.nearest(station).road
    resetCar(g.home,lanePose(road,true,23))
    g.home.throttle=0
    // The pilot can now leave an H4 on the road and get arrested on
    // foot. Keep the station exit free even if nobody is at the controls.
    const exitRadius=18
    const blocksExit=(p:Point)=>distSq(p,g.home)<sq(exitRadius)
    g.traffic.afterArrest(g.home,scene,exitRadius)
    g.bikes.clear(g,blocksExit)
    if(g.flight.active||g.flight.y<3&&blocksExit(g.flight))g.flight.clear(g)
    g.effects.afterArrest(g.home)
    g.nearby=null
    g.shake=0;g.submerged=0
    g.navigationUpdate=0
    g.say(crash?'Back from the clinic':'Busted',fine?'$'+fine+' paid  ·  Car recovered':'Car recovered',4.2)
    g.cue('notice')
  }
  /** Nearest officer who can still throw somebody on the ground. */
  private closer(g:Game):Officer|null{
    let best:Officer|null=null,range=Infinity
    for(const u of this.units){
      const a=u.officer
      if(!a||g.falls.has(a))continue
      const d=distSq(a,g.hero)
      if(d<range){range=d;best=a}
    }
    return best
  }
  /** Let go of the suspect: the scene either fell apart or ended in custody. */
  private releaseCuff(){
    if(this.cuffOfficer)this.cuffOfficer.cuff=undefined
    this.cuffOfficer=null
  }
  /** The meter filling is only the start of the scene. First comes the
   * command; escalation is the suspect's own decision. */
  private beginCuff(g:Game) {
    this.cuffPhase=1
    this.cuffWarned=false
    this.cuffHard=false
    this.cuffSaid=false
    this.releaseCuff()
    this.cuffT=g.driving?2.6:2.2
    g.cue('warning')
    g.say(g.driving?'Vespera PD — shut the engine off!':'Vespera PD — get on the ground!','Hands where I can see them',2.8)
  }
  /** Resistance ends on the ground: the Taser for a runner, a tackle for
   * whoever charges a officer. Both finish in the same pair of cuffs. */
  private takeDown(g:Game,a:Officer|null,violence:boolean) {
    this.cuffPhase=2
    this.cuffHard=violence
    this.cuffT=violence?3.9:3.5
    this.cuffOfficer=a
    if(a){a.grab=.55;g.combat.crack(g,a)}
    g.say(violence?'He is charging — take him down!':'Taser! Taser!','Suspect is resisting arrest',2.6)
  }
  private cuffTick(g:Game,dt:number,locked:boolean) {
    this.cuffT-=dt
    const h=g.hero
    // A cuffing needs a cop with hands on you. If the scene walked away, the
    // meter restarts rather than arresting a rumour.
    if(!locked&&!this.closer(g)){this.releaseCuff();this.cuffPhase=0;this.arrest=.7;return}
    if(this.cuffPhase===1){
      const charging=!g.driving&&h.speed>2.6&&this.closest<3.4
      const fired=g.combat.kick>.92
      const a=this.closer(g)
      if((charging||fired)&&!this.cuffWarned){
        // One round into the pavement, over the head, aimed at nobody.
        this.cuffWarned=true
        if(a)g.combat.crack(g,a)
        g.say('Final warning!','Get on the ground or we will use force',2.4)
        this.cuffT=max(this.cuffT,1.15)
        return
      }
      if(charging||fired){this.takeDown(g,a,true);return}
      if(g.driving){
        const c=g.ride
        if(c)c.brake=true
        // Engine off and slow: open the door. Access animates the climb-out.
        if(c&&!g.access&&abs(c.speed)<1.9){
          const door=VehicleAccess.begin(g,c,false)
          if(door){g.lastRide=c;g.access=door}
        }
        return
      }
      if(this.cuffT>0)return
      if(h.speed>1.5){this.takeDown(g,a,false);return}
      // Compliant: down on the knees, cuffs from behind, no force used.
      g.say('He is complying','On your knees. Hands behind your back',2.4)
      g.falls.knock(g,h,h.h,2.4,4.6,'brace')
      this.cuffPhase=2
      this.cuffSaid=true
      this.cuffHard=false
      this.cuffT=2.9
      this.cuffOfficer=a
      if(a)a.grab=.38
      return
    }
    // On the ground: the ones still in a car come out of the car first.
    if(g.driving||g.access){
      const c=g.ride
      if(c)setSpeed(c,0)
      if(c&&!g.access){
        const door=VehicleAccess.begin(g,c,false)
        if(door){g.lastRide=c;g.access=door}
      }
      if(this.cuffT<=.5&&g.driving){this.releaseCuff();this.cuffPhase=1;this.cuffT=1.4;return}
      return
    }
    if(!g.falls.has(h)){const a=this.closer(g);g.falls.knock(g,h,a?bearing(a,h):h.h,this.cuffHard?6.4:4.9,5.4,'brace')}
    // The hands-on part. One officer drives in behind the shoulder blades,
    // works the wrists behind the back and stays there until booking; the
    // ragdoll itself keeps struggling under the hold.
    const b=g.falls.active.get(h)
    let a=this.cuffOfficer
    if(!a||!this.units.some(u=>u.officer===a)||g.falls.has(a)){a=this.closer(g);this.cuffOfficer=a}
    if(b&&a){
      a.cuff=this.cuffT
      const drivingIn=(a.grab??0)>0
      a.grab=max(0,(a.grab??0)-dt)
      if(drivingIn&&a.grab<=0)g.cue('contact')
      // The head particle rides the shoulders, so it reads the fall-out axis.
      const dx=b.head.x-h.x,dz=b.head.z-h.z,len=hypot(dx,dz)||1
      const fx=dx/len,fz=dz/len
      // During the grab the chest is over the suspect; then the knees drop
      // in behind the back on the side they went down on.
      const reach=a.grab>0?.05:-.62
      a.x+=(h.x+fx*reach-a.x)*min(1,dt*(a.grab>0?12:7))
      a.z+=(h.z+fz*reach-a.z)*min(1,dt*(a.grab>0?12:7))
      a.h=bearing(a,h)
      a.y=g.city.ground(a)
      a.speed=0
      a.stride=a.grab>0?a.stride:0
      if(!b.rise){
        // Drag the hands to the small of the back. A hard takedown bucks
        // them for the first second before the cuffs take hold.
        const k=min(1,dt*2.7)
        const wob=this.cuffHard&&this.cuffT>2.4?sin(g.time*9.3)*.06:0
        const hx=h.x-fx*(.24+wob),hz=h.z-fz*(.24+wob),hy=h.y+.085
        for(const s of b.sides){
          const p=s.hand
          p.x+=(hx-p.x)*k;p.y+=(hy-p.y)*k;p.z+=(hz-p.z)*k
        }
      }
    }else this.releaseCuff()
    if(!this.cuffSaid&&this.cuffT<1.5){
      this.cuffSaid=true
      g.say('Suspect in custody','Hands cuffed behind the back',2.2)
      g.cue('latch')
    }
    if(this.cuffT<=0){
      this.cuffPhase=0
      this.releaseCuff()
      this.arrest=0
      this.busted(g)
    }
  }
  update(g:Game,dt:number) {
    this.cooldown=max(0,this.cooldown-dt)
    if(!this.active)return
    if(g.combat.defeated){this.tanks.clear(g);return}
    this.age+=dt
    this.sinceIncident+=dt
    this.triggerGrace=max(0,this.triggerGrace-dt)
    this.witness=max(0,this.witness-dt)
    this.closest=Infinity
    let detected=false,locked=false
    const p=g.p,cad=this.cad
    // Anything that classifies the suspect runs once, before the units read it.
    // `scene` searches every street in the city, so it must not run per car.
    cad.observe(g)
    cad.topUp(g,dt)
    for(let i=this.units.length-1;i>=0;i--) {
      const unit=this.units[i],c=unit.car
      if(c===g.ride||c.role!=='police'){this.removeUnit(g,unit,true);continue}
      const rolling=unit.state==='assigned'||unit.state==='enroute'
      const standing=unit.state==='returning'
      // Nobody is handed the live position, so a car working the incident is
      // judged against the address it holds, not against wherever the suspect
      // happens to be. It leaves on drifting off that, not on the suspect
      // outrunning the report.
      const off=dist(c,unit.known)
      if(openWater(c)){this.removeUnit(g,unit);continue}
      // A car that cannot finish its drive is stood down rather than deleted.
      // It heads for its own division and, if it came off a beat, rejoins the
      // traffic stream on the way, so the street keeps its patrol count.
      if(rolling&&(unit.live>220||unit.metres>1500||unit.pilot.stalled>16&&off>65)){
        cad.send(unit,g)
        continue
      }
      // A stood-down car is only removed once it is genuinely nowhere: past the
      // long way home, or stalled with the kerb it was going back to still out
      // of reach. Everything else is retired by `canRetire` at the tail here.
      // A car still on its route is exempt, because being far away is the point.
      if(standing?unit.away>240||unit.pilot.stalled>20&&unit.metres>60:
        !rolling&&off>460){
        this.release(g,unit)
        continue
      }
      unit.disabled=max(0,unit.disabled-dt)
      if(unit.officer&&g.falls.has(unit.officer)){
        unit.seen=false
        continue
      }
      // Nothing is handed a sighting. A car has to be close enough and clear of
      // geometry, or have the engine in its ear at a distance it cannot see.
      unit.seen=unit.disabled<=0&&unit.state!=='returning'&&perceive(g,unit,g.heat)
      if(unit.seen)detected=true
      if(unit.officer)followOnFoot(g,unit,unit.known,dt)
      else this.guide(g,unit,i,dt)
      const hunter=unit.officer??c
      const distance=g.flight.active?hypot(hunter.x-p.x,hunter.y-p.y,hunter.z-p.z):dist(hunter,p)
      this.closest=min(this.closest,distance)
      if(this.triggerGrace<=0&&unit.seen){
        if(g.flight.active&&g.flight.landed&&distance<5.4)locked=true
        if(g.roadVehicle&&distance<6.53&&hypot(g.roadVehicle.vx,g.roadVehicle.vz)<2.34)locked=true
        if(!g.driving&&unit.officer&&distance<1.64&&!g.hero.swimming)locked=true
      }
    }
    if(detected){
      this.spotted=true
      this.witness=3.2
      // Being looked at is what forges the memory. Witnesses match the clothes
      // to the face, so a fresh fit buys far less recognition per second — but
      // every second of eyes on you refreshes the description they hold.
      const fit=g.outfit.top+'|'+g.outfit.shorts
      const matched=this.fit===fit
      const before=this.known
      this.known=clamp(this.known+dt*(.05+g.heat*.017)*(matched?1:.4))
      this.fit=fit
      if(before<.5&&this.known>=.5){
        g.cue('notice')
        g.say('Your face is out','Wanted posters going up across the divisions',3.1)
      }
      this.lastKnown=remember(g)
      this.unseen=0
      cad.report(g,this.lastKnown,g.heat)
      this.budget=cad.needed(g.heat)
      this.cooling=0
    }else if(this.triggerGrace<=0&&!cad.hold){
      // Nothing has gone cold yet if the call is still sitting at the desk.
      // The fade clock starts when the page goes out, not when the crime does.
      this.unseen+=dt
      // Confidence in the match erodes while nobody has the suspect, faster when
      // the current fit no longer resembles the description on file. The face
      // itself never forgets, so the floor of a warm file stays high.
      this.known=max(0,this.known-dt*(this.fit===g.outfit.top+'|'+g.outfit.shorts?.0012:.0042))
      // Nobody can see the suspect. Thin the response before the incident ends,
      // starting with the car that has the longest way to drive. Only a trail
      // that has actually gone cold counts, and a five-star keeps enough units
      // hunting the address that hiding does not read as the police quitting.
      // A face on file buys the search real patience on top of the star level.
      if(this.unseen>6+g.heat*.9+this.known*5){
        this.cooling+=dt
        if(this.cooling>max(9,17-g.heat+this.known*5)){
          this.cooling=0
          this.budget=max(1+Math.floor(g.heat/2),this.budget-1)
        }
      }
    }
    cad.tick(g,this.units,dt)
    // Air support lifts with the page, not with the crime, and it launches
    // from the pad with whatever the last filed address was.
    if(g.heat>=4&&!cad.hold&&!this.helicopter)this.helicopter=new AirSupport(g.city,this.lastKnown,closestPad(this.lastKnown))
    // Star level and a cold trail both shrink the response, and the same states
    // carry a car home that carried it out.
    cad.stand(g,this.units,this.budget)
    cad.task(g,this.units,this.budget,g.heat)
    cad.release(g,this.units,dt)
    for(const unit of this.units.slice())
      if(unit.state==='returning'&&canRetire(g,unit))this.release(g,unit)
    this.helicopter?.update(g.city,this.lastKnown,this.unseen,dt)
    this.arrest=clamp(this.arrest+dt*(locked?1/(g.driving?3.24:2.7):this.cuffing?0:-.59))
    if(this.cuffing)this.cuffTick(g,dt,locked)
    else if(this.arrest>=1)this.beginCuff(g)
    else if(this.fade>=1)this.evade(g)
    else if(g.heat===5)this.tanks.update(g,dt)
  }
}
