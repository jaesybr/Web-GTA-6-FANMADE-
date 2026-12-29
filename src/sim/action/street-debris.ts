import {abs,angle,bearing,clamp,cos,distSq,hypot,max,min,PI,sin,smooth,sq,translate} from '../../core/math'
import type {Pose} from '../../core/math'
import type {Fixture,LightPost,StreetLamp} from '../../world/street'
import type {Game} from '../game'
import type {Solid} from '../../world/spatial'
import {carHit} from '../vehicle'
import type {Burst} from './street-effects'
import {beachPartPivot,onSand,parasol,picnics} from '../../world/leisure'
import type {BeachPart} from '../../world/leisure'

type ObjectOnStreet=StreetLamp|LightPost|Fixture
export interface Fallen extends Pose {
  y:number
  lean:number
  direction:number
  at:number
  height:number
  radius:number
  spin:number
  travel:number
  span:number
  landed:boolean
  settled:boolean
}
/** A beach-gear part torn off its picnic: same tumble as a fallen fixture,
 * anchored at the part's own pivot on the sand. */
export interface BeachDown extends Fallen {
  picnic:number
  part:BeachPart
  ox:number
  oz:number
  solids:Solid[]
}
/** Accumulated non-fatal damage: how bent/dented the prop stands after the
 * hits it has taken, and which way the last one shoved it. Renderers lean
 * the mesh by `amount` before it ever comes detached. */
export interface Damage {
  amount:number
  dir:number
  at:number
  hitAt:number
}
/** A splinter, panel shard or hub-cap chunk flying off a breaking prop. */
export interface Chunk {
  x:number;y:number;z:number
  vx:number;vy:number;vz:number
  h:number;spin:number
  at:number
  size:[number,number,number]
  color:number
  rest:boolean
}

interface PropSpec {
  /** Closing speed (m/s) that would tear it off in one hit. Lesser hits
   * dent it by closing/breakSpeed and the damage stays. */
  breakSpeed:number
  /** Light props give way under a pushing car and are ploughed through;
   * heavy ones stop the car until the accumulated damage tears them off. */
  light:boolean
  lean:number
  cue:'clank'|'rattle'|'snap'
  chunkColors:number[]
}
const SPECS:Record<string,PropSpec>={
  lamp:{breakSpeed:15,light:false,lean:.16,cue:'clank',chunkColors:[0x415353,0x8d969b,0xc4c8c2]},
  signal:{breakSpeed:15,light:false,lean:.13,cue:'clank',chunkColors:[0xd29029,0x495659,0x262b2c]},
  bench:{breakSpeed:17,light:false,lean:.12,cue:'snap',chunkColors:[0x9a6a44,0x7a5233,0x344548]},
  bin:{breakSpeed:11,light:true,lean:.3,cue:'rattle',chunkColors:[0x22605b,0xb9945b,0x4a7668]},
  box:{breakSpeed:13,light:false,lean:.22,cue:'clank',chunkColors:[0x225678,0x3e6d88,0xa5afa9]},
  hydrant:{breakSpeed:16,light:false,lean:.17,cue:'clank',chunkColors:[0xd33c21,0x8b2015,0xb9945b]},
  planter:{breakSpeed:13,light:false,lean:.24,cue:'rattle',chunkColors:[0xbc7854,0x453220,0x5e8a4a]},
  meter:{breakSpeed:9,light:true,lean:.35,cue:'clank',chunkColors:[0x697776,0xa5afa9,0x344548]},
  board:{breakSpeed:8,light:true,lean:.42,cue:'snap',chunkColors:[0xb0794d,0x7a5a34,0x2b3440]},
  umbrella:{breakSpeed:9,light:true,lean:.3,cue:'snap',chunkColors:[0xd19c61,0xbfc7c5]},
  chair:{breakSpeed:7.5,light:true,lean:.5,cue:'snap',chunkColors:[0xe8e2d2,0xbfc7c5,0xd19c61]},
  parasol:{breakSpeed:9,light:true,lean:.32,cue:'snap',chunkColors:[0xd19c61,0xbfc7c5]},
  cooler:{breakSpeed:6,light:true,lean:.45,cue:'rattle',chunkColors:[0xf2f0e8,0x252c36]},
}
/** Resting radius and how far a torn-off prop travels, per fixture kind. */
const FALL:Record<Fixture['kind'],[number,number,number]>={
  bench:[.98,.45,.6],bin:[1.2,.35,3.6],box:[1.24,.35,1.96],hydrant:[.75,.24,.8],
  planter:[.64,.43,2.25],meter:[1.6,.16,1.18],board:[1.16,.32,4.13],umbrella:[2.4,.2,1.5],
}
const BEACH_FALL:Record<BeachPart,[number,number,number]>={
  parasol:[parasol.top,.12,1.4],chair0:[.97,.45,1.8],chair1:[.97,.45,1.8],cooler:[.51,.3,1.4],
}

