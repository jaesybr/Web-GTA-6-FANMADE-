import {inDriveway} from './marlin'
import { abs, along, cos, distSq, max, mix, PI, project, Random, round, sin, translate } from '../core/math'
import type { Point, Pose } from '../core/math'
import { HALF, STS, LANE, lanePose, CHANNEL_W } from './roads'
import type { Road, Junction } from './roads'
import type { City } from './city'
import type {Solid} from './spatial'

export interface StreetLamp extends Pose {
  solid:Solid
  id:number
  height:number
  arm:number
  bulb:Point
  style:'park'|'street'|'bridge'
}
export interface LightPost extends Pose {
  solid:Solid
  id:number
  junction:Junction
  vertical:boolean
  lens:Point
}
export interface Fixture extends Pose {
  kind:'bench'|'bin'|'box'|'hydrant'|'planter'|'meter'|'umbrella'|'board'
  variant:number
  /** Vehicle/pedestrian body. Round kinds are cylinders; the rest are the
   * axis-aligned box of the rotated footprint. Removed while fallen. */
  solid?:Solid
}
/** Local half-extents [x, z], top height, round? — measured off the render
 * models in render/civic*.ts so the body a car meets matches the mesh. */
export const FIXTURE_BODY:Record<Fixture['kind'],[number,number,number,boolean]>={
  bench:[.78,.3,.98,false],bin:[.36,.36,1.2,true],box:[.35,.26,1.24,false],
  hydrant:[.24,.24,.75,true],planter:[.46,.46,.64,true],meter:[.22,.22,1.6,true],
  umbrella:[.3,.3,2.4,true],board:[.37,.33,1.16,false],
}
export interface UtilityPole extends Pose {
  solid:Solid
  id:number
}
/** Physical half-footprint. This is what may not reach over the kerb line;
 * the separate spacing radius only keeps items apart from each other. */
const FOOT:Record<Fixture['kind'],number>={
  bench:1.02,bin:.36,box:.62,hydrant:.24,planter:.46,meter:.22,umbrella:.3,board:.72,
}
/** Distance from the road centre line. Kerb edge sits at HALF, so the furniture
 * band belongs behind the tree line rather than on the shoulder, where a low
 * car camera reads every bin and cabinet as an obstacle in the carriageway. */
const LAMP_LINE = HALF + .95
const PROP_LINE = HALF + 2.68

/** Nothing may lean into a carriageway, a junction mouth or a crossing. The
 * graph boxes already cover the intersection squares, so testing each road
 * footprint against the item's own radius clears the whole map at once instead
 * of trusting one lateral offset per placement rule. */
function offRoad(city:City, p:Point, reach:number) {
  const clear=HALF+reach
  for(const r of city.roads.grid.query(p.x, p.z, reach*2+2, reach*2+2)) {
    if(abs(r.a.x-p.x)<=clear&&abs(r.a.z-p.z)<=clear)return false
    if(abs(r.b.x-p.x)<=clear&&abs(r.b.z-p.z)<=clear)return false
    if(distSq(p,along(r.a,r.b,project(r.a,r.b,p)))<=clear*clear)return false
  }
  return true
}

