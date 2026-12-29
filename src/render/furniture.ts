import * as T from 'three'
import { cos, distSq, floor, Random, sin, sq } from '../core/math'
import type { Point } from '../core/math'
import { pedSignal, signal } from '../world/roads'
import type { Game } from '../sim/game'
import type { Fixture, LightPost, StreetLamp, UtilityPole } from '../world/street'
import type { QualityControl } from './quality'
import type { Materials } from './materials'
import { Batch, canvasTexture, shade } from './mesh'
import {civicMaterial} from './civic-art'
import {civicProp} from './civic'
import type { Contacts } from './cars'
import { chalkboard, chalkMaterial } from './chalkboard'
import { rosette } from './planters'
import { SunlineSigns } from './sunline'
import {facing} from '../sim/action/street-debris'
import type {Fallen} from '../sim/action/street-debris'
import {StreetLabels,supportOffset,tipped} from './action/street-debris'

const bronze=0x887756,cream=0xe8e7db,dark=0x11181e
const post=0x495659
const ledWalk=shade(0x36ff86,1.75),ledHand=shade(0xff6a1c,1.6),ledOff=new T.Color(0x151c1f)
function lamp(b:Batch,style:StreetLamp['style']){
  const park=style==='park'
  const h=park?3.8:style==='street'?7.12:8.71
  const c=park?0x234740:style==='bridge'?0x8d969b:0x415353
  b.tube([0,0,0],[0,.21,0],.232,c,9,.205)
  b.tube([0,.21,0],[0,.98,0],.157,c,8,.118)
  b.tube([0,.97,0],[0,h-.46,0],.096,c,7,.064,false)
  b.tube([0,.99,0],[0,1.077,0],.133,park?bronze:post,8,.124)
  if(park){
    b.tube([0,h-.57,0],[0,h-.22,0],.076,c,7,.11)
    b.tube([0,h-.28,0],[0,h-.225,0],.162,bronze,9)
    b.tube([0,h+.216,0],[0,h+.308,0],.246,c,10,.071)
    b.tube([0,h+.3,0],[0,h+.39,0],.042,c,6)
    for (const s of [-1,1]) b.tube([s*.126,h-.24,0],[s*.211,h+.225,0],.012,c,4)
  }else{
    b.tube([0,h-.46,0],[0,h+.04,-.32],.065,c,7,.054,false)
    b.tube([0,h+.04,-.32],[0,h+.126,-2.38],.056,c,7,.046,false)
    b.tube([0,h-.57,0],[0,h+.089,-1.23],.029,c,5)
    b.box(0,h+.074,-2.388,.38,.197,.96,post)
    b.box(0,h-.012,-2.421,.325,.076,.873,0xc4c8c2)
    b.box(0,h+.18,-2.21,.295,.053,.63,0x687370)
    b.box(0,1.592,-.101,.161,.328,.067,0x606464)
  }
}
/** Lens heights on the pedestrian head. The LED symbols are separate instanced
 * meshes so they can light independently of the housing they sit behind. */
export const PED_HAND = 2.62, PED_WALK = 2.09
function makeSignal(b:Batch) {
  b.tube([0,0,0],[0,.42,0],.237,0x3b4544,8,.205)
  b.tube([0,.35,0],[0,6.31,0],.144,post,8,.082)
  b.tube([-.05,5.87,0],[-7.92,5.87,0],.087,post,8,.066)
  b.tube([-.02,5.13,0],[-1.41,5.9,0],.048,post,5)
  // The name blade rides on its own brackets above the arm. Anything drawn
  // across the plate, the arm included, makes it unreadable from the road.
  for(const dx of [-4.34,-2.22])b.tube([dx,5.91,.012],[dx,6.36,.012],.036,post,5)
  b.box(-3.28,6.68,0,2.66,.66,.082,0x116449)
  b.box(-3.28,7.025,.037,2.67,.03,.052,cream)
  b.box(-3.28,6.335,.037,2.67,.03,.052,cream)
  for(const dx of [-6.34,-1.09]){
    b.box(dx,5.735,0,.5,1.46,.313,0xd29029)
    b.box(dx,5.735,.161,.448,1.34,.052,0x262b2c)
    for(let k=0;k<3;k++){
      const y=6.161-k*.425
      b.tube([dx,y,.178],[dx,y,.203],.17,dark,9)
      b.box(dx,y+.17,.313,.353,.039,.28,0xdf9a33)
    }
  }
  // Pedestrian head: band clamp, backplate, two hoods over dark lens faces.
  b.tube([0,2.355,-.17],[0,2.355,.21],.05,post,6)
  b.box(0,2.355,.19,.5,1.03,.055,0x1f282a)
  for(const y of [PED_HAND,PED_WALK]){
    b.box(0,y,.33,.35,.44,.25,0x12191b)
    b.box(0,y+.23,.38,.37,.05,.21,0x12191b)
    b.box(0,y,.459,.29,.36,.016,0x090d0f)
  }
  b.box(0,2.355,.34,.37,.09,.24,0x2b3538)
  b.tube([0,1.62,-.1],[0,1.62,.2],.04,post,5)
  b.box(0,1.62,.22,.3,.23,.022,0xcfd64a)
}
function planter(b:Batch) {
  b.tube([0,0,0],[0,.626,0],.29,0xbc7854,12,.417)
  b.tube([0,.539,0],[0,.63,0],.443,0xd98b5f,12)
  b.tube([0,.606,0],[0,.638,0],.392,0x453220,11)
  rosette(b,new Random(7384),0,.632,0,.977,20,true)
}

