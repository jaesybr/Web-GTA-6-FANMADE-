import {abs,angle,bearing,clamp,cos,damp,dist,distSq,hypot,max,min,sin,translate} from '../../core/math'
import type {Pos} from '../../core/math'
import type {Game,Input} from '../game'
import type {Officer,Unit} from '../pursuit'
import type {Vehicle} from '../vehicle'
import {lerpPoint,playerTrace,pulseStart,trace} from './trace'
import {accessLayout} from '../access'
import {pierce,shootPane} from '../glass'
import {openView} from './officers'
import {Loadout} from './loadout'
import type {Gun} from './loadout'
import type {Contact,Surface} from './trace'
import type {Actor} from './ragdoll'

export interface Pulse {
  from:Pos
  to:Pos
  time:number
  patrol:boolean
  gun?:Gun
  scatter?:boolean
  kind:Surface
}
interface Warning {
  attack:'baton'|'gunfire'
  unit:Unit
  officer:Officer
  point:Pos
  elapsed:number
  duration:number
}

export function onFoot(g:Game){
  return !g.driving&&!g.access&&!g.wheel.active&&!g.garage.active&&!g.jobs.locked&&!g.jobs.tide.active&&!g.jobs.cut.active&&
    !g.jobs.race.active&&!g.traversal.active&&!g.hero.swimming&&g.hero.grounded&&!g.falls.has(g.hero)
}

/** One shared, visible warning at a time. Cadence and reactions depend on
 * simulation time alone, independent of how many frames the browser draws. */
export class Combat {
  readonly pulses:Pulse[]=[]
  aim:Contact|null=null
  focus=0
  kick=0
  toss=0
  readonly kit=new Loadout()
  get charge(){return this.kit.count}
  hit=0
  hurt=0
  hurtFrom=0
  warning:Warning|null=null
  defeated=0
  /** Which window the suspect is leaning out of, damped −1..1. Zero means the
   * arm is inside with the glass up. Set from the hold key, read by the rig. */
  lean=0
  get leaning(){return abs(this.lean)>.18}
  private reply=0
  private report=0
  private previous?:Officer
  private stagger=0