export class StreetFurniture {
  lights:StreetLamp[]=[]
  signals:LightPost[]=[]
  props:Fixture[]=[]
  poles:UtilityPole[]=[]
  constructor(readonly city:City) {
    const rng=new Random(321354)
    const clear=(p:Point,gap:number,foot:number)=>city.isFree(p,gap)&&offRoad(city,p,foot)
    for(const j of city.roads.nodes)if(j.signal) for(const r of j.roads) {
      const other=r.a===j?r.b:r.a
      const direction=Math.atan2(j.x-other.x,other.z-j.z)
      const pole=translate(j,direction,HALF+.78,HALF+.77)
      const lens=translate(j,direction,HALF+.78,LANE)
      const solid:Solid={...pole,w:.25,d:.25,round:true,type:'bollard',top:city.ground(pole)+6.1}
      const post:LightPost={...pole,h:direction,id:this.signals.length,junction:j,vertical:r.vertical,lens,solid}
      if(!clear(post,.27,.16))continue
      this.signals.push(post)
      city.solid(solid)
    }
    const candidates=(r:Road,reverse:boolean,s:number,gap:number,foot:number,line:number) => {
      for(const offset of [0,1.5,-1.5,3,-3]){
        const p=lanePose(r,reverse,s+offset,line)
        if(inDriveway(p))continue
        if(clear(p,gap,foot))return p
      }
    }
    for(const r of city.roads.roads) {
      const beach=r.a.i===0 && r.vertical
      // Canyon District streets carry lamps on both sides at tighter spacing.
      const downtown=r.x>CHANNEL_W&&r.x<896&&r.z>-340&&r.z<390
      const count=max(2,round((r.len-20)/(downtown?26:beach?30:36)))
      for(let k=0;k<count;k++){
        const sides=downtown?[false,true]:[(k+r.a.i+r.a.j)%2===0]
        for(const reverse of sides){
          const s=mix(13,r.len-13,(k+.5)/count)
          const p=candidates(r,reverse,reverse?r.len-s:s,1.56,.24,LAMP_LINE)
          if(!p)continue
          this.lamp(p,p.h-PI*.5,r.bridge?'bridge':'street')
        }
      }
      if(r.bridge)continue
      for(const reverse of [false,true]){
        const n=max(2,round((r.len-30)/16))
        for(let k=0;k<n;k++){
          if(!beach&&rng.chance(.42))continue
          const x=mix(14,r.len-14,(k+rng.range(.17,.89))/n)
          let kind:Fixture['kind']=k%4===0?'hydrant':k===n-1?'bin':rng.pick(['box','bench','meter','bin','planter'])
          if(beach&&reverse&&k===2)kind='board'
          const p=candidates(r,reverse,x,1.31,FOOT[kind],PROP_LINE+rng.range(-.3,.42))
          if(!p)continue
          const fixture:Fixture={...p,h:p.h-PI*.5,kind,variant:rng.int(0,15)}
          fixture.solid=this.fixtureSolid(fixture)
          this.props.push(fixture)
          city.solid(fixture.solid)
        }
      }
    }
    // Timber power poles line the steep Heights streets (Ironworks Road west
    // pavement, Heights Parkway east pavement) with sagging spans between.
    const poleRun=(x:number,zFrom:number,zTo:number,step:number)=>{
      for(let z=zFrom;z<=zTo;z+=step){
        const p={x,z}
        // Kerb strip, clear of the tree line just inside it.
        if(!clear(p,.55,.3))continue
        const solid:Solid={x,z,w:.34,d:.34,round:true,type:'bollard',top:city.ground(p)+9.2}
        this.poles.push({x,z,h:0,id:this.poles.length,solid})
        city.solid(solid)
      }
    }
    poleRun(887.4,STS[0]+16,-222,27)
    poleRun(1036.6,STS[0]+29,-222,27)
    for(let z=STS[0]+10;z<STS.at(-1)!;z+=23){
      const lamp={x:-25.1,z:abs(z+180)<6?-186.18:z}
      if(clear(lamp,1.56,.24))this.lamp(lamp,-PI*.5,'park')
      const bench={x:-29.38,z:z+4}
      if(clear(bench,1.31,FOOT.bench)){
        const fixture:Fixture={...bench,h:-PI*.5,kind:'bench',variant:2}
        fixture.solid=this.fixtureSolid(fixture)
        this.props.push(fixture)
        city.solid(fixture.solid)
      }
    }
  }
  private fixtureSolid(f:Fixture):Solid {
    const [lx,lz,top,roundBody]=FIXTURE_BODY[f.kind]
    const base=this.city.ground(f)
    if(roundBody)return {x:f.x,z:f.z,w:lx*2,d:lx*2,top:base+top,round:true,type:'prop'}
    // The render yaw is -h about Y, so local X runs along (cos h, sin h).
    const ch=abs(cos(f.h)),sh=abs(sin(f.h))
    return {x:f.x,z:f.z,w:(lx*ch+lz*sh)*2,d:(lx*sh+lz*ch)*2,top:base+top,type:'prop'}
  }
  private lamp(p:Point,h:number,style:StreetLamp['style']) {
    const height=style==='park'?3.8:style==='bridge'?8.71:7.12
    const arm=style==='park'?.02:2.43
    const bulb=translate(p,h,arm)
    const solid:Solid={x:p.x,z:p.z,w:.205,d:.205,round:true,type:'bollard',top:this.city.ground(p)+height}
    this.lights.push({x:p.x,z:p.z,h,height,arm,bulb,style,id:this.lights.length,solid})
    this.city.solid(solid)
  }
}
