import * as T from 'three'
import {abs,distSq,max,min,PI,Random,sq} from '../core/math'
import {Batch,disposeGeometry,shade,tint} from './mesh'
import {CURB} from '../world/city'
import type {Game} from '../sim/game'
import {faceBasis,masses} from '../world/districts'
import {shopOf,storeyCeiling} from '../world/shops'
import type {Shop} from '../world/shops'
import type {Materials} from './materials'
import type {QualityControl} from './quality'
import {signLetters} from './storefronts'

const goods=[0xc74b3f,0xe0a83c,0x4c8f5e,0x3f6fa8,0xb56aa0,0xd9d2c2,0x8b5e3c,0x465060,0xe4e0d2,0xc96f2e]
const ivory=0xf3ecdd
const leafHeight=2.72
const pick=(r:Random)=>goods[r.int(0,goods.length-1)]

/** One open-fronted store: the streamed room behind a real doorway, with the
 * double leaves hinged on the facade frame so they swing the way the shop's
 * own street face is oriented. Built once per visit, disposed on departure. */
class ShopRoom {
  readonly group=new T.Group()
  readonly leaves:T.Group[]=[]
  constructor(readonly shop:Shop,m:Materials,glow:T.MeshBasicMaterial){
    const s=this.shop,r=new Random(s.seed+2971)
    // The whole room rides on the shop's sloped-lot floor datum.
    this.group.position.y=s.y-CURB
    const fx=s.x,fz=s.z,face=s.face
    const front=fx+face*s.w/2
    const wood=new Batch(m.hardwood),plaster=new Batch(m.wall),fix=new Batch(m.solid)
    const metal=new Batch(m.metal),glass=new Batch(m.glass),lit=new Batch(glow),trim=new Batch(m.detail)
    // Floor and ceiling close the room visually; the colliders already
    // match the carved walls, these just give them interior surfaces.
    wood.plane(fx,CURB+.014,fz,s.w-.66,s.d-.66,0xffffff,2.3)
    plaster.box(fx,storeyCeiling-.05,fz,s.w-.1,.12,s.d-.1,tint(ivory,0x9aa3ad,.5))
    // Interior skin over the carved wall colliders.
    plaster.box(fx+face*(s.w/2-.15),2.16,fz,.08,4.3,s.d-.4,shade(ivory,.94))
    for(const side of [-1,1])plaster.box(fx,2.16,fz+side*(s.d/2-.15),s.w-.5,4.3,.08,shade(ivory,.9))
    // Inner fascia over the street face so the glass reads solid from inside,
    // stopping short of the doorway so the opening stays open from both sides.
    for(const [a,c] of [[-s.d/2,s.doorZ-s.opening/2],[s.doorZ+s.opening/2,s.d/2]] as const){
      if(c-a<.2)continue
      plaster.box(front-face*.1,1.5,(a+c)/2,.06,2.9,c-a,shade(ivory,.86))
    }
    // Door reveal: jambs and a header so the hole through the wall has thickness.
    for(const side of [-1,1])fix.box(front-face*.13,1.39,s.doorZ+side*(s.opening/2+.03),.26,2.78,.06,shade(ivory,.72))
    fix.box(front-face*.13,2.78,s.doorZ,.26,.08,s.opening+.12,shade(ivory,.66))
    // A mat at the threshold in the awning color.
    fix.box(front-face*.6,CURB+.028,s.doorZ,1.05,.02,1.7,s.awning)
    // Merchandise lightboxes push against the display glass from inside.
    for(const [a,c] of [[-s.d/2,s.doorZ-s.opening/2],[s.doorZ+s.opening/2,s.d/2]] as const){
      if(c-a<.4)continue
      const mid=(a+c)/2,len=min(c-a-.5,3.4)
      fix.box(front-face*.4,r.range(.9,1.06),mid,.5,r.range(.8,1.1),len,tint(s.awning,0xfff0d0,r.range(.2,.55)))
      for(let z=mid-len/2+.4;z<mid+len/2;z+=r.range(.6,.9))
        fix.box(front-face*.5,r.range(1.3,1.6),z,r.range(.3,.46),r.range(.4,.7),r.range(.5,.8),pick(r))
    }
    // Gondolas run along the depth; the goods ride the three shelf boards.
    const run=max(2.4,s.w-4.2)
    for(const side of [-1,1])if(r.chance(.86)){
      const z=fz+side*min(s.d*.27,2.35+r.range(-.4,.4))
      metal.box(fx-face*.5,1.02,z,run,2.02,.9,shade(0xb9b4a8,.84))
      for(const j of [0,1,2]){
        const y=.5+j*.62
        wood.box(fx-face*.5,y,z,run,.05,.98,tint(0xb98b57,ivory,r.range(.05,.3)))
        for(let u=-run/2+.4;u<run/2-.3;u+=.46+r.range(-.08,.1))
          fix.box(fx-face*.5+u,y+.025+r.range(.15,.24),z,r.range(.24,.4),r.range(.24,.44),.72,pick(r))
      }
    }
    // Cool case and a stack of stock against the back wall.
    const caseLen=min(s.d*.46,4.6)
    metal.box(fx+face*(s.w/2-.78),1.1,fz+caseLen*.24,.9,1.9,caseLen,shade(0xd7d8d2,.92))
    glass.box(fx+face*(s.w/2-1.26),1.2,fz+caseLen*.24,.12,1.44,caseLen-.3,0xcfe8ec)
    lit.box(fx+face*(s.w/2-1.34),1.96,fz+caseLen*.24,.08,.1,caseLen-.4,0xfff2d8)
    for(const [a,b] of [[1.06,.34],[.86,-.26],[.98,-.86]] as const){
      wood.box(fx+face*(s.w/2-1.15),CURB+a/2,fz+min(s.d*.42,1.6)*b,a,a,a*1.2,tint(0x9a7448,ivory,.14))
    }
    // Counter beside the door with the till, and the store's name hung above.
    const cs=s.doorZ>0?1:-1
    const cz=min(max(s.doorZ+cs*min(s.d*.3,1.9),fz-s.d/2+1),fz+s.d/2-1)
    const cx=fx+face*s.w*.3
    fix.box(cx,.51,cz,2.3,1.02,.66,tint(s.awning,ivory,.32))
    fix.box(cx,1.06,cz,.6,.08,.5,shade(ivory,.92))
    metal.box(cx+face*.4,1.24,cz,.34,.34,.3,0x6a6f76)
    fix.box(cx,storeyCeiling-.55,cz,2.5,.62,.06,s.awning)
    const signs=new Batch(m.signs)
    // The facade frame puts the lettering facing the doorway, at the counter's
    // world point expressed in facade-local metres.
    signs.frame(front,0,fz,face*PI/2)
    signLetters(signs,s.name,face*(fz-cz),storeyCeiling-.55,face*(cx-front),2.2,.5,ivory)
    signs.frame()
    // Ceiling strips and their housings.
    for(const side of [-1,1]){
      const z=fz+side*min(s.d*.2,1.5)
      metal.box(fx-face*.4,storeyCeiling-.17,z,s.w-3.4,.1,.42,0xd9d6cc)
      lit.box(fx-face*.4,storeyCeiling-.245,z,s.w-3.6,.06,.32,0xfff6e2)
    }
    // Aisles stay clear: a trolley and a crate by the door side.
    trim.box(front-face*1.3,CURB+.5,s.doorZ-cs*1.3,.6,.9,.9,0x9b9d96)
    wood.box(front-face*2.1,CURB+.3,s.doorZ-cs*2.4,.7,.6,.7,tint(0x9a7448,ivory,.1))
    for(const b of [wood,plaster,fix,metal,glass,lit,trim,signs])b.finish(this.group)
    // The leaves: glazed frames hinged at the jambs, swung on group rotation
    // inside the facade frame so the geometry stays shop-local.
    const dg=new T.Group()
    const f=faceBasis(s.building,0,masses(s.building)[0])
    dg.position.set(f.x,0,f.z)
    dg.rotation.y=f.yaw
    for(const dir of [-1,1] as const){
      const pivot=new T.Group()
      pivot.position.set(s.door+dir*s.opening/2,0,0)
      const leaf=new Batch(m.metal),pane=new Batch(m.glass),bar=new Batch(m.detail)
      const lw=s.opening/2-.03
      // The leaf grows toward the closed position: away from its own jamb.
      for(const z of [-.055,.055])leaf.box(-dir*lw/2,CURB+leafHeight/2,z,lw-.04,.09,.05,0xa8a49a)
      for(const y of [CURB+.07,CURB+leafHeight-.05])leaf.box(-dir*lw/2,y,0,lw,.12,.07,0xa8a49a)
      leaf.box(-dir*lw,CURB+leafHeight/2,0,.06,leafHeight-.1,.07,0xa8a49a)
      leaf.box(0,CURB+leafHeight/2,0,.05,leafHeight-.1,.07,0x8f8b82)
      pane.box(-dir*(lw*.5+.005),CURB+leafHeight/2-.04,0,lw-.14,leafHeight-.3,.014,0xc9dde0)
      bar.tube([-dir*lw*.88,CURB+1.42,.07],[-dir*lw*.88,CURB+.66,.07],.023,0xd8d2c4,6)
      leaf.finish(pivot);pane.finish(pivot);bar.finish(pivot)
      dg.add(pivot)
      this.leaves.push(pivot)
    }
    this.group.add(dg)
  }
}