const bendAxis=new T.Vector3(),bendYaw=new T.Matrix4(),bendScale=new T.Matrix4()
export interface Bend {dir:number,lean:number,squash:number}

class Instances {
  matrix=new T.Matrix4()
  mesh:T.InstancedMesh
  private support?:WeakMap<Fallen,number>
  constructor(root:T.Object3D,b:Batch,count:number,cast=true,loose=false) {
    if(loose)this.support=new WeakMap()
    const m=this.mesh=new T.InstancedMesh(b.geometry(),b.material!,count)
    m.instanceMatrix.setUsage(T.DynamicDrawUsage)
    m.frustumCulled=false
    m.castShadow=cast
    m.receiveShadow=cast
    m.count=0
    root.add(m)
  }
  add(p:Point,y:number,h:number,color?:T.Color,fall?:Fallen,bend?:Bend) {
    const i=this.mesh.count
    if(i>=this.mesh.instanceMatrix.count)return
    if(fall){
      tipped(this.matrix,fall)
      if(this.support){
        let dy=this.support.get(fall)
        if(dy===undefined){
          dy=supportOffset(fall,this.mesh.geometry)
          if(fall.settled)this.support.set(fall,dy)
        }
        this.matrix.elements[13]+=dy
      }
    }else if(bend){
      // Dented but still standing: lean away from the blow about the base
      // and squash a touch, so repeated rams visibly bend the prop before
      // it tears off.
      bendAxis.set(-cos(bend.dir),0,-sin(bend.dir))
      this.matrix.makeRotationAxis(bendAxis,bend.lean)
        .multiply(bendYaw.makeRotationY(-h))
        .multiply(bendScale.makeScale(1,1-bend.squash,1))
        .setPosition(p.x,y,p.z)
    }else this.matrix.makeRotationY(-h).setPosition(p.x,y,p.z)
    this.mesh.setMatrixAt(i,this.matrix)
    if(color)this.mesh.setColorAt(i,color)
    this.mesh.count++
  }
  sync(){
    this.mesh.instanceMatrix.needsUpdate=true
    if(this.mesh.instanceColor)this.mesh.instanceColor.needsUpdate=true
    this.mesh.visible=this.mesh.count>0
  }
}