  clear(){
    this.reply=this.report=this.defeated=this.stagger=0
    this.aim=this.warning=null
    this.previous=undefined
    this.focus=this.hurt=this.hit=this.kick=this.toss=0
    this.pulses.length=0
  }
  private emit(g:Game,from:Pos,hit:Contact,gun?:Gun,scatter=false){
    const patrol=!gun
    this.pulses.push({from,to:hit.point,kind:hit.kind,time:g.time,patrol,gun,scatter})
    if(this.pulses.length>16)this.pulses.shift()
    if(scatter)return
    g.cue(gun??'gunshot')
    for(const w of g.crowd.people){
      if(distSq(w,from)>13**2&&distSq(w,hit.point)>8**2)continue
      w.idle=0
      w.panic=max(w.panic,3.6)
    }
  }
  private reportShot(g:Game,kind:Surface){
    const law=g.law
    const severity=kind==='officer'||kind==='pedestrian'?3:2
    if(!g.heat||this.report<=0||g.heat<severity){
      law.cooldown=0
      law.report(g,severity)
      this.report=3.6
    }
  }
  private fire(g:Game,hit:Contact){
    const from=pulseStart(g.hero)
    const item=this.kit.item.id
    this.kick=1
    if(item==='rpg'||item==='molotov'){
      if(item==='molotov')this.toss=.56
      g.cue(item)
      this.reportShot(g,hit.kind)
      g.effects.launch(g,item,from,hit)
      return
    }
    const gun=item
    this.emit(g,from,hit,gun)
    this.contact(g,hit,gun,false,from)
    let severity=hit.kind
    if(gun==='shotgun'){
      const dx=hit.point.x-from.x,dy=hit.point.y-from.y,dz=hit.point.z-from.z
      const d=max(.001,hypot(dx,dy,dz))
      const impacted=new Set([hit.actor])
      if(d>.6)for(let k=0;k<6;k++){
        const a=k*Math.PI/3+.32,x=cos(a)*.084
        const edge=trace(g,from,{x:from.x+36*(dx/d+x*cos(g.hero.h)),y:from.y+36*(dy/d+.07*sin(a)),
          z:from.z+36*(dz/d+x*sin(g.hero.h))},g.hero)
        this.emit(g,from,edge,gun,true)
        if(edge.actor){
          if(impacted.has(edge.actor))continue
          impacted.add(edge.actor)
          severity=edge.kind
        }
        this.contact(g,edge,gun,true,from)
      }
    }
    this.reportShot(g,severity)
  }
  private contact(g:Game,hit:Contact,gun:Gun,scatter=false,from?:Pos){
    const actor=hit.actor
    if((hit.kind==='officer'||hit.kind==='pedestrian')&&actor)this.injure(g,actor,gun==='shotgun'?5.8:4.1,hit.kind)
    else if(hit.kind==='glass'&&hit.car&&hit.pane)this.glass(g,hit,gun,from??hit.point,scatter)
    else if(hit.car){
      const c=hit.car,p=hit.point
      g.effects.damage(g,c,gun==='shotgun'?(scatter?8:26):gun==='revolver'?34:14,p)
      this.hit=.15
      const u=g.law.units.find(unit=>unit.car===c)
      if(u&&!u.officer)u.disabled=max(u.disabled,.62)
    }
  }
  private injure(g:Game,actor:Actor,power:number,kind:Surface){
    g.falls.kill(g,actor,bearing(g.hero,actor),power)
    this.hit=kind==='officer'?.21:.19
  }
  /**
   * A round that met a window instead of the bodywork behind it.
   *
   * Glass is not armour and it is not nothing. Laminated windscreen takes a plug out
   * of itself and keeps the rest hanging in the vinyl, so a rifle comes through nearly
   * spent and a pistol barely gets through at all; tempered side glass dices on the
   * first hit and the second one empties the frame, which is why it stops a handgun
   * far worse than it stops a rifle. Whatever is left of the round carries on through
   * the gap it made, and that is the whole point: the driver of a cruiser is shootable
   * from the street, and so are you.
   */
  private glass(g:Game,hit:Contact,gun:Gun,from:Pos,scatter=false){
    const c=hit.car!,pane=hit.pane!
    const power=gun==='rifle'?1:gun==='revolver'?.86:gun==='shotgun'?.74:.4
    const shot=shootPane(c,pane,hit.u??0,hit.v??0,power)
    if(!shot)return
    this.hit=.12
    if(!scatter)this.choke(g,c,shot.shattered)
    let dx=hit.point.x-from.x,dy=hit.point.y-from.y,dz=hit.point.z-from.z
    const dl=max(.001,hypot(dx,dy,dz))
    dx/=dl;dy/=dl;dz/=dl
    // Crushed glass sprays with the round: a fog of little cubes for a wound that
    // held, a full sheet of tumbling glints for one that let go.
    this.shards(g,c,hit.point,dx,dz,shot.shattered?1:pane.tempered?.55:.24)
    // Only a sheet that has actually let go passes a round cleanly. A windscreen with
    // its plug still in the opening takes most of what is left of a round through the
    // interlayer and throws the rest as fragments inside the cabin.
    const left=pierce(gun,pane,power)
    if(left<.2)return
    const start={x:hit.point.x+dx*.03,y:hit.point.y+dy*.03,z:hit.point.z+dz*.03}
    const far={x:start.x+dx*1.15,y:start.y+dy*1.15,z:start.z+dz*1.15}
    const on=trace(g,start,far,g.hero)
    if(on.actor){
      if(on.actor===g.hero)this.injury(g,hit.point,gun==='rifle'?17:gun==='revolver'?13:7,false)
      else this.injure(g,on.actor,(gun==='shotgun'?5.8:4.1)*left,on.kind)
      return
    }
    if(on.car&&on.car!==c)g.effects.damage(g,on.car,Math.round(9*left),on.point)
  }
  /** Throw a shower of glass fragments off a struck sheet. */
  private shards(g:Game,c:Vehicle,p:Pos,dx:number,dz:number,strength:number){
    const events=g.impacts.events
    events.push({x:p.x,y:p.y,z:p.z,ground:c.y,
      vx:dx*2.4+c.vx*.25,vz:dz*2.4+c.vz*.25,
      at:g.time,strength,color:0x9fc0d0,side:0,front:0,carId:c.id,glass:true})
    while(events.length>16)events.shift()
  }
  /** The sound of a sheet going, within hearing distance only. */
  private choke(g:Game,c:{x:number;y:number;z:number},loud:boolean){
    if(hypot(c.x-g.p.x,c.z-g.p.z)>62)return
    g.cue(loud?'smash':'rattle')
  }
  update(g:Game,i:Input,dt:number){
    while(this.pulses.length&&g.time-this.pulses[0].time>.34)this.pulses.shift()
    this.hit=max(0,this.hit-dt)
    this.hurt=max(0,this.hurt-dt)
    this.kick=max(0,this.kick-dt*6.6)
    this.toss=max(0,this.toss-dt)
    this.report=max(0,this.report-dt)
    this.stagger=max(0,this.stagger-dt)
    const ready=!this.defeated&&!g.gallery.active&&!g.hotel.upstairs(g)&&onFoot(g)
    if(this.kit.update(dt,ready||g.driving&&!g.jobs.locked?i:undefined))g.cue('equip')
    if(this.defeated>0){
      this.defeated=max(0,this.defeated-dt)
      if(!this.defeated)g.rescue()
      return
    }
    // A drive-by lives on the other side of the on-foot gate: the gun goes out
    // the window, not the holster. The lean is a held key, the burst inherits
    // the car's momentum, and the platform never stops moving underneath it.
    this.lean=damp(this.lean,g.driving&&!g.jobs.locked?(i.lean??0):0,10,dt)
    if(g.driving){
      this.focus=damp(this.focus,this.leaning?1:0,15,dt)
      this.aim=null
      if(i.fire&&this.leaning)this.driveBy(g,i,1)
      else if(i.snap)this.driveBy(g,i,3.4)
      return
    }
    const aiming=i.aim&&ready
    this.focus=damp(this.focus,aiming?1:0,aiming?17:14,dt)
    if(!aiming){
      this.aim=null
      if(this.focus<.001||g.driving||g.access||g.hero.swimming||g.traversal.active||g.falls.has(g.hero))this.focus=0
      return
    }
    g.hero.h=i.camera
    this.aim=playerTrace(g,i.camera,i.sight)
    if(i.fire&&this.kit.spend())this.fire(g,this.aim)
  }
  private cancelWarning(){
    this.warning=null
    this.reply=.42
  }
  standDown(a:Officer){
    if(this.warning?.officer===a)this.cancelWarning()
    if(this.previous===a)this.previous=undefined
  }
  /** A round put over a suspect's head or into the ground beside him, plus the
   * crack and the scatter it buys. Aimed at nobody — the noise is the message.
   * Also stands in for the Taser's arc: same flash, same flinch. */
  crack(g:Game,a:Officer){
    const from=pulseStart(a)
    const hit=trace(g,from,{x:g.hero.x,y:g.hero.y+2.7,z:g.hero.z},a)
    this.emit(g,from,hit)
  }
  /** Rounds through the window. Where the camera looks is roughly where they
   * go, but a moving platform throws the group wide and nothing is braced.
   * `mess` is the honesty multiplier: aimed leans throw wide, blind snaps
   * thrown from the hip at speed are mostly for noise and panic. */
  private driveBy(g:Game,i:Input,mess:number){
    const c=g.ride
    const id=this.kit.item.id
    if(!c||id==='rpg'||id==='molotov'||!this.kit.spend())return
    const side=this.lean>0?1:this.lean<0?-1:c.id%2?1:-1
    const at=translate(c,c.h,.5,side*1.08)
    const from={x:at.x,y:c.y+1.08,z:at.z}
    const yaw=i.camera+(g.time*97.31%1-.5)*abs(c.speed)*.022*mess
    const to={x:from.x+sin(yaw)*44,y:from.y-.5+(g.time*131.7%1-.5)*.9*mess,z:from.z-cos(yaw)*44}
    const hit=trace(g,from,to,g.hero)
    const gun=id as Gun
    this.kick=1
    this.emit(g,from,hit,gun)
    this.contact(g,hit,gun,false,from)
    this.reportShot(g,hit.kind)
  }
  private eligible(g:Game,u:Unit){
    const a=u.officer
    if(!a||!u.seen||u.disabled>0||g.falls.has(a))return false
    const d=dist(a,g.hero)
    if(d>(g.heat===1?1.34:24+g.heat*2)||abs(angle(bearing(a,g.hero)-a.h))>.7)return false
    return openView(g,a)
  }
  private centre(g:Game):Pos{
    return {x:g.hero.x,y:g.hero.y+1.18,z:g.hero.z}
  }
  respond(g:Game,dt:number){
    this.reply=max(0,this.reply-dt)
    const incoming=g.law.tanks.warning||g.effects.flights.some(f=>f.type==='tank')
    // A suspect behind a wheel is not going to hear a warning shouted at a car window,
    // so at a high enough state of alert the line is simply crossed: officers fire at
    // the cabin. They are aiming at the driver, which means their own round has to get
    // through the windscreen or a door glass on the way in.
    if(g.driving&&!g.jobs.locked){
      if(this.warning)this.cancelWarning()
      this.vent(g)
      return
    }
    if(this.defeated||!g.heat||g.law.searching||incoming||!onFoot(g)){
      if(this.warning)this.cancelWarning()
      return
    }
    const attack=g.heat===1?'baton':'gunfire'
    if(this.warning){
      const w=this.warning
      if(w.attack!==attack||!g.law.units.includes(w.unit)||w.unit.officer!==w.officer||!this.eligible(g,w.unit)){
        this.cancelWarning()
        return
      }
      w.elapsed+=dt
      if(w.elapsed<w.duration)return
      this.warning=null
      this.previous=w.officer
      w.officer.attackEnd=g.time
      if(attack==='baton'){
        this.reply=1.04
        if(dist(w.point,g.hero)<.59)this.damage(g,w.officer,true)
        return
      }
      // Commit to the previewed point. A sidestep during the warning works.
      const from=pulseStart(w.officer)
      const hit=trace(g,from,lerpPoint(from,w.point,1.4),w.officer)
      this.reply=1.51-.135*g.heat
      if(hit.kind==='pedestrian'||hit.kind==='officer')return
      this.emit(g,from,hit)
      if(hit.actor===g.hero)this.damage(g,w.officer)
      return
    }
    if(this.reply>0||g.law.triggerGrace>.7)return
    let best:Unit|undefined,score=Infinity
    for(const u of g.law.units){
      if(!this.eligible(g,u))continue
      const value=dist(u.officer!,g.hero)+(this.previous===u.officer?11:0)
      if(value<score){score=value;best=u}
    }
    if(!best)return
    this.warning={attack,unit:best,officer:best.officer!,point:this.centre(g),elapsed:0,
      duration:attack==='baton'?.53:1.03-g.heat*.058}
    g.cue('warning')
  }
  /**
   * Fire at a fleeing car.
   *
   * Deliberately messy. Officers shooting at a moving vehicle from the street do not
   * thread a driver through an open window every volley; what they do reliably is take
   * the glass out. Aim is at the seat, the spread is the speed of both parties, and the
   * cadence is the same one the on-foot engagement already keeps, so a pursuit that
   * turns into a shootout sounds and looks like one rather than a firing range.
   */
  private vent(g:Game){
    const c=g.ride
    if(!c||this.defeated||g.heat<2||g.law.searching||this.reply>0||g.law.triggerGrace>.7)return
    const l=accessLayout(c.kind)
    const seat=translate(c,c.h,l.seatZ,l.seatX)
    const to={x:seat.x,y:c.y+l.seatY+.66,z:seat.z}
    let best:Officer|undefined,bestD=Infinity
    for(const u of g.law.units){
      const a=u.officer
      if(!a||u.disabled>0)continue
      const d=dist(a,c)
      if(d>24||d<2.2)continue
      if(d<bestD){bestD=d;best=a}
    }
    if(!best)return
    const from=pulseStart(best)
    const wob=(g.time*7.13%1-.5)+(g.time*3.71%1-.5)
    const miss=min(2.4,.42+bestD*.055+abs(c.speed)*.075)
    const aim={x:to.x+wob*miss,y:to.y+min(1.1,(g.time*11.7%1-.5)*miss),z:to.z-(g.time*5.9%1-.5)*miss}
    const hit=trace(g,from,aim,best)
    best.attackEnd=g.time
    this.reply=1.42-.11*g.heat
    this.emit(g,from,hit,'revolver')
    if(hit.kind!=='glass'||hit.car!==c)return
    // Officers only crack the car they are shooting at, and their rounds are no
    // kinder to a windscreen than yours are: the plug holds, the pane fogs, and the
    // second one through the same gap is what reaches the driver.
    const shot=shootPane(c,hit.pane!,hit.u??0,hit.v??0,.46)
    if(!shot)return
    this.choke(g,c,shot.shattered)
    if(shot.shattered&&hypot(hit.point.x-g.p.x,hit.point.z-g.p.z)<40)g.say('Window gone','Glass is on the seat',1.9)
    let dx=aim.x-from.x,dy=aim.y-from.y,dz=aim.z-from.z
    const dl=max(.001,hypot(dx,dy,dz))
    dx/=dl;dy/=dl;dz/=dl
    this.shards(g,c,hit.point,dx,dz,shot.shattered?1:hit.pane!.tempered?.55:.24)
    const left=pierce('revolver',hit.pane!,.46)
    if(left<.2)return
    const on=trace(g,{x:hit.point.x+dx*.04,y:hit.point.y+dy*.04,z:hit.point.z+dz*.04},
      {x:hit.point.x+dx*.9,y:hit.point.y+dy*.9,z:hit.point.z+dz*.9},best)
    if(on.actor===g.hero||on.kind==='player')this.injury(g,hit.point,Math.round(11*left),false)
  }
  injury(g:Game,p:Pos,amount:number,fall:boolean){
    if(this.defeated||!amount)return
    this.hurt=.49
    this.hurtFrom=bearing(g.p,p)
    g.hero.health=max(0,g.hero.health-amount)
    g.cue('hit')
    if(!g.hero.health||fall){
      this.aim=null
      this.focus=0
      this.warning=null
      g.falls.knock(g,g.hero,bearing(p,g.hero),5.85,1.15)
    }
    if(!g.hero.health)this.defeated=1.32
  }
  private damage(g:Game,a:Officer,baton=false){
    const h=g.hero
    this.hurt=.49
    this.hurtFrom=bearing(h,a)
    h.health=clamp(h.health-(baton?9:12+2*g.heat),0,100)
    g.shake=max(g.shake,baton?.32:.48)
    g.cue(baton?'baton':'hit')
    if(baton&&h.health>0)return
    if(h.health>0&&!this.stagger){
      this.stagger=3.6
      return
    }
    this.stagger=0
    this.aim=null
    this.focus=0
    g.falls.knock(g,h,bearing(a,h),4.85,.86)
    if(!h.health)this.defeated=1.06
  }
}