export function facing(p:ObjectOnStreet){
  return 'kind' in p&&p.kind==='board'?p.h-PI*.5+.24:p.h
}
const isPost=(p:ObjectOnStreet):p is StreetLamp|LightPost=>'bulb' in p||'junction' in p

function pivot(g:Game,p:StreetLamp|LightPost,away:number,height:number){
  // Choose a clear landing along the pavement if the impulse would drive
  // a lamp through a shop wall. Lay the cross arm flat as the pole tips.
  const signal='junction' in p
  const heading=signal?p.h:away
  let dir=away,spin=0,best=-Infinity
  for(const delta of [0,.63,-.63,PI*.5,-PI*.5,PI]){
    const d=heading+delta,tip=translate(p,d,height)
    const room=g.city.trace(p,tip,.65,.24,true)
    const alignment=cos(away-d)
    for(const side of [-1,1]){
      const cross=translate(tip,d+side*PI*.5,signal?7.95:p.arm+.44)
      const gap=g.city.trace(tip,cross,.65,.24,true)
      const h=angle(d+side*PI*.5+(signal?PI*.5:0)-p.h)
      const score=min(room,gap)*5+alignment-.19*abs(h)
      if(score>best){best=score;dir=d;spin=h}
    }
  }
  return {dir,spin}
}

export class StreetDebris {
  readonly fallen=new Map<ObjectOnStreet,Fallen>()
  readonly beachDown=new Map<string,BeachDown>()
  readonly chunks:Chunk[]=[]
  private damage=new Map<string,Damage>()
  private beachIndex?:Map<string,{picnic:number,part:BeachPart,solids:Solid[]}>

  /** Dent state for renderers: street objects by identity, beach parts by tag. */
  damageOf(p?:ObjectOnStreet,tag?:string):Damage|undefined{
    return this.damage.get(tag??p as unknown as string)
  }
  get hasDamage(){return this.damage.size>0}
  specOf(key:string):PropSpec|undefined{return SPECS[key]}

  private beachParts(g:Game){
    if(!this.beachIndex){
      this.beachIndex=new Map()
      for(const s of g.city.solids){
        if(!s.breakTag)continue
        const cut=s.breakTag.indexOf(':')
        const picnic=Number(s.breakTag.slice(0,cut)),part=s.breakTag.slice(cut+1) as BeachPart
        const entry=this.beachIndex.get(s.breakTag)??{picnic,part,solids:[]}
        entry.solids.push(s)
        this.beachIndex.set(s.breakTag,entry)
      }
    }
    return this.beachIndex
  }

  private dropPost(g:Game,p:StreetLamp|LightPost,heading:number,force:number,at:number){
    const height='height' in p?p.height:6.34
    const {dir,spin}=pivot(g,p,heading,height)
    g.city.removeSolid(p.solid)
    this.fallen.set(p,{x:p.x,z:p.z,y:g.city.ground(p),h:p.h,lean:0,direction:dir,spin,travel:0,
      at,height,radius:'junction' in p?.4:.224,span:1.126-.48*force,landed:false,settled:false})
  }

  private dropFixture(g:Game,p:Fixture,dir:number,force:number,at:number){
    const [height,radius,travelMax]=FALL[p.kind]
    if(p.solid)g.city.removeSolid(p.solid)
    const ground=g.city.ground(p)
    const path=height+.54+travelMax*force
    const clear=g.city.trace(p,translate(p,dir,path),ground+.54,radius,true)
    const travel=max(0,path*clear-height)
    const spin=sin(p.x*13+p.z*7)*(.62+force*3.41)
    this.fallen.set(p,{x:p.x,z:p.z,y:ground,h:facing(p),lean:0,direction:dir,spin,travel,
      at,height,radius,span:.64-.24*force,landed:false,settled:false})
  }

  private dropBeach(g:Game,key:string,entry:{picnic:number,part:BeachPart,solids:Solid[]},dir:number,force:number,at:number){
    const picnic=picnics[entry.picnic]
    const pivotLocal=beachPartPivot(entry.part)
    const base=onSand(picnic,pivotLocal.x,pivotLocal.z)
    const [height,radius,travelMax]=BEACH_FALL[entry.part]
    for(const s of entry.solids)g.city.removeSolid(s)
    const path=height+.54+travelMax*force
    const clear=g.city.trace(base,translate(base,dir,path),base.y+.54,radius,true)
    const travel=max(0,path*clear-height)
    const spin=sin(base.x*7+base.z*11)*(.5+force*2.4)
    this.beachDown.set(key,{x:base.x,z:base.z,y:base.y,h:picnic.angle,lean:0,direction:dir,spin,travel,
      at,height,radius,span:entry.part==='parasol'?1.0:.58-.14*force,landed:false,settled:false,
      picnic:entry.picnic,part:entry.part,ox:base.x,oz:base.z,solids:entry.solids})
  }