interface Entry{open:number;room?:ShopRoom}

export class ShopInteriors {
  readonly root=new T.Group()
  private readonly order=[...shopOf.values()]
  private readonly state:Entry[]=this.order.map(()=>({open:0}))
  private readonly glow=new T.MeshBasicMaterial({vertexColors:true})
  private last=-1
  constructor(private m:Materials){}
  update(g:Game,q:QualityControl,night:number){
    const p=g.p
    const dt=this.last<0?0:max(0,min(.1,g.time-this.last))
    this.last=g.time
    this.glow.color.setScalar(.94+1.28*night)
    const near=q.cheap?sq(64):sq(96),far=sq(236)
    let built=0
    for(let i=0;i<this.order.length;i++){
      const st=this.state[i],shop=this.order[i]
      const d2=distSq(shop,p)
      if(st.room&&d2>far){disposeGeometry(st.room.group);st.room=undefined;continue}
      if(!st.room){
        if(!(d2<near&&built<2))continue
        st.room=new ShopRoom(shop,this.m,this.glow)
        this.root.add(st.room.group)
        built++
      }
      const room=st.room
      // Anyone standing in the threshold, or crossing it either way, pulls
      // the leaves; the spring opens briskly and settles more slowly. The
      // pavement crowd counts too: a pedestrian pausing at the door or
      // pushing through it swings the leaves just like the player does.
      const dx=p.x-(shop.x+shop.building.face*shop.w/2),dz=p.z-shop.doorZ
      const doorX=shop.x+shop.building.face*shop.w/2
      const crowdPull=g.crowd.people.some(w=>w.hidden===undefined&&
        (distSq(w,{x:doorX,z:shop.doorZ})<4.4||insideRoom(shop,w)))
      const want=Math.hypot(dx,dz)<1.95||insideRoom(shop,p)||crowdPull?1:0
      st.open+=(want-st.open)*(1-Math.exp(-dt*(want>st.open?6.5:3.8)))
      if(Math.abs(st.open-want)<.002)st.open=want
      const e=st.open*st.open*(3-2*st.open)
      room.leaves[0].rotation.y=1.58*e
      room.leaves[1].rotation.y=-1.58*e
    }
  }
}

function insideRoom(shop:Shop,p:{x:number;z:number}){
  return abs(shop.x-p.x)<shop.w/2-.4&&abs(shop.z-p.z)<shop.d/2-.4
}