export class Fixtures {
  root=new T.Group()
  lamps=new Map<StreetLamp['style'],Instances>()
  signs:Instances
  props=new Map<Fixture['kind'],Instances>()
  signals:Instances
  poles:Instances
  private peds:Instances
  private walks:Instances
  bulbs:Instances
  chunks:T.InstancedMesh
  streetLabels=new Batch()
  private labels=new StreetLabels()
  private sunline:SunlineSigns
  constructor(g:Game,m:Materials){
    this.sunline=new SunlineSigns(this.root,m,g.city)
    for(const style of ['park','street','bridge'] as const){
      const b=new Batch(m.detail);lamp(b,style)
      this.lamps.set(style,new Instances(this.root,b,240))
    }
    const signs=new Batch(m.solid)
    makeSignal(signs)
    this.signs=new Instances(this.root,signs,120)
    const civic=civicMaterial(m)
    for(const kind of ['bench','bin','hydrant','box','planter','board','meter'] as const) {
      const b=new Batch(kind==='board'?chalkMaterial():kind==='planter'?m.solid:civic)
      if(kind==='board')chalkboard(b)
      else if(kind==='planter')planter(b)
      else civicProp(b,kind)
      this.props.set(kind,new Instances(this.root,b,128,true,true))
    }
    // Heights power poles: tapered timber, two crossarms, can transformer.
    const poleBatch=new Batch(m.detail)
    poleBatch.tube([0,0,0],[0,9.2,0],.17,0x5a4a38,8,.12)
    poleBatch.box(0,8.55,0,4.4,.16,.16,0x4a3a28)
    poleBatch.box(0,7.9,0,3.2,.14,.14,0x4a3a28)
    poleBatch.tube([0,7.55,-.44],[0,8.3,-.44],.34,0x707a80,8)
    this.poles=new Instances(this.root,poleBatch,96)
    // Sagging spans between consecutive poles on each Heights street.
    const wires=new Batch(m.detail)
    for(const run of [g.city.furniture.poles.filter(p=>p.x<1000),g.city.furniture.poles.filter(p=>p.x>=1000)]){
      for(let i=0;i<run.length-1;i++){
        const a:UtilityPole=run[i],b:UtilityPole=run[i+1]
        for(const off of [-2.0,2.0]){
          const ya=g.city.ground(a)+8.55,yb=g.city.ground(b)+8.55
          const mid:[number,number,number]=[(a.x+b.x)/2+off,Math.min(ya,yb)-1.15,(a.z+b.z)/2]
          wires.tube([a.x+off,ya,a.z],mid,.026,0x222222,5)
          wires.tube(mid,[b.x+off,yb,b.z],.026,0x222222,5)
        }
      }
    }
    wires.finish(this.root,{cast:false,name:'Power lines'})
    const bulb=new Batch(m.matte)
    bulb.sphere(0,0,0,.183,.143,.212,0xffecc2,7)
    this.bulbs=new Instances(this.root,bulb,300,false)
    // Splinters and shards torn off breaking props. Unit boxes scaled per
    // chunk, coloured from the debris sim's per-chunk palette.
    this.chunks=new T.InstancedMesh(new T.BoxGeometry(1,1,1),
      new T.MeshStandardMaterial({color:0xffffff,roughness:.82}),160)
    this.chunks.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.chunks.frustumCulled=false
    this.chunks.castShadow=true
    this.chunks.count=0
    this.chunks.visible=false
    this.root.add(this.chunks)
    const lens=new Batch(m.matte)
    for(const x of [-6.34,-1.09])lens.tube([x,0,.208],[x,0,.222],.147,0xffffff,10)
    this.signals=new Instances(this.root,lens,150,false)
    const face=.472,glass=0xffffff
    const walk=new Batch(m.matte)
    walk.sphere(0,.104,face,.031,.035,.019,glass,6)
    walk.box(0,.038,face,.054,.1,.014,glass)
    walk.tube([-.008,.072,face],[-.06,.026,face],.013,glass,4)
    walk.tube([.008,.072,face],[.066,.056,face],.013,glass,4)
    walk.tube([0,-.006,face],[-.052,-.094,face],.016,glass,4)
    walk.tube([-.052,-.094,face],[-.072,-.124,face],.013,glass,4)
    walk.tube([0,-.006,face],[.056,-.058,face],.016,glass,4)
    walk.tube([.056,-.058,face],[.05,-.108,face],.014,glass,4)
    walk.tube([.05,-.108,face],[.082,-.118,face],.012,glass,4)
    this.walks=new Instances(this.root,walk,150,false)
    const hand=new Batch(m.matte)
    hand.box(0,-.012,face,.1,.1,.014,glass)
    hand.box(0,-.072,face,.058,.05,.014,glass)
    for(const x of [-.036,-.012,.012,.036])hand.tube([x,.04,face],[x,.112,face],.013,glass,4)
    hand.tube([-.048,-.028,face],[-.076,.022,face],.012,glass,4)
    this.peds=new Instances(this.root,hand,150,false)
    const roadNames=Array.from(new Set(g.city.roads.roads.map(r=>r.name)))
    const label=canvasTexture(1024,1024,c=>{
      c.fillStyle='#ffffff'
      c.font='700 42px "Barlow Condensed"'
      c.textAlign='center'
      c.textBaseline='middle'
      for(let j=0;j<roadNames.length;j++)c.fillText(roadNames[j],(j%4)*256+128,floor(j/4)*64+32,244)
    })
    this.streetLabels.material=new T.MeshBasicMaterial({map:label,vertexColors:true,alphaTest:.38})
    for(const p of g.city.furniture.signals){
      const r=p.junction.roads.find(r=>r.vertical!==p.vertical)
      if(!r)continue
      const i=roadNames.indexOf(r.name),u=i%4*.25,v=1-floor(i/4)*.0625
      this.labels.first.set(p,this.streetLabels.count)
      this.streetLabels.frame(p.x,g.city.ground(p)-.015,p.z,-p.h).panel(-3.28,6.68,.047,2.5,.62,cream,u,v-.0625,u+.25,v)
    }
    this.labels.bind(this.streetLabels,this.root)
  }
  update(g:Game,q:QualityControl,night:number,contacts:Contacts) {
    this.sunline.update(g.p,q,contacts)
    const budget=q.cheap
    const all=[...this.lamps.values(),...this.props.values(),this.signs,this.signals,this.walks,this.peds,this.bulbs,this.poles]
    for(const unit of all)unit.mesh.count=0
    const furniture=g.city.furniture
    const {fallen}=g.effects.debris
    this.labels.update(g,this.streetLabels)
    const shadow=(f:Fallen)=>{
      if(distSq(f,g.p)>sq(36))return
      const reach=f.height*sin(f.lean)
      const x=f.x+sin(f.direction)*reach*.5,z=f.z-cos(f.direction)*reach*.5
      contacts.add(x,g.city.ground({x,z})+.01,z,f.direction,f.radius*2+.49,reach+1.07)
    }
    const dent=(p:StreetLamp|LightPost|Fixture,key:string):Bend|undefined=>{
      const d=g.effects.debris.damageOf(p)
      const lean=g.effects.debris.specOf(key)?.lean??0
      return d&&lean?{dir:d.dir,lean:lean*d.amount,squash:.14*d.amount}:undefined
    }
    for (const p of furniture.lights) {
      if(distSq(p,g.p)>sq(budget?120:218)||!q.visible(p,p.height*.5,p.height*.58+2,11))continue
      const fall=fallen.get(p)
      const base=g.city.ground(p)
      this.lamps.get(p.style)!.add(p,base-.008,p.h,undefined,fall,fall?undefined:dent(p,'lamp'))
      if(fall){shadow(fall);continue}
      if(distSq(p,g.p)<sq(36))contacts.add(p.x,base+.002,p.z,p.h,.96,.96)
      if(night>.03)this.bulbs.add(p.bulb,base+p.height+.095,p.h,new T.Color().setScalar(.4+night*4))
    }
    for(const p of furniture.signals){
      if(distSq(p,g.p)>sq(budget?139:240)||!q.visible(p,3.6,8,11))continue
      const fall=fallen.get(p)
      const base=g.city.ground(p)
      this.signs.add(p,base-.015,p.h,undefined,fall,fall?undefined:dent(p,'signal'))
      if(fall){shadow(fall);continue}
      if(distSq(p,g.p)<sq(36))contacts.add(p.x,base+.002,p.z,p.h,1.12,1.12)
      const state=signal(p.junction,p.vertical,g.time)
      const y=state==='red'?6.161:state==='green'?5.311:5.736
      const col=state==='green'?0x2bff81:state==='red'?0xff2818:0xffb320
      this.signals.add(p,base+y,p.h,shade(col,1.6))
      // Steady WALK, then a 3.5 Hz clearance flash before the cars are released.
      const ped=pedSignal(p.junction,p.vertical,g.time)
      const hold=ped!=='walk'&&(ped==='stop'||sin(g.time*22+p.id)>-.25)
      this.walks.add(p,base+PED_WALK,p.h,ped==='walk'?ledWalk:ledOff)
      if(ped!=='walk')this.peds.add(p,base+PED_HAND,p.h,hold?ledHand:ledOff)
    }
    for(const p of furniture.props){
      if(distSq(p,g.p)>sq(budget?41:83)||!q.visible(p,.86,1.42,7))continue
      const fall=fallen.get(p)
      const base=g.city.ground(p)
      this.props.get(p.kind)?.add(p,base-.004,facing(p),undefined,fall,fall?undefined:dent(p,p.kind))
      if(fall){shadow(fall);continue}
      contacts.add(p.x,base+.006,p.z,p.h,p.kind==='bench'?2.76:1.16,1.04)
    }
    for(const p of furniture.poles){
      if(distSq(p,g.p)>sq(budget?139:240))continue
      this.poles.add(p,g.city.ground(p)-.02,p.h)
    }
    for(const unit of all)unit.sync()
    // Debris chunks from breaking props.
    const chunks=g.effects.debris.chunks
    this.chunks.count=0
    if(chunks.length){
      const m=new T.Matrix4(),e=new T.Euler(),qt=new T.Quaternion(),pos=new T.Vector3(),scl=new T.Vector3()
      const col=new T.Color()
      for(const c of chunks){
        if(this.chunks.count>=160)break
        const age=g.time-c.at
        pos.set(c.x,c.y,c.z)
        e.set(c.spin*age*.7,c.h,c.spin*age*.43)
        qt.setFromEuler(e)
        scl.set(c.size[0],c.size[1],c.size[2])
        m.compose(pos,qt,scl)
        this.chunks.setMatrixAt(this.chunks.count,m)
        this.chunks.setColorAt(this.chunks.count,col.set(c.color))
        this.chunks.count++
      }
      this.chunks.instanceMatrix.needsUpdate=true
      if(this.chunks.instanceColor)this.chunks.instanceColor.needsUpdate=true
    }
    this.chunks.visible=this.chunks.count>0
  }
}