  private spawnChunks(g:Game,x:number,y:number,z:number,heading:number,speed:number,colors:number[],count:number){
    for(let i=0;i<count;i++){
      if(this.chunks.length>=160)this.chunks.shift()
      const a=heading+sin(x*12.9+z*7.7+i*2.39)*1.15
      const thrust=1.4+speed*.34*(0.4+((i*37)%10)/14)
      const chunk:Chunk={x:x+sin(a)*.2,y:y+.3+((i*29)%7)*.09,z:z-cos(a)*.2,
        vx:sin(a)*thrust,vy:1.6+((i*17)%10)*.38,vz:-cos(a)*thrust,
        h:a,spin:(sin(i*12.3)*2+.6)*(2+speed*.2),at:g.time,
        size:[.05+((i*13)%10)*.02,.03+((i*7)%10)*.015,.16+((i*11)%10)*.05],
        color:colors[i%colors.length],rest:false}
      this.chunks.push(chunk)
    }
  }

  /**
   * One vehicle/body strike on a breakable solid. Returns true when the
   * contact is consumed by the prop (it gave way: light props always,
   * heavy props once this hit tore them off) and the caller should let
   * the car plough on with a small speed loss. False means the prop is
   * still standing solid and the caller resolves it as a wall — but the
   * dent stays, so the next ram is closer to tearing it off.
   */
  strike(g:Game,solid:Solid,heading:number,speed:number){
    const {lights,signals,props}=g.city.furniture
    const post=lights.find(p=>p.solid===solid)??signals.find(p=>p.solid===solid)
    const fixture=post?undefined:props.find(p=>p.solid===solid)
    const tag=solid.breakTag
    const beach=tag&&!post&&!fixture?this.beachParts(g).get(tag):undefined
    if(!post&&!fixture&&!beach)return false
    const kind=post?('junction' in post?'signal':'lamp'):fixture?fixture.kind:(beach!.part==='chair0'||beach!.part==='chair1'?'chair':beach!.part)
    const spec=SPECS[kind]
    const key=tag&&beach?tag:(post??fixture) as unknown as string
    const at=g.time
    const prior=this.damage.get(key)
    // One strike per pass: the car's own sample discs and the frames it
    // spends inside the footprint must not grind the damage away.
    if(prior&&at-prior.hitAt<.4)return spec.light
    const amount=clamp((prior?.amount??0)+speed/spec.breakSpeed,0,1.4)
    this.damage.set(key,{amount,dir:heading,at:prior?.at??at,hitAt:at})
    const hitPos=post??fixture??beach!.solids[0]
    const near=distSq(g.p,hitPos)<sq(37)
    if(amount>=1){
      this.damage.delete(key)
      const force=clamp(speed/20,.25,1)
      if(post)this.dropPost(g,post,heading,force,at)
      else if(fixture)this.dropFixture(g,fixture,heading,force,at)
      else this.dropBeach(g,tag!,beach!,heading,force,at)
      const cy=g.city.ground(hitPos)
      this.spawnChunks(g,hitPos.x,cy,hitPos.z,heading,speed,spec.chunkColors,
        kind==='chair'||kind==='cooler'||kind==='board'||kind==='parasol'?6:kind==='bench'?5:4)
      if(near)g.cue(spec.cue)
      return true
    }
    if(near&&speed>2.2)g.cue(spec.cue)
    return spec.light
  }

  blast(g:Game,e:Burst){
    const {props,lights,signals}=g.city.furniture
    const affect=(p:ObjectOnStreet)=>{
      if(distSq(p,e)>sq(e.size+.86)||this.fallen.has(p))return
      const pole=isPost(p)
      const dimensions=pole?undefined:FALL[p.kind]
      const height=pole?('height' in p?p.height:6.34):dimensions?.[0]
      if(height===undefined)return
      // Anchored feet: a blast rocks a bench or hydrant but does not move it.
      if(!pole&&(p.kind==='bench'||p.kind==='hydrant'))return
      const ground=g.city.ground(p)
      const d=hypot(e.x-p.x,e.z-p.z,max(0,e.y-ground-height))
      const range='junction' in p?e.size*.81:pole?e.size+.45:e.size+.86
      if(d>=range||g.city.trace(e,p,ground+.82,0,true)<.999)return
      const force=1-smooth(.52,range,d)
      const dir=d<.001?p.h:bearing(e,p)
      if(pole)return this.dropPost(g,p,dir,force,e.at)
      this.dropFixture(g,p,dir,force,e.at)
    }
    for(const lamp of lights)affect(lamp)
    for(const signal of signals)affect(signal)
    for(const p of props)affect(p)
    // Beach gear near a burst is thrown the same way.
    for(const [key,entry] of this.beachParts(g)){
      if(this.beachDown.has(key))continue
      const base=entry.solids[0]
      if(distSq(base,e)>sq(e.size+.86))continue
      const d=hypot(e.x-base.x,e.z-base.z,max(0,e.y-g.city.ground(base)-1))
      if(d>=e.size+.5||g.city.trace(e,base,g.city.ground(base)+.82,0,true)<.999)continue
      this.dropBeach(g,key,entry,bearing(e,base),1-smooth(.52,e.size+.5,d),e.at)
      this.damage.delete(key)
    }
  }

  private stepTumble(g:Game,ox:number,oz:number,f:Fallen,pole:boolean){
    const age=g.time-f.at
    const t=clamp(age/f.span)
    const bounce=clamp((age-f.span)/.28)
    const u=pole?t*(.23+.77*t):1-(1-t)**2
    const travel=f.travel*(u*.87+.13*(1-(1-bounce)**2))
    f.x=ox+sin(f.direction)*travel
    f.z=oz-cos(f.direction)*travel
    f.lean=PI*.5*(pole?u:t)-sin(bounce*PI)*(pole?.089:.226)
    const lift=pole?0:4*t*(1-t)*(.31+.162*f.travel)+sin(bounce*PI)*.13
    const floor=g.city.ground(f)
    const tip=translate(f,f.direction,f.height)
    const slope=Math.atan2(floor-g.city.ground(tip),f.height)
    f.lean+=slope*smooth(.62,1,t)
    f.y=floor+f.radius*sin(f.lean)+lift+.016
    if(t===1&&!f.landed){
      f.landed=true
      if(distSq(g.p,f)<sq(37))g.cue(pole?'clank':'rattle')
    }
    f.settled=bounce===1
    return pole
  }

  update(g:Game,dt=1/60){
    for(const [p,f] of this.fallen){
      const age=g.time-f.at
      const pole=isPost(p)
      // Rebuild only far outside the active block and away from traffic.
      if(age>65&&distSq(g.p,p)>sq(245)&&!g.autos.some(c=>distSq(c,p)<sq(6)&&carHit(c,p,f.radius))){
        if(pole)g.city.solid(p.solid)
        else if(p.solid)g.city.solid(p.solid)
        this.fallen.delete(p)
        continue
      }
      if(f.settled)continue
      this.stepTumble(g,p.x,p.z,f,pole)
      // Fixtures yaw as they travel; posts keep their heading (cross arm).
      if(!pole)f.h=facing(p)+f.spin*smooth(0,1,clamp(age/f.span))
    }
    for(const [key,f] of this.beachDown){
      const age=g.time-f.at
      if(age>65&&distSq(g.p,f)>sq(245)){
        for(const s of f.solids)g.city.solid(s)
        this.beachDown.delete(key)
        continue
      }
      if(f.settled)continue
      this.stepTumble(g,f.ox,f.oz,f,false)
      f.h=picnics[f.picnic].angle+f.spin*smooth(0,1,clamp(age/f.span))
    }
    // Untouched-for-a-while dents heal when the street empties out, the
    // same slow reset that stands fallen props back up.
    for(const [key,d] of this.damage){
      if(g.time-d.at<=55)continue
      const at=typeof key==='string'?picnics[Number(key.slice(0,key.indexOf(':')))]??g.p:key as unknown as ObjectOnStreet
      if(distSq(g.p,at)>sq(245))this.damage.delete(key)
    }
    // Chunk ballistics.
    for(let i=this.chunks.length-1;i>=0;i--){
      const c=this.chunks[i]
      if(g.time-c.at>45&&(distSq(g.p,c)>sq(120)||g.time-c.at>90)){this.chunks.splice(i,1);continue}
      if(c.rest)continue
      c.vy-=9.81*dt
      c.x+=c.vx*dt;c.y+=c.vy*dt;c.z+=c.vz*dt
      c.h+=c.spin*dt
      const floor=g.city.ground(c)+c.size[1]*.5
      if(c.y<=floor){
        c.y=floor
        if(abs(c.vy)>1.1){c.vy*=-.35;c.vx*=.6;c.vz*=.6;c.spin*=.5}
        else{c.rest=true;c.vy=0}
      }
    }
  }
}
