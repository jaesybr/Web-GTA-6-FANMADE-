import {playDeck} from './skyline-pose'
import {surfPose} from './surf-pose'
import {guests,host,lobbyY,roof,roofY} from '../world/orla'
import {stalls,yard} from '../world/pomelo'
import {pilotPose} from './pilot'
import {bikePose} from './bike-pose'
import {accessLayout} from '../sim/access'
import {entryPose} from './entry-pose'
import {panelPose} from './panel-pose'
import {cabinFrame,driverArm,driverLimb,headPose,helmState,limb,neckJoint,reach,reachWheel,seatAnchor,shoulderJoint,torsoAngle} from './driver-pose'
import {resetSteering,updateSteering} from './steering'
import {crowdArms} from './crowd-helm'
import type {ArmChain} from './crowd-helm'
import {aimHornHand,clearHornHand} from './horn-hand'
import type {Hand} from './hands'
import type {JointSkin} from './joint-skin'
import {arm,leg,shirtFit,upperBody} from './wardrobe'
import {Fabric} from './fabric'
import type {Outfit} from '../sim/outfit'
import {MichelleActor} from './michelle'
import {playerHead} from './player-head'
import type {FaceRig,PlayerPaint} from './player-head'
import type {Runner} from '../sim/runner'
import {locomotionPose} from './locomotion'
import {CrowdFalls,fallPose} from './action/falls'
import {stencil} from './action/insignia'
import {focusPose,GunfireView} from './action/gunfire'
import * as T from 'three'
import {raceTop,raceHead} from './ivo'
import {shoulder} from '../sim/swim'
import { abs, bearing, clamp, cos, distSq, max, min, mix, PI, Random, sin, smooth, sq, TAU, translate } from '../core/math'
import type { Vehicle } from '../sim/vehicle'
import type { Game } from '../sim/game'
import type {Passenger} from '../sim/passenger'
import { Batch, shade } from './mesh'
import type { Materials } from './materials'
import type { QualityControl } from './quality'
import type { Contacts } from './cars'

const hair=0x231a17,skin=0xa66947,shirt=0xf9f4e8
const black=0x161a1b, sole=0xe6dfd3
const anchor={x:0,y:0,z:0}

function attach(p:T.Object3D,b:Batch,x:number,y:number,z:number) {
  const pivot=new T.Group()
  pivot.position.set(x,y,z)
  b.finish(pivot,{name:'Character'})
  p.add(pivot)
  return pivot
}
/** Low-cost seated silhouette. The seat, footwell and bodywork hide the lower body. */
function drivingPose(m:Pick<Materials,'solid'|'detail'>){
  const b=new Batch(m.detail),out=new T.Group()
  b.loft([[-.09,.166,.141],[.17,.18,.131],[.414,.197,.127],[.511,.167,.095]],shirt,10)
  const vest=b.count
  b.tube([0,.454,0],[0,.667,0],.071,skin,8)
  const torso=b.finish(out,{name:'Seated driver'})!
  // The arms hang on their own pivots at the real bone lengths so the inexpensive
  // silhouette can close its hands on the rim with the same solver the full rig
  // uses. Welded into the torso they sat a hand's width above the wheel and never
  // moved with it.
  const arms:{s:number;arm:T.Group;fore:T.Group}[]=[]
  for(const s of [-1,1]){
    const upper=new Batch(m.detail)
    upper.sphere(0,.009,0,.078,.072,.077,skin,7)
    upper.tube([0,0,0],[0,-limb.upper,0],.068,skin,7,.046)
    const arm=attach(out,upper,s*shoulderJoint.x,shoulderJoint.y,shoulderJoint.z)
    const lower=new Batch(m.detail)
    lower.tube([0,0,0],[0,-limb.fore,0],.049,skin,7,.039)
    lower.sphere(0,-limb.fore-.004,0,.044,.047,.047,skin,6)
    arms.push({s,arm,fore:attach(arm,lower,0,-limb.upper,0)})
  }
  const head=new Batch(m.detail)
  head.sphere(0,0,0,.093,.116,.113,skin,9)
  head.sphere(0,.005,.053,.106,.118,.088,hair,8)
  head.loft([[.012,.107,.126],[.044,.104,.123],[.121,.084,.094],[.149,.028,.046]],0x24242b,10)
  head.sphere(0,.019,.151,.096,.013,.09,0x222427,8)
  head.box(0,-.013,-.101,.155,.038,.022,0x202733)
  head.sphere(0,-.085,-.059,.062,.051,.053,hair,7)
  const turn=attach(out,head,0,.716,-.012)
  return {out,turn,vest,arms,colours:torso.geometry.getAttribute('color')}
}
class AthleteMesh {
  root=new T.Group()
  body:T.Group
  head:T.Group
  readonly joints:JointSkin[]=[]
  face:FaceRig|null=null
  limbs:{s:number;arm:T.Group;fore:T.Group;leg:T.Group;shin:T.Group;foot:T.Group;hand:Hand}[]=[]
  /** Spring-driven hair locks on root pivots (see hairFlow). */
  hairLocks:{p:T.Group,ph:number,rx:number,rz:number,vx:number,vz:number}[]=[]
  private hairClock=0
  wardrobeMat?:T.Material
  constructor(m:PlayerPaint,racing=false){
    this.wardrobeMat=m.wardrobe
    this.body=attach(this.root,racing?raceTop(m):upperBody(m),0,.932,0)
    if(racing)this.head=attach(this.body,raceHead(m),0,.716,-.012)
    else{
      const {head,lens,rig}=playerHead(m)
      this.face=rig
      this.head=attach(this.body,head,0,.716,-.012)
      lens.finish(this.head,{name:'Sunglasses',cast:false})
      this.head.add(rig.group)
      // Springy hair locks under the cap rim: back and side falls on root
      // pivots, driven by gait speed/bob in hairFlow. Short at the front
      // hairline, longer at the nape.
      const rng=new Random(90210)
      for(let i=0;i<12;i++){
        const a=.7+(PI*2-1.4)*(i/11)+rng.range(-.04,.04)
        const dx=Math.sin(a),dz=-Math.cos(a),backness=(dz+1)*.5
        const len=.09+.1*backness
        const pivot=new T.Group()
        pivot.position.set(dx*.095,.045-.02*Math.abs(Math.sin(a)),.006+dz*.11)
        const lb=new Batch(m.solid)
        const tone=shade(hair,rng.range(.8,1.18))
        let prev:[number,number,number]=[0,0,0],pr=.0068
        for(let j=1;j<=3;j++){
          const t=j/3
          const p:[number,number,number]=[dx*.01*Math.sin(t*2.4),-len*t,dz*.01*Math.sin(t*2.4)]
          lb.tube(prev,p,pr,tone,5,Math.max(.0022,pr*.62),false)
          prev=p;pr*=.62
        }
        lb.finish(pivot,{name:'Hair lock'})
        this.head.add(pivot)
        this.hairLocks.push({p:pivot,ph:a,rx:0,rz:0,vx:0,vz:0})
      }
    }
    for(const s of [-1,1]){
      const a=arm(m,s,racing),l=leg(m,s,racing)
      const upper=attach(this.body,a.b,s*shoulder.x,shoulder.y,shoulder.z)
      a.joint.finish(upper,{name:'Elbow'})
      const fore=attach(upper,a.f,0,-.289,0)
      a.watch.finish(fore,{name:'Watch'})
      const thigh=attach(this.body,l.b,s*.094,-.016,.002)
      const shin=attach(thigh,l.c,0,-.426,0)
      const foot=attach(shin,l.foot,0,-.391,0)
      a.hand.bind(fore)
      a.elbow.bind(upper,fore)
      l.knee.bind(thigh,shin)
      this.joints.push(a.elbow,l.knee)
      this.limbs.push({s,arm:upper,fore,leg:thigh,shin,foot,hand:a.hand})
    }
  }
  /** Saturated clothes read darker and cooler; the shared skin sheens up. */
  setWet(wet:number){
    const mat=this.wardrobeMat as T.MeshLambertMaterial|undefined
    if(mat)mat.color.setScalar(1-.38*wet)
  }
  gesture(g:Runner,focus=0){
    const vault=g.traversal.active
    for(const q of this.limbs){
      if(vault&&q.s===vault.side)q.hand.plant(q,this.body,vault)
      else if(g.hero.swimming)q.hand.swim()
      else q.hand.relax(clamp(max(g.gait.run*.81,focus*.69)+.05*sin(g.time*6.3+q.s*1.9),0,1))
    }
  }
  /** Hair lock springs: tips trail speed (wind press back), lag gait bob with
   * a phase delay, sway with turns, and settle with overshoot at rest. */
  hairFlow(g:{time:number,gait:{speed:number,move:number,turn:number,phase:number}}){
    if(!this.hairLocks.length)return
    const dt=Math.min(.05,Math.max(0,g.time-this.hairClock));this.hairClock=g.time
    if(!dt)return
    const sp=g.gait.speed,mv=g.gait.move,ph=g.gait.phase*TAU
    for(const l of this.hairLocks){
      const tx=-Math.min(sp*.05,.4)*(.35+.65*mv)+Math.sin(ph*2-1.1+l.ph)*.13*mv+Math.sin(g.time*2.7+l.ph*3)*.025*(1+sp*.12)
      const tz=Math.sin(ph+l.ph)*.14*mv+g.gait.turn*.16+Math.sin(g.time*1.9+l.ph*5)*.02
      l.vx+=((tx-l.rx)*70-l.vx*9)*dt;l.rx+=l.vx*dt
      l.vz+=((tz-l.rz)*55-l.vz*8)*dt;l.rz+=l.vz*dt
      l.p.rotation.set(l.rx,0,l.rz)
    }
  }
}

export class PlayerMesh extends AthleteMesh {
  seated:ReturnType<typeof drivingPose>
  /** Which limb is holding the gun this frame — the drive-by arm swaps sides
   * with the lean, and the held prop has to ride the same forearm. */
  gunArm=1
  // Face/breath state: blink scheduling, eye saccades, jaw and breath phase.
  private lastFace=0
  private breathPhase=0
  private nextBlink=2.8
  private blinkStart=-1
  private blinkAgain=false
  private nextLook=0
  private lookYaw=0
  private lookPitch=0
  private lookYawT=0
  private lookPitchT=0
  private jawOpen=0
  /** Which car the hands are currently wound on, and when they last moved, so the
   * grip technique can be stepped from the render clock and reset on a handover. */
  private helmCar:number|null=null
  private helmTime=0
  private shirt:ReturnType<typeof shirtFit>
  private portrait:T.Mesh
  private fullHead:T.BufferGeometry
  private compactHead:T.BufferGeometry
  private fabric:Fabric
  constructor(m:PlayerPaint){
    // Never change Ivo's kit or a guest's clothes with the player's selection.
    const wardrobe=m.wardrobe?.clone()
    super({solid:m.solid,detail:m.detail,shades:m.shades,portrait:m.portrait,wardrobe,skin:m.skin})
    this.wardrobeMat=wardrobe
    this.fabric=new Fabric(wardrobe)
    this.shirt=shirtFit(this.body.children[0] as T.Mesh)
    this.portrait=this.head.children[0] as T.Mesh
    this.fullHead=this.portrait.geometry
    this.compactHead=playerHead(m,true).head.geometry()
    this.seated=drivingPose(m)
    this.root.add(this.seated.out)
  }
  cockpit(active:boolean,road=false){
    // The lens lies inside the torso in a racing tuck. Preserve the
    // articulated forearms, wrists and fingers in the near view.
    this.head.visible=this.body.children[0].visible=!active
    for(const q of this.limbs)q.arm.children[0].visible=road||!active
  }
  dress(outfit:Outfit){
    const change=this.fabric.wear(outfit)
    if(!change)return
    const colour=new T.Color(change==='default'?shirt:change)
    const {colours,vest}=this.seated
    for(let i=0;i<vest;i++)colours.setXYZ(i,colour.r,colour.g,colour.b)
    colours.needsUpdate=true
  }
  shades(on:boolean){
    this.head.traverse(o=>{if(o.name==='Sunglasses')o.visible=on})
  }
  /**
   * Advance the hand technique once per frame. View.draw calls this before the car
   * meshes are synced, so the steering rim and the grips it carries are solved from
   * the same angle on the same frame in both the cockpit and the chase camera.
   */
  steer(g:Game){
    const dt=clamp(g.time-this.helmTime,0,.1)
    this.helmTime=g.time
    const c=g.garage.preview??g.ride
    if(!c){
      this.helmCar=null
      resetSteering()
      return
    }
    if(this.helmCar!==c.id){this.helmCar=c.id;resetSteering(c)}
    updateSteering(c,dt)
  }
  fit(){
    this.shirt.update(this.limbs)
    for(const joint of this.joints)joint.update()
  }
  /** Blink, eye saccades, jaw speech/pant, brow expression, nostril flare and
   *  breathing: the torso mesh swells x/z around the spine and the head rides
   *  a breath bob. Rates follow exertion (gait speed), so a sprint reads as
   *  panting with flared nostrils and a dropped jaw, idle as slow breaths. */
  private animateFace(g:Game){
    const rig=this.face
    if(!rig)return
    const dt=clamp(g.time-this.lastFace,0,.1)
    this.lastFace=g.time
    const exert=clamp(g.gait.speed/6,0,1)
    this.breathPhase+=dt*TAU*(.21+exert*.5)
    const br=sin(this.breathPhase)
    if(this.body.visible){
      const torso=this.body.children[0],d=.010+exert*.020
      if(torso)torso.scale.set(1+d*br,1,1+d*1.25*br)
    }
    this.head.position.y=.716+br*.0016*(1+exert)
    // Blink: quick close, slightly slower open, occasional double blink.
    if(this.blinkStart<0&&g.time>=this.nextBlink){
      this.blinkStart=g.time
      this.blinkAgain=Math.random()<.18
    }
    let closed=0
    if(this.blinkStart>=0){
      const t=(g.time-this.blinkStart)/.24
      if(t>=1){
        this.blinkStart=-1
        this.nextBlink=g.time+(this.blinkAgain?.32:2.2+Math.random()*3.4)
        this.blinkAgain=false
      }else closed=t<.45?smooth(0,.45,t):1-smooth(.45,1,t)
    }
    for(const lid of rig.lids)lid.rotation.x=-1.85*(1-closed)
    // Saccades: jump the gaze to a new target every few seconds.
    if(g.time>=this.nextLook){
      this.lookYawT=(Math.random()*2-1)*.16
      this.lookPitchT=(Math.random()*2-1)*.09
      if(g.ride){this.lookYawT*=.3;this.lookPitchT*=.4}
      this.nextLook=g.time+1.2+Math.random()*2.6
    }
    const ease=min(1,dt*10)
    this.lookYaw+=(this.lookYawT-this.lookYaw)*ease
    this.lookPitch+=(this.lookPitchT-this.lookPitch)*ease
    for(const eye of rig.eyes)eye.rotation.set(this.lookPitch,this.lookYaw,0)
    // Jaw: syllable motion while anyone is speaking, panting when spent.
    const talking=g.jobs.talk.remaining>0
    const syll=talking?.5+.5*sin(g.time*9.1)*sin(g.time*3.7+1):0
    const pant=exert>.45?.10+.09*max(0,sin(this.breathPhase*2)):0
    const target=clamp((talking?.10+.20*syll:0)+pant,0,.34)
    this.jawOpen+=(target-this.jawOpen)*min(1,dt*9)
    rig.jaw.rotation.x=-this.jawOpen
    rig.cavity.scale.set(1+this.jawOpen*.25,.12+this.jawOpen*8.5,1)
    // Brows raise with speech/effort and furrow under combat focus.
    const furrow=g.combat.focus,raise=(talking?.0016:0)+exert*.0008
    rig.brows.forEach((b,i)=>{
      const s=i?1:-1
      b.rotation.z=s*.10-s*.30*furrow
      b.position.y=.008+raise-furrow*.0012
    })
    const flare=1+.16*max(0,br)*(.4+exert)
    for(const n of rig.nostrils)n.scale.set(flare,flare,1)
  }
  update(g:Game,cheap:boolean){
    this.dress(g.outfit)
    this.shades(g.shadesOn)
    this.pose(g,cheap)
    this.animateFace(g)
    if(this.body.visible)this.fit()
  }
  private pose(g:Game,cheap:boolean){
    const h=g.hero, c=g.garage.preview??g.ride
    this.root.visible=true
    for(const q of this.limbs)q.foot.rotation.set(0,0,0)
    this.head.position.x=neckJoint.x
    // The leaning silhouette is the entire point of a drive-by, so the hero
    // keeps the full rig the moment a window is in use, even on cheap streets.
    this.seated.out.visible=!!c&&cheap&&!g.combat.leaning
    this.body.visible=!this.seated.out.visible
    this.portrait.geometry=cheap?this.compactHead:this.fullHead
    if(c){
      const seat=accessLayout(c.kind)
      cabinFrame(this.root,c)
      const at=seatAnchor(c.kind,seat,undefined,anchor)
      // The technique is normally stepped by steer() before the car meshes sync; keep
      // this fallback so a direct pose call can never read a stale frame.
      if(this.helmTime!==g.time)this.steer(g)
      // Winding a rack turns the shoulders, not just the wrists. The eye hangs off
      // the same spine, so every degree of that twist and every millimetre of the
      // brace is paid straight back at the neck: the driver works the wheel while
      // their gaze stays on the road.
      const wind=helmState.wind,brace=abs(wind)
      const twist=-wind*.15,roll=twist*.2,back=brace*.013
      const shift=twist*.05
      if(this.seated.out.visible){
        this.seated.out.position.set(at.x,at.y,at.z)
        this.seated.out.rotation.set(torsoAngle()+back,twist,roll)
        this.seated.turn.rotation.set(-.025-back,-c.steer*.22-twist,-c.steer*.076)
        for(const q of this.seated.arms)driverArm(q.s,q.arm,q.fore,this.seated.out,c,seat)
        clearHornHand()
        return
      }
      this.body.position.set(at.x-shift,at.y,at.z)
      this.body.rotation.set(torsoAngle()+back,twist,roll)
      this.head.rotation.set(headPose.x-back,headPose.y-twist,headPose.z-roll,'YXZ')
      this.head.position.x=neckJoint.x+headPose.shift+shift
      if(g.ride===c&&!g.access&&c.wreckedAt===undefined)aimHornHand(c,g.horn,g.time)
      else clearHornHand()
      // A drive-by takes one arm off the rim. The other holds the wheel; the
      // torso leads with the shoulder, the way a person actually twists in a
      // bucket seat instead of swivelling the gun on the headrest.
      const lean=g.combat.lean
      const gunArm=abs(lean)>0.04?(lean>0?1:0):-1
      this.gunArm=gunArm>=0?gunArm:1
      for(const [k,q] of this.limbs.entries()){
        driverLimb(q,this.body,c,seat)
        if(k===gunArm)q.hand.relax(abs(lean))
        else q.hand.wheel(q,this.body,c)
      }
      if(gunArm>=0){
        const q=this.limbs[gunArm],t=abs(lean),s=q.s
        // The torso climbs out of the bucket seat: roll toward that window, a
        // little lift and shift so the shoulders clear the sill, the head holds
        // itself level above the lean, and the gun arm runs straight out past
        // the mirror instead of hugging the door card.
        this.body.position.x+=lean*.115
        this.body.position.y+=t*.165
        this.body.rotation.z-=lean*.52
        this.body.rotation.y+=lean*.34
        this.head.rotation.z+=lean*.34
        this.head.rotation.y+=lean*.46
        q.arm.rotation.set(-.9*t,1.15*t*s,-1.72*t)
        q.fore.rotation.set(-.05*t,0,.05*t*s)
      }
      return
    }
    // Only the driver behind the wheel reaches for the cockpit hardware.
    this.gunArm=1
    reach.weight=0
    reach.on=null
    clearHornHand()
    this.helmCar=null
    resetSteering()
    this.root.position.set(h.x,h.y,h.z)
    this.root.rotation.set(0,-h.h,0,'XYZ')
    if(g.access&&!g.access.approaching) {
      const a=g.access
      const held=entryPose(this,g,a)
      // A hand still curled on the door pull or braced on the cushion keeps
      // its grip; the rim pose only takes over as each hand comes to the wheel.
      for(let i=0;i<this.limbs.length;i++){
        const q=this.limbs[i]
        if(held[i]>reachWheel(a.pose,q.s===a.side))continue
        q.hand.wheel(q,this.body,a.car,reachWheel(a.pose,q.s===a.side))
      }
      return
    }
    if(g.surf.active){
      surfPose(this,g,g.surf.active)
      return
    }
    if(g.flight.active){
      pilotPose(this,g)
      return
    }
    if(g.bikes.active){
      bikePose(this,g,g.bikes.active)
      return
    }
    if(g.wheel.active){
      this.body.position.set(0,.646,0)
      this.body.rotation.set(-.063,0,0)
      this.head.rotation.set(.04,sin(g.time*.64)*.37,0)
      for(const q of this.limbs){
        q.hand.relax()
        q.leg.rotation.set(1.48,0,.031*q.s);q.shin.rotation.set(-1.51,0,0);q.foot.rotation.x=0
        q.arm.rotation.set(.52,0,.16*q.s);q.fore.rotation.set(.61,0,-.18*q.s)
      }
      return
    }
    locomotionPose(this,g)
    this.hairFlow(g)
    const fall=g.falls.active.get(h)
    if(fall)fallPose(this,fall)
    else focusPose(this,g)
    this.gesture(g,fall?0:g.combat.focus)
    if(!fall&&g.panel.active&&g.panel.weight>.0005)panelPose(this,g,g.panel)
    if(g.hotel.round)playDeck(this,g)
  }
}

// Slots 0–11 are civilians. Each uniform pair keeps the same two faces
// and proportions. Drivers keep empty hands in the cabin.
const uniforms={driver:12,baton:14,armed:16,military:18,transport:20}
const baseVariants=uniforms.baton
/** One off-duty cop on a division frontage, standing and chewing the fat. */
interface Loiter{x:number,y:number,z:number,h:number,seed:number}
export function walkerGeometry(slot:number,m:Pick<Materials,'solid'>,distant=false) {
  const seed=slot<12?slot:12+slot%2
  const military=slot>=uniforms.military,baton=slot>=uniforms.baton&&slot<uniforms.armed
  const equipped=slot>=uniforms.baton&&slot<uniforms.transport
  const r=new Random(83+seed*127)
  const b=new Batch(m.solid)
  const skin=r.pick([0x734833,0xce946b,0x91533b,0xa57254,0xf3b48b,0xde926c,0x5b3729])
  const patrol=seed===12||seed===13
  const top=military?0x82845a:patrol?0x28445c:r.pick([0x30a3ac,0xd34732,0xf3ce72,0x235865,0xd44f72,0x364754,0x2a333f,0xfdf1cb,0x252d34,0xf9f5e9,0x529954])
  const bottom=military?0x4a533e:patrol?0x18232f:r.pick([0x313742,0x314763,0xd7c294,0x644f3e,0x2e3c50,0x273335,0x4d7b9e])
  const hair=r.pick([0x161617,0x442f20,0x6b3926,0xd3b077,0x4c2f19,0x191714])
  const narrow=seed%2===1, long=patrol||r.chance(.42)
  const w=narrow?.169:.199
  const shoe=!patrol&&seed%3!==1?sole:black
  const index:number[]=[]
  let propStart=0,propEnd=0
  function joint(id:number) {while(index.length<b.count) index.push(id)}
  function prop(x:number){
    if(!equipped)return
    propStart=b.count
    if(baton){
      b.tube([x,.914,-.059],[x,.258,-.093],.027,0x202832,8)
      b.tube([x,.756,-.068],[x,.728,-.07],.031,0xb4ada1,8)
    }else{
      b.box(x,.776,-.109,.055,.224,.066,0x242832)
      b.box(x,.759,-.144,.05,.18,.009,0x50575d)
    }
    propEnd=b.count
  }
  // Strand locks on the scalp ellipse, tagged 6 so the gait shader can sway
  // them (inertia lag + wind) without touching the trunk/head tags. Tapered
  // tubes following the skull: short at the hairline, long at the back.
  function hairStrands(count:number,segs:number){
    if(patrol||military||!count)return
    for(let i=0;i<count;i++){
      const a=.55+(PI*2-1.1)*(count===1?.5:i/(count-1))+r.range(-.05,.05)
      const dx=Math.sin(a),dz=-Math.cos(a)
      const backness=(dz+1)*.5
      const len=(distant?.13:.17+.19*backness)*r.range(.85,1.12)
      const root:[number,number,number]=[dx*.104,1.708-.03*Math.abs(Math.sin(a)),.008+dz*.118]
      const tone=shade(hair,r.range(.75,1.2))
      let prev=root,pr=distant?.013:.0105
      for(let j=1;j<=segs;j++){
        const t=j/segs,bow=Math.sin(t*2.4)*.016*(1-t*.3)
        const p:[number,number,number]=[root[0]+dx*bow,root[1]-len*t,root[2]+dz*bow-dz*.008*t]
        b.tube(prev,p,pr,tone,5,Math.max(.0035,pr*.72),false)
        prev=p;pr*=.72
      }
    }
  }
  // At street distance a face spans only a handful of pixels. Keep the shared
  // rig, wardrobe and stride while reducing the head and footwear silhouettes.
  if(distant){
    b.loft([[.728,.16,.117],[.85,.17,.122]],bottom,6)
    b.loft([[.791,.19,.14],[1.01,narrow?.144:.178,.122],[1.37,w,.127],[1.464,.094,.086]],top,6)
    b.tube([0,1.404,0],[0,1.554,-.01],.064,skin,5,.064,false)
    b.loft([[1.49,.059,.073,0,-.035],[1.611,.098,.108],[1.735,.079,.094]],skin,6)
    b.loft([[1.608,.099,.082,0,.038],[1.695,.111,.123],[1.774,.075,.087]],patrol?bottom:hair,6)
    if(!patrol&&narrow)b.loft([[1.4,.104,.077,0,.068],[1.656,.118,.084,0,.058]],hair,6)
    if(military){
      b.loft([[1.631,.132,.14],[1.73,.131,.14],[1.802,.083,.095]],bottom,7)
      b.box(0,1.2,0,.35,.38,.31,0x30392d)
    }else if(patrol)b.box(0,1.689,-.115,.186,.022,.15,bottom)
    else if(!narrow&&r.chance(.33)){
      b.tube([0,1.68,0],[0,1.79,0],.111,top,6,.089)
      b.box(0,1.684,-.126,.168,.02,.152,top)
    }
    joint(0)
    hairStrands(10,2)
    joint(6)
    for(const s of [-1,1]){
      const x=s*(w+.01),lx=.089*s
      b.tube([x-s*.035,1.407,0],[x+s*.03,1.236,.013],.088,top,5,.066)
      b.tube([x+s*.026,1.258,.012],[x+s*.042,1.096,.031],.054,skin,4,.043,false)
      joint(s)
      b.tube([x+s*.042,1.114,.031],[x+s*.02,.777,-.066],.046,skin,5,.039)
      if(s>0)prop(x+.021)
      joint(4*s)
      b.tube([lx,.85,0],[lx,.454,0],.095,bottom,5,.079)
      joint(s*2)
      b.tube([lx,.48,0],[lx,.065,.01],long?.078:.063,long?bottom:skin,5,long?.065:.037,false)
      b.box(lx,.066,-.053,.123,.115,.242,shoe)
      joint(3*s)
    }
  }else{
    b.loft([[.791,.191,.147],[.815,.192,.147],[.878,.178,.138],[.99,narrow?.137:.169,.118],[1.27,w,.123],[1.41,w,.111],[1.464,.086,.079]],top,9)
    b.tube([0,1.38,0],[0,1.56,-.01],.062,skin,7)
    b.loft([[1.494,.047,.062,0,-.036],[1.55,.079,.087,0,-.019],[1.67,.095,.115,0,.001],[1.753,.072,.082]],skin,10)
    b.sphere(0,1.711,.016,.102,.081,.119,hair,9)
    b.sphere(0,1.58,-.102,.019,.028,.023,skin,6)
    b.tube([-.025,1.548,-.099],[.025,1.548,-.099],.005,shade(skin,.42),5)
    for(const s of [-1,1]){
      b.sphere(s*.089,1.608,.004,.018,.036,.022,skin,6)
      if(patrol||seed%3!==0){
        b.sphere(s*.044,1.619,-.095,.046,.029,.02,black,8)
        b.tube([s*.086,1.627,-.094],[s*.098,1.628,.014],.006,black,4)
      }else{
        b.sphere(s*.038,1.617,-.103,.012,.01,.006,black,5)
        b.tube([s*.019,1.641,-.107],[s*.063,1.643,-.087],.007,hair,5)
      }
    }
    if(patrol||seed%3!==0)b.box(0,1.623,-.114,.023,.009,.007,black)
    if(!patrol){
      b.ring(0,1.446,0,.103,.011,shade(top,.73),[PI/2,0,0],9)
      if(seed%4===1)b.box(-.09,1.297,-.117,.073,.076,.023,shade(top,.77))
      if(seed%4===2)b.box(0,1.25,-.12,.246,.052,.012,0xe1e2be)
    }
    if(patrol){
      const gold=0xd3ae62
      if(military){
        b.loft([[1.636,.136,.146],[1.701,.14,.148],[1.779,.105,.115],[1.806,.046,.064]],bottom,12)
        b.loft([[1.64,.139,.149],[1.665,.139,.149]],0x262d24,12)
        b.box(0,1.706,-.144,.067,.027,.009,gold)
        for(const s of [-1,1]){
          b.box(s*.112,1.63,.024,.044,.116,.086,bottom)
          b.box(s*.115,1.045,-.156,.097,.102,.053,0x576345)
          b.box(s*.128,1.18,.152,.063,.24,.056,bottom)
        }
        b.box(0,1.206,0,w*1.91,.377,.307,0x30392d)
        for(const s of [-1,1]){
          b.box(0,1.278,s*.159,.222,.118,.011,0x1c211d)
          stencil(b.frame(0,1.278,s*.167,s===1?0:PI),'MP',.087)
        }
      }else{
        b.loft([[1.677,.11,.117],[1.709,.115,.119],[1.772,.089,.095],[1.794,.034,.042]],bottom,12)
        b.sphere(0,1.683,-.124,.091,.009,.089,bottom,8)
        b.sphere(0,1.727,-.112,.017,.022,.004,gold,7)
        b.box(0,1.196,0,w*1.86,.355,.25,0x1c2c3a)
        stencil(b.frame(0,1.292,.134),'POLICE',.052)
        b.box(-.082,1.28,-.134,.055,.068,.015,gold)
        b.box(.089,1.29,-.134,.091,.026,.014,0xdadabd)
      }
      b.loft([[.908,.186,.132],[.97,.182,.13]],black,10)
      b.box(0,.935,-.129,.082,.05,.018,gold)
      for(const s of [-1,1]){
        b.box(.182*s,.927,.008,.069,.12,.076,0x0e1820)
        b.box(.093*s,1.398,-.004,.107,.048,.194,bottom)
        b.box(.122*s,1.284,-.125,.02,.221,.012,black)
      }
    }
    else if(narrow)b.sphere(0,1.574,.077,.119,.19,.082,hair,8)
    else if (r.chance(.33)) {
      b.tube([0,1.68,0],[0,1.79,0],.111,top,9,.089)
      b.sphere(0,1.685,-.121,.093,.017,.085,top,7)
    }
    b.loft([[.728,.164,.094],[.811,.158,.117],[.891,.156,.108]],bottom,8)
    joint(0)
    hairStrands(22,3)
    joint(6)
    for(const s of [-1,1]){
      const x=s*(w+.01)
      b.tube([x+s*.026,1.268,.012],[x+s*.042,1.104,.031],.055,skin,7,.041)
      joint(s)
      b.tube([x+s*.042,1.114,.031],[x+s*.02,.835,-.064],.044,skin,7,.032)
      b.sphere(x+s*.021,.822,-.066,.041,.069,.041,skin,6)
      if(s>0)prop(x+.021)
      joint(4*s)
      b.tube([x-s*.032,1.391,0],[x+s*.029,1.245,.011],.077,top,7,.066)
      b.sphere(x-s*.02,1.37,.007,.082,.075,.077,top,7)
      joint(s)
      const lx=.089*s
      b.tube([lx,.84,0],[lx,.466,0],.092,bottom,8,.075)
      joint(s*2)
      b.tube([lx,.48,0],[lx,.074,.01],long?.072:.055,long?bottom:skin,8,long?.064:.036)
      b.sphere(lx,.066,-.049,.066,.06,.129,shoe,8)
      joint(s*3)
    }
  }
  const geometry=b.geometry()
  // Resting skeletons share this mesh. The vest is wider than the shirt
  // and the two shoulder widths put the palm at different bind offsets.
  geometry.userData.chest=military?.19:.153
  geometry.userData.palmX=w+.031-.23
  geometry.userData.propStart=propStart
  geometry.userData.propEnd=propEnd
  // Rest chain of the two arm segments the steering solver folds (see crowd-helm.ts),
  // measured off the vertices above so the palm lands on the rim instead of near it.
  geometry.userData.arm=(distant
    ?{palmY:.777,palmZ:-.066,u:w-.16}
    :{palmY:.822,palmZ:-.066,u:w-.159}) satisfies ArmChain
  geometry.setAttribute('limb',new T.Float32BufferAttribute(index,1))
  geometry.setAttribute('phase',new T.InstancedBufferAttribute(new Float32Array(48*4),4).setUsage(T.DynamicDrawUsage))
  // Solved steering arm angles, one vec4 per hand: shoulder pitch, yaw, elbow
  // pitch and blend weight. Zero leaves the shader's ordinary walking/seated pose.
  geometry.setAttribute('armL',new T.InstancedBufferAttribute(new Float32Array(48*4),4).setUsage(T.DynamicDrawUsage))
  geometry.setAttribute('armR',new T.InstancedBufferAttribute(new Float32Array(48*4),4).setUsage(T.DynamicDrawUsage))
  // Clothing saturation per instance: rain darkens and cools the colours.
  geometry.setAttribute('wet',new T.InstancedBufferAttribute(new Float32Array(48),1).setUsage(T.DynamicDrawUsage))
  return geometry
}
const gaitShader=`
attribute float limb;
attribute vec4 phase;
attribute vec4 armL;
attribute vec4 armR;
attribute float wet;
varying float vWet;
vec2 hinge(vec2 yz,float a,vec2 pivot){
  return mat2(cos(a),sin(a),-sin(a),cos(a))*(yz-pivot)+pivot;
}
vec3 poseWalker(vec3 p, float point) {
  float stride=sin(phase.x)*phase.y*sign(limb);
  float lift=max(0.,-cos(phase.x)*sign(limb)) * phase.y;
  // Negative seat weights signal the kerbside wave. A negative bend marks
  // the passenger, whose resting hands stay clear of the steering wheel.
  float seat=max(phase.z,0.);
  float wave=max(-phase.z,0.);
  float passenger=step(.5,-phase.w);
  // 2–3 raises the arms, 4–5 plays the wind-up, contact and recovery.
  float swing=clamp(phase.w-4.,0.,1.);
  float ready=smoothstep(0.,.39,swing)*(1.-smoothstep(.72,1.,swing));
  float strike=smoothstep(.43,.68,swing);
  float raise=phase.w>=4.?0.:clamp(phase.w-2.,0.,1.);
  // phase.x keeps ticking while a walker stands, so a stationary crowd still
  // breathes, shifts its weight and looks around instead of freezing solid.
  // Locomotion reads are derived from the gait amount, which the CPU writes as
  // speed*0.63 (see People.update). runF is the walk->run blend, gaitAmp the
  // overall swing amplitude. The cycle-length curve below is mirrored in the
  // sim stride advance (walkers.ts / officers.ts) so stance feet stay planted.
  float speedEst=clamp(phase.y/0.63,0.,6.);
  float runF=smoothstep(1.85,3.2,speedEst);
  float gaitAmp=smoothstep(.18,.55,speedEst)*clamp(phase.y*1.4,0.,1.);
  float drive=sin(phase.x)*gaitAmp;
  float still=(1.-clamp(phase.y*4.,0.,1.))*(1.-seat)*(1.-wave);
  float bend=phase.w>1.5?0.:mix(phase.w,-1.-phase.w,passenger);
  float armSwing=cos(6.2831853*fract(phase.x/6.2831853-.25+(limb>0.?.5:0.)));
  float armShoulderWalk=(armSwing>0.?armSwing*mix(.36,.62,runF):armSwing*mix(.30,.45,runF))*gaitAmp;
  float armElbowWalk=mix(.42+.2*max(0.,armSwing),1.35+.3*max(0.,armSwing),runF)*gaitAmp+.3*(1.-gaitAmp);
  bool arm=abs(limb)>3.5 || (abs(limb)>.5 && abs(limb)<1.5);
  if(arm){
    float armFlex=.29+.25*max(0.,-stride);
    vec4 helm=limb>0.?armR:armL;
    float helmW=clamp(helm.w,0.,1.);
    // A driver at the wheel uses the solved shoulder/elbow angles that put the
    // palm on the turning rim; everyone else keeps the canned crowd pose.
    float armElbow=mix(mix(.85,1.04,passenger)*seat+armElbowWalk,helm.z,helmW);
    float armShoulder=mix(armShoulderWalk+mix(1.064,.32,passenger)*seat,helm.x,helmW);
    if(abs(limb)>3.5)p.yz=hinge(p.yz,armElbow,vec2(1.107,.031)*point);
    p.yz=hinge(p.yz,armShoulder,vec2(1.39,0.)*point);
    // Yaw is folded in after the sagittal hinges and turns about the shoulder
    // axis the solver uses, opposite its stored sign (see crowdArm).
    if(helmW>0.)p.xz=hinge(p.xz,-helm.y*helmW,vec2(.19*sign(limb),0.)*point);
    if(ready>0.){
      float elbow=limb>0.?mix(1.16,.43,strike):.78;
      if(abs(limb)>3.5)p.yz=hinge(p.yz,elbow*ready,vec2(1.107,.031)*point);
      float shoulder=limb>0.?mix(1.65,1.04,strike):.37;
      p.yz=hinge(p.yz,shoulder*ready,vec2(1.39,0.)*point);
      p.xz=hinge(p.xz,-sign(limb)*.17*ready,vec2(.19*sign(limb),0.)*point);
    }
    if(raise>0.){
      if(abs(limb)>3.5)p.yz=hinge(p.yz,(limb>0.?.33:.67)*raise,vec2(1.107,.031)*point);
      p.yz=hinge(p.yz,(limb>0.?1.24:1.01)*raise+max(0.,phase.w-3.),vec2(1.39,0.)*point);
      p.xz=hinge(p.xz,-sign(limb)*.23*raise,vec2(.19*sign(limb),0.)*point);
    }
    if(limb>.5 && wave>0.){
      if(limb>3.5)p.xy=hinge(p.xy,.68*wave,vec2(.226,1.112)*point);
      p.xy=hinge(p.xy,2.12*wave,vec2(.165,1.39)*point);
    }
  }
  if(!arm && abs(limb)>1.5 && abs(limb)<5.5){
    // Stance is linear: the foot travels front-to-back at exactly body speed
    // (phase advances by distance/cycleLen on the CPU), so it reads planted
    // instead of skating. Swing eases back with a deep knee fold that unwinds
    // late, the way a real leg recovers. Seated/cuff poses blend back to the
    // old canned angles through sitBlend.
    float lcyc=fract(phase.x/6.2831853-.25+(limb>0.?0.:.5));
    float stanceF=mix(.62,.40,runF);
    float cycleLen=1.05+.55*smoothstep(0.,1.8,speedEst)+1.15*smoothstep(1.8,4.8,speedEst);
    float travel=cycleLen*stanceF;
    float front=travel*mix(.55,.54,runF);
    float back=travel-front;
    float shinStrike=-(.10+.14*runF);
    float shinOff=-(.06+.50*runF);
    float thighA=0.;float shinA=0.;
    if(lcyc<stanceF){
      float u=lcyc/stanceF;
      float zf=mix(front,-back,u);
      shinA=mix(shinStrike,shinOff,u*u)-.18*sin(3.14159*clamp(u*1.3,0.,1.))*(1.-u*.6);
      thighA=asin(clamp(zf/.79,-1.,1.))-.5*shinA;
    }else{
      float v=(lcyc-stanceF)/(1.-stanceF);
      float e=v*v*(3.-2.*v);
      float thighOff=asin(clamp(-back/.79,-1.,1.))-.5*shinOff;
      float thighStrike=asin(clamp(front/.79,-1.,1.))-.5*shinStrike;
      thighA=mix(thighOff,thighStrike,e);
      float bendP=pow(max(0.,sin(3.14159*clamp(v*1.08,0.,1.))),1.25);
      shinA=mix(shinOff,shinStrike,v)-(.7+1.0*runF)*bendP*(1.-.5*smoothstep(.6,1.,v));
    }
    thighA*=gaitAmp;shinA*=gaitAmp;
    float sitBlend=clamp(seat+abs(bend),0.,1.);
    float thighF=mix(thighA,stride*.53+lift*.27+seat*1.515+.58*bend,sitBlend);
    float shinF=mix(shinA,-lift*.81-.71*seat-1.12*bend,sitBlend);
    if(abs(limb)>2.5)p.yz=hinge(p.yz,shinF,vec2(.46,0.)*point);
    p.yz=hinge(p.yz,thighF,vec2(.84,0.)*point);
  }else{
    p.yz=hinge(p.yz,.079*seat-.61*bend-(.04+.15*runF)*gaitAmp-.11*ready*strike,vec2(.84,0.)*point);
  }
  // Shoulders counter-rotate against the hip drive, and a standing person
  // turns their upper body as they look around. Gated on the limb tag rather
  // than vertex height, because a normal and its position must take the branch.
  float scan=still*(sin(phase.x*.23)*.3+sin(phase.x*.061)*.22);
  if(abs(limb)<.5||arm||abs(limb)>5.5)p.xz=hinge(p.xz,drive*mix(.13,.2,runF)*(1.-wave)+(strike-ready)*.17+scan,vec2(0.));
  // Hair locks (tag 6): tips lag gait bob and trail with speed (wind press);
  // sway grows toward the tip (hang), roots stay planted on the scalp.
  if(abs(limb)>5.5){
    float hang=clamp((1.70-p.y)*2.6,0.,1.);
    float trail=.012*speedEst*gaitAmp+.05*max(0.,sin(phase.x-1.15))*gaitAmp;
    p.z+=point*hang*trail;
    p.x+=point*hang*(.02*sin(phase.x*2.-1.3+p.z*9.)*gaitAmp+.012*sin(phase.x*.8+p.x*11.)*(1.-gaitAmp));
    p.y+=point*hang*.022*sin(phase.x*2.-1.5)*gaitAmp;
  }
  p.x+=point*(sin(phase.x-.5)*gaitAmp*.03*(1.-seat)+still*sin(phase.x*.52)*.022);
  float contactDrop=.5+.5*cos(2.*phase.x-3.14159);
  p.y+=point*(still*(sin(phase.x*1.87)*.007+.004)-gaitAmp*(1.-seat)*((.02+.03*runF)*contactDrop)-.133*bend);
  return p;
}
`
/** A networked player on foot (see src/net/remotes): posed with the same
 * instanced walker shader as the crowd, but driven by their own machine. */
export interface RemoteWalker {
  x:number; y:number; z:number; h:number
  seed:number; stride:number; speed:number; turn?:number; panic?:number; wet?:number
}

export class People {
  private falls=new CrowdFalls()
  private gunfire=new GunfireView()
  root=new T.Group()
  hero:PlayerMesh
  /** Remote players on foot, refreshed by the net layer each frame. */
  remoteWalkers:RemoteWalker[]=[]
  /** Michelle, the switchable second protagonist (GTA-style character
   * wheel): when femaleActive she carries the player state and the
   * procedural hero becomes the standing partner, and vice versa. */
  michelle:MichelleActor|null=null
  femaleActive=false
  private partnerPos={x:0,y:0,z:0,h:0}
  private partnerInit=false
  private ivo?:AthleteMesh
  meshes:T.InstancedMesh[]=[]
  private outfits=new Map<number,T.InstancedMesh>()
  private makeWalker:(slot:number,far:boolean)=>T.InstancedMesh
  private nearRadiusSq=0
  matrix=new T.Matrix4()
  lean=new T.Matrix4()
  scale=new T.Vector3()
  private armsOut=new Float32Array(8)
  private motoristTime=-1
  private motoristDt=.1
  /** Shared rain soak for people without their own wetness state
   * (officers, waiting passengers, stall staff). */
  private rainWet=0
  constructor(private m:Materials) {
    this.hero=new PlayerMesh(m)
    this.root.add(this.hero.root,this.gunfire.root)
    MichelleActor.load()
      .then(actor=>{this.michelle=actor;this.root.add(actor.group)})
      .catch(e=>console.warn('Michelle failed to load, solo hero only:',e))
    const mat=new T.MeshLambertMaterial({vertexColors:true})
    const depth=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking})
    const setup:T.Material['onBeforeCompile']=shader=>{
      shader.vertexShader=gaitShader+'\n'+shader.vertexShader
        .replace('#include <beginnormal_vertex>','#include <beginnormal_vertex>\nobjectNormal=poseWalker(objectNormal,0.);')
        .replace('#include <begin_vertex>','vWet=wet;\nvec3 transformed=poseWalker(position,1.);')
      shader.fragmentShader='varying float vWet;\n'+shader.fragmentShader
        .replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb*=(1.-.42*vWet);diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.85,.92,1.05),vWet*.55);')
    }
    mat.onBeforeCompile=depth.onBeforeCompile=setup
    this.makeWalker=(k,far)=>{
      const mesh=new T.InstancedMesh(walkerGeometry(k,m,far),mat,48)
      mesh.name=far?'Distant pedestrian':'Nearby pedestrian'
      mesh.count=0
      mesh.customDepthMaterial=depth
      mesh.frustumCulled=false
      mesh.castShadow=mesh.receiveShadow=true
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      this.meshes.push(mesh)
      this.root.add(mesh)
      return mesh
    }
    for(const far of [false,true])for(let k=0;k<baseVariants;k++)this.makeWalker(k,far)
  }
  // Keep the ordinary crowd layout and allocate uniform variants only
  // when an officer in that outfit is actually on screen.
  private walker(slot:number,far=false){
    if(slot<baseVariants)return this.meshes[slot+(far?baseVariants:0)]
    const key=slot*2+Number(far)
    let mesh=this.outfits.get(key)
    if(!mesh){
      mesh=this.makeWalker(slot,far)
      this.outfits.set(key,mesh)
    }
    return mesh
  }
  private footPosition=new T.Vector3()
  /** Off-duty crews standing on the division frontages, built once from the
   * precinct records. The world is static, so the spots are cached. */
  private musterCache:Loiter[][]|null=null
  private muster(g:Game){
    if(this.musterCache)return this.musterCache
    const out:Loiter[][]=this.musterCache=[]
    for(const [i,p] of g.city.precincts.entries()){
      const e=p.egress[0]
      // Pick the kerb side the station building actually sits on by testing
      // both shoulders rather than trusting a heading convention.
      const lat=distSq(translate(e,e.h,0,2.6),p)<distSq(translate(e,e.h,0,-2.6),p)?2.6:-2.6
      const centre=translate(e,e.h,0,lat*1.25)
      const spots:Loiter[]=[]
      for(let k=0;k<3;k++){
        const at=translate(e,e.h,(k-1)*2.3,lat*1.25+(k%2)*.6)
        spots.push({x:at.x,y:g.city.ground(at),z:at.z,h:bearing(at,centre)+(k-1)*.24,seed:i*7+k*13})
      }
      out.push(spots)
    }
    return out
  }
  /** Write one crowd instance's gait and clear any steering arm solve left in the
   * slot by a driver that occupied the same index last frame. */
  private poseInstance(mesh:T.InstancedMesh,i:number,stride:number,gait:number,seat:number,raise:number,wet=0){
    mesh.geometry.getAttribute('phase').setXYZW(i,stride,gait,seat,raise)
    ;(mesh.geometry.getAttribute('armL') as T.InstancedBufferAttribute).setXYZW(i,0,0,0,0)
    ;(mesh.geometry.getAttribute('armR') as T.InstancedBufferAttribute).setXYZW(i,0,0,0,0)
    ;(mesh.geometry.getAttribute('wet') as T.InstancedBufferAttribute).setX(i,wet)
  }
  private motorist(c:Vehicle,seed:number,g:Game,departing=false,rider?:Passenger) {
    const m=this.walker(seed,!departing&&distSq(c,g.p)>this.nearRadiusSq)
    if(m.count>=48)return
    const displaced=departing?g.access?.departing:undefined
    const a=rider??displaced
    const layout=accessLayout(c.kind)
    const p=a??translate(c,c.h,-layout.seatZ,-layout.seatX)
    const stand=rider?1-rider.seat:displaced?.weight??0
    const stature=seed>=12?1:.92+(seed%19)*.008
    const width=seed>=12?1:.93+(seed%14)*.017
    const fit=Math.min(stature,(c.model.height-layout.seatY-.124)/.93)
    const scale=mix(c.kind==='cabrio'?stature:fit,stature,stand)
    let y=mix(c.y+c.bounce+layout.seatY-.84*scale,a?g.city.ground(a):0,stand)
    const crouch=Math.sin(stand*PI)
    if(a&&stand>0){
      // Mirror the shader's thigh and shin angles to keep the shoe above the street.
      const thigh=1.515*(1-stand)+.58*crouch
      const foot=thigh-.71*(1-stand)-1.12*crouch
      const bottom=.84-.38*cos(thigh)-.394*cos(foot)+.049*sin(foot)-.133*crouch
        -Math.hypot(.06*cos(foot),.129*sin(foot))
      y=max(y,g.city.ground(a)+.006-bottom*scale)
    }
    this.matrix.makeRotationY(-(a?.h??c.h)).scale(this.scale.set(width,scale,width)).setPosition(p.x,y,p.z)
    const i=m.count++
    m.setMatrixAt(i,this.matrix)
    this.poseInstance(m,i,rider?.stride??0,rider?.walk??0,1-stand,rider?-1-crouch:crouch)
    // A passenger keeps their hands to themselves; the driver works the rim
    // with the same technique the player's rig uses, solved onto the actual wheel.
    if(rider)return
    crowdArms(c,this.motoristDt,seed,layout,width,scale,1-stand,g.time,m.geometry.userData.arm as ArmChain,this.armsOut)
    ;(m.geometry.getAttribute('armL') as T.InstancedBufferAttribute)
      .setXYZW(i,this.armsOut[0],this.armsOut[1],this.armsOut[2],this.armsOut[3])
    ;(m.geometry.getAttribute('armR') as T.InstancedBufferAttribute)
      .setXYZW(i,this.armsOut[4],this.armsOut[5],this.armsOut[6],this.armsOut[7])
  }
  private passengers(g:Game,contacts:Contacts,q:QualityControl){
    const job=g.jobs.sunline,r=job.rider
    if(r){
      this.motorist(r.car,r.seed,g,false,r)
      if(r.seat<.48)contacts.add(r.x,g.city.ground(r),r.z,r.h,.96,.77)
    }
    if(!job.ready(g)||g.heat)return
    const {curb:p,seed,h}=job.waiting
    const d=distSq(g.p,p),y=g.city.ground(p)
    if(d>sq(q.settings.peopleFar)||!q.visible(p,y+1.06,1.31,5))return
    const mesh=this.walker(seed,d>this.nearRadiusSq)
    if(mesh.count>=48)return
    const facing=h-PI*.58,scale=.92+(seed%19)*.008,w=.93+(seed%14)*.017
    this.matrix.makeRotationY(-facing).scale(this.scale.set(w,scale,w)).setPosition(p.x,y,p.z)
    const i=mesh.count++
    mesh.setMatrixAt(i,this.matrix)
    const lift=smooth(-.74,.19,sin(g.time*1.78+seed))*(.925+.075*sin(g.time*8.62))
    this.poseInstance(mesh,i,0,0,-lift,0,this.rainWet)
    contacts.add(p.x,y,p.z,facing,.96,.77)
  }
  /** Step the driver's hands before anything that renders the steering rim. */
  steer(g:Game){
    this.hero.steer(g)
  }
  /** GTA-style character switch: the player state (hero position/heading)
   * jumps to wherever the partner was left standing, and the partner
   * takes over the spot the player just vacated. */
  switchTo(female:boolean,g:Game){
    if(!this.michelle||female===this.femaleActive)return false
    const dest={...this.partnerPos}
    this.partnerPos={x:g.hero.x,y:g.hero.y,z:g.hero.z,h:g.hero.h}
    g.hero.x=dest.x;g.hero.y=dest.y;g.hero.z=dest.z;g.hero.h=dest.h
    this.femaleActive=female
    return true
  }
  private updatePartner(g:Game,contacts:Contacts,carPOV:boolean){
    const m=this.michelle
    if(!m)return
    if(!this.partnerInit){
      const p=translate(g.hero,g.hero.h,0,1.9)
      this.partnerPos={x:p.x,y:g.city.ground(p),z:p.z,h:g.hero.h}
      this.partnerInit=true
    }
    const pp=this.partnerPos
    if(this.femaleActive){
      // The procedural hero becomes the standing partner at the last
      // switch point: pin his root there with relaxed limbs (his pose()
      // ran at the player state this frame, so override it here).
      const r=this.hero.root
      r.position.set(pp.x,pp.y,pp.z)
      r.rotation.set(0,-pp.h,0)
      this.hero.body.visible=true
      this.hero.seated.out.visible=false
      this.hero.head.rotation.set(0,0,0)
      for(const q of this.hero.limbs){
        q.arm.rotation.set(0,0,0);q.fore.rotation.set(0,0,0)
        q.leg.rotation.set(0,0,0);q.shin.rotation.set(0,0,0);q.foot.rotation.set(0,0,0)
      }
      m.update(g,carPOV)
      contacts.add(pp.x,g.city.ground(pp),pp.z,pp.h,1.08,.83)
    }else{
      m.updateIdle(pp.x,pp.y,pp.z,pp.h,g.time)
      contacts.add(pp.x,g.city.ground(pp),pp.z,pp.h,1.08,.83)
    }
  }
  update(g:Game,contacts:Contacts,quality:QualityControl,outdoors=true,carPOV=false) {
    this.motoristDt=clamp(g.time-this.motoristTime,0,.1)
    this.motoristTime=g.time
    this.rainWet=clamp(this.rainWet+(g.rain>0?this.motoristDt*.045*g.rain:-this.motoristDt*.008),0,1)
    const heroWet=g.hero.wet??0
    this.hero.setWet(heroWet)
    this.m.skin.roughness=1-.45*Math.max(heroWet,this.rainWet*.8)
    // The inexpensive seated silhouette has its head and arms welded to
    // the body. Use the articulated hands for an interior camera at any tier.
    this.hero.update(g,quality.cheap&&!carPOV)
    this.updatePartner(g,contacts,carPOV)
    this.gunfire.update(this.hero,g)
    this.falls.begin()
    const rival=g.jobs.tide.rival
    if(this.ivo)this.ivo.root.visible=false
    if(rival&&outdoors){
      if(!this.ivo){
        this.ivo=new AthleteMesh(this.m,true)
        this.ivo.root.name='Ivo'
        this.root.add(this.ivo.root)
      }
      const h=rival.hero,actor=this.ivo
      actor.root.visible=distSq(h,g.hero)<sq(quality.cheap?42:84)
      if(actor.root.visible){
        actor.root.position.set(h.x,h.y,h.z)
        actor.root.rotation.y=-h.h
        for(const q of actor.limbs)q.foot.rotation.set(0,0,0)
        locomotionPose(actor,rival)
        actor.hairFlow(rival)
        actor.gesture(rival)
        for(const joint of actor.joints)joint.update()
        if(!h.swimming)contacts.add(h.x,g.city.ground(h),h.z,h.h,1.08,.83)
      }
    }
    if(!g.driving&&!g.hero.swimming&&!g.wheel.active&&(!g.access||g.access.seat<.49)){
      const spread=g.falls.active.get(g.hero)?.blend??0
      contacts.add(g.hero.x,g.city.ground(g.hero),g.hero.z,g.hero.h,1.08+spread*.5,.83+spread)
      for(const leg of this.hero.limbs){
        const foot=leg.foot.localToWorld(this.footPosition.set(0,-.084,-.05))
        const ground=g.city.ground(foot)
        const size=1-smooth(.025,.188,foot.y-ground)
        if(size>.03)contacts.add(foot.x,ground,foot.z,g.hero.h,.304*size,.514*size)
      }
    }
    this.nearRadiusSq=sq(quality.standby?24:quality.cheap?11:quality.settings.carNear*1.89)
    for(const m of this.meshes)m.count=0
    if(outdoors){
      this.passengers(g,contacts,quality)
      if(g.p.y>30&&distSq(g.p,roof)<sq(61)&&quality.visible(roof,roofY+1,28,5)){
        const round=g.hotel.round
        const beat=round?round.time/round.period:g.time/.72
        for(const [i,p] of guests.entries()){
          if(!quality.visible(p,roofY+1,1.51,2))continue
          const mesh=this.walker(p.seed,distSq(g.p,p)>this.nearRadiusSq)
          if(mesh.count>=48)continue
          const j=mesh.count++,phase=beat*PI+.41*p.seed
          const dance=i<6,twist=sin(phase)*(dance?.18:.05)
          const wave=dance?.57+.33*sin(phase*.5):smooth(.77,1,cos(phase*.29))
          const h=(.93+p.seed*.011)*(dance?1+.025*sin(phase*2):1)
          this.matrix.makeRotationY(-p.h+twist).scale(this.scale.set(1,h,1))
            .setPosition(p.x+twist*.32,roofY,p.z)
          mesh.setMatrixAt(j,this.matrix)
          this.poseInstance(mesh,j,phase,dance?.23:0,-wave,0)
          contacts.add(p.x,roofY,p.z,p.h,1.02,.87)
        }
      }
      if(distSq(g.p,host)<sq(43)&&quality.visible(host,1.26,1.47,5)){
        const mesh=this.walker(9)
        if(mesh.count<48){
          const j=mesh.count++
          const wave=g.time-g.hotel.greeted<1.8?.93+.07*sin(g.time*8):0
          this.matrix.makeRotationY(PI*.5+.087*sin(g.time)).setPosition(host.x,lobbyY,host.z)
          mesh.setMatrixAt(j,this.matrix)
          this.poseInstance(mesh,j,0,0,-wave,0)
        }
      }
      if(distSq(g.p,yard)<sq(quality.settings.peopleFar)&&quality.visible(yard,1.3,14,6)){
        for(const [k,p] of stalls.entries()){
          const mesh=this.walker(p.seed,distSq(g.p,p)>this.nearRadiusSq)
          if(mesh.count>=48)continue
          const wave=k===0&&g.time-g.pomelo.greeted<1.6||distSq(g.hero,p)<sq(5)&&sin(g.time*1.7+k)>.62
          const gesture=wave?.94+.06*sin(g.time*9):0
          const x=p.x+p.side*.19
          this.matrix.makeRotationY(p.yaw-PI).setPosition(x,.18,p.z)
          const j=mesh.count++
          mesh.setMatrixAt(j,this.matrix)
          this.poseInstance(mesh,j,0,0,-gesture,0,this.rainWet*.5)
        }
      }
      for(const c of g.autos){
        if(c.driver===null)continue
        const far=c.kind==='cabrio'?min(44,quality.settings.peopleFar):quality.settings.carNear+2
        if(distSq(c,g.p)>sq(far)||!quality.visible(c,c.y+1.13,1.81,quality.cheap?0:8))continue
        this.motorist(c,c.driver,g)
      }
      const exit=g.access?.departing
      if(exit)this.motorist(g.access!.car,exit.seed,g,true)
    }
    // Retired actors have no live crowd or dispatch entry. Keep their
    // original appearance even after a change in the wanted level.
    if(outdoors)for(const {body,uniform,variant} of g.falls.bodies.values()){
      const a=body.actor,d2=distSq(a,g.p)
      if(d2>sq(quality.settings.peopleFar)||!quality.visible(a,a.y+.5,1.86,4))continue
      const slot=uniform?uniforms[uniform]+variant:variant
      this.falls.show(body,this.walker(slot).geometry,this.root)
      const {head}=body
      contacts.add((a.x+head.x)*.5,a.y,(a.z+head.z)*.5,Math.atan2(head.x-a.x,a.z-head.z),1.11,2.17)
      // Extend the contact shadow to outstretched limbs on the ground.
      if(d2<16**2)for(const p of body.nodes){
        if(p!==head&&p.radius>.12)continue
        const floor=g.city.ground(p)
        if(p.y-floor>p.radius+.043)continue
        const size=p.radius*4.1
        contacts.add(p.x,floor,p.z,0,size,size)
      }
    }
    if(outdoors)for(const a of g.crowd.people){
      const d2=distSq(a,g.p)
      if(a.hidden!==undefined||d2>sq(quality.settings.peopleFar)||!quality.visible(a,a.y+.91,1.18,quality.cheap?0:12))continue
      const fall=g.falls.active.get(a)
      if(fall){
        this.falls.show(fall,this.meshes[a.seed%12].geometry,this.root)
        contacts.add(a.x,a.y,a.z,a.h,1.4,1.62)
        continue
      }
      const mesh=this.walker(a.seed%12,d2>this.nearRadiusSq)
      if(mesh.count>=48)continue
      const scale=.92+(a.seed%19)*.008, w=.93+(a.seed%14)*.017
      const gait=clamp(a.speed*.63,0,a.panic>0?3.2:a.act?.kind==='jog'?1.9:1.24)
      // Bedded-down pose: the whole body pitches around the hips at ground,
      // bench-seat or wall-lean height, blended by the rest stage clock —
      // settling down, resting, and getting up are one continuous motion.
      let restBlend=0,restPitch=0,restRoll=0,restSeat=0
      const ract=a.act?.kind==='rest'?a.act:undefined
      if(ract){
        const st=ract.stage??0,rt=ract.t??0
        restBlend=st===0?0:st===1?smooth(0,1,clamp(rt/1.15,0,1)):st===2?1:1-smooth(0,1,clamp(rt/(ract.dur??1.3),0,1))
        if(restBlend>0){
          if(ract.mode==='bench'){restPitch=.05*restBlend;restSeat=restBlend}
          else if(ract.mode==='wall'){restPitch=.4*restBlend;restSeat=.22*restBlend}
          else{restPitch=(a.seed%2?1.38:-1.3)*restBlend;restRoll=(a.seed%3===0?.5:0)*restBlend}
        }
      }
      if(restBlend>0&&ract){
        const hipTarget=ract.mode==='bench'?.46:ract.mode==='wall'?.2:.14
        const hipH=mix(.84*scale,hipTarget,restBlend)+.008*sin(g.time*1.6+a.seed*1.31)*restBlend
        this.matrix.makeRotationY(-a.h)
          .multiply(this.lean.makeTranslation(0,hipH,0))
          .multiply(this.lean.makeRotationX(restPitch))
          .multiply(this.lean.makeRotationZ(restRoll))
          .multiply(this.lean.makeTranslation(0,-.84*scale,0))
          .multiply(this.lean.makeScale(w,scale,w))
        this.matrix.setPosition(a.x,a.y,a.z)
      }else{
        this.matrix.makeRotationY(-a.h).scale(this.scale.set(w,scale,w)).setPosition(a.x,a.y,a.z)
        // Bank into a turn and roll with each stride, the same cue a cyclist gives.
        if(gait>.02)this.matrix.multiply(this.lean.makeRotationZ(-clamp(a.turn,-1.1,1.1)*.05-gait*.03*sin(a.stride)))
        // Forward pitch grows with speed: upright stroll to a runner's lean.
        if(a.speed>0.05)this.matrix.multiply(this.lean.makeRotationX(-(.04+.15*smooth(1.85,3.2,a.speed))*Math.min(1,a.speed*1.5)))
      }
      const i=mesh.count++
      mesh.setMatrixAt(i,this.matrix)
      // The struck victim shakes a fist at the car; the onlookers who are
      // not yet running put their hands up in shock at the scene. Everyday
      // life rides the same channels: phone to the ear, chat hand-gestures.
      let wave=0,raise=0
      if(a.outrage)wave=.58+.42*sin(g.time*7.1+a.seed)
      else if(a.stare&&a.panic<=0)raise=2.38+.32*sin(g.time*2.6+a.seed)
      else if(a.act){
        if(a.act.kind==='phone')raise=2.16+.07*sin(g.time*1.8+a.seed)
        else if(a.act.kind==='chat'&&a.act.stage===1)wave=sin(g.time*.72+a.seed*2.3)>0?.46+.4*sin(g.time*4.7+a.seed):0
      }
      if(restBlend>0&&ract){
        // A coughing fit now and then, a bench phone call: small human beats
        // through the same arm-raise channel the chat/phone acts use.
        const cough=restBlend>.9&&sin(g.time*.53+a.seed*2.1)>.965?2.28:0
        const phone=ract.mode==='bench'&&a.seed%4===0?2.16+.07*sin(g.time*1.8+a.seed):0
        this.poseInstance(mesh,i,a.stride,0,restSeat,Math.max(cough,phone),a.wet??0)
        contacts.add(a.x,a.y,a.z,a.h,mix(.96,1.1,restBlend),mix(.77,ract.mode==='lie'?2.05:.9,restBlend))
      }else{
        this.poseInstance(mesh,i,a.stride,gait,-wave,raise,a.wet??0)
        contacts.add(a.x,a.y,a.z,a.h,.96,.77)
      }
    }
    // Remote players on foot: same crowd instances, networked pose.
    for(const a of this.remoteWalkers){
      const d2=distSq(a,g.p)
      if(d2>sq(quality.settings.peopleFar)||!quality.visible(a,a.y+.91,1.18,quality.cheap?0:12))continue
      const mesh=this.walker(((a.seed%12)+12)%12,d2>this.nearRadiusSq)
      if(mesh.count>=48)continue
      const scale=.92+(a.seed%19)*.008, w=.93+(a.seed%14)*.017
      const gait=clamp(a.speed*.63,0,1.9)
      this.matrix.makeRotationY(-a.h).scale(this.scale.set(w,scale,w)).setPosition(a.x,a.y,a.z)
      if(gait>.02)this.matrix.multiply(this.lean.makeRotationZ(-clamp(a.turn??0,-1.1,1.1)*.05-gait*.03*sin(a.stride)))
      if(a.speed>0.05)this.matrix.multiply(this.lean.makeRotationX(-(.04+.15*smooth(1.85,3.2,a.speed))*min(1,a.speed*1.5)))
      const i=mesh.count++
      mesh.setMatrixAt(i,this.matrix)
      this.poseInstance(mesh,i,a.stride,gait,0,0,a.wet??0)
      contacts.add(a.x,a.y,a.z,a.h,.96,.77)
    }
    for(const unit of g.law.units){
      if(unit.car.service==='tank')continue
      const a=unit.officer,identity=unit.car.id%2
      if(!a){
        const driver=unit.car.service==='military'?uniforms.transport:uniforms.driver
        if(distSq(unit.car,g.p)<sq(quality.settings.carNear+2))this.motorist(unit.car,driver+identity,g)
        continue
      }
      if(!quality.visible(a,a.y+.91,1.18,12))continue
      const slot=identity+(unit.car.service==='military'?uniforms.military:g.heat===1?uniforms.baton:uniforms.armed)
      const fall=g.falls.active.get(a)
      if(fall){
        this.falls.show(fall,this.walker(slot).geometry,this.root)
        contacts.add(a.x,a.y,a.z,a.h,1.4,1.62)
        continue
      }
      const mesh=this.walker(slot,distSq(a,g.p)>this.nearRadiusSq)
      const warning=g.combat.warning
      const since=g.time-(a.attackEnd??-1)
      let raise=0,seat=0,gait=clamp(a.speed*.63,0,3.2),lift=0,bend=0
      if(a.cuff!==undefined){
        // Hands-on hold: chest over the suspect through the drive-in, then
        // kneeling behind the shoulder blades with both forearms working.
        gait=0
        if((a.grab??0)>0){raise=3.02+.12*sin(g.time*21);lift=-.05;seat=.42;bend=.42}
        else{raise=2.86+.05*sin(g.time*5.2);seat=.98;lift=-.29;bend=.27}
      }
      else if(warning?.officer===a)raise=warning.attack==='baton'
        ?4+.68*warning.elapsed/warning.duration:2+mix(a.intent==='watch'?.52:0,1,smooth(0,.18,warning.elapsed))
      else if(g.heat===1&&since<.32)raise=4.68+since
      else if(g.heat>=2&&since<.32)raise=3+.19*sin(PI*clamp(since/.15))-.48*smooth(.14,.32,since)
      else if(a.intent==='watch')raise=2.52
      this.matrix.makeRotationY(-a.h)
      const pitch=(.04+.15*smooth(1.85,3.2,a.speed))*Math.min(1,a.speed*1.5)
      if(bend||pitch>0.001)this.matrix.multiply(this.lean.makeRotationX(-bend-pitch))
      this.matrix.setPosition(a.x,a.y+lift,a.z)
      const i=mesh.count++
      mesh.setMatrixAt(i,this.matrix)
      this.poseInstance(mesh,i,a.stride,gait,seat,raise,this.rainWet)
      contacts.add(a.x,a.y,a.z,a.h,1.02,.81)
    }
    // The station crew. They stand in a cluster on the frontage until the
    // desk pages cars out — one cop less per unit the division has fielded,
    // whole again once the roster restocks after the incident.
    if(outdoors)for(const [i,spots] of this.muster(g).entries()){
      const station=g.city.precincts[i]
      if(distSq(g.p,station)>sq(quality.settings.peopleFar))continue
      const show=max(0,spots.length-g.law.cad.raised[i])
      if(!show||!quality.visible(spots[0],spots[0].y+1.9,8,quality.cheap?0:8))continue
      const mesh=this.walker(uniforms.baton+i%2,distSq(g.p,station)>this.nearRadiusSq)
      for(let k=0;k<show&&mesh.count<48;k++){
        const s=spots[k]
        // Everyday-life channels: the chat gesture, hands on hips, a slow
        // look around. Nobody stands perfectly still at a roll call.
        const chat=sin(g.time*.72+s.seed*2.3)>0?.46+.4*sin(g.time*4.7+s.seed):0
        const shift=smooth(.2,.8,(sin(g.time*.31+s.seed*1.7)+1)*.5)*1.9
        const j=mesh.count++
        this.matrix.makeRotationY(-s.h).setPosition(s.x,s.y,s.z)
        mesh.setMatrixAt(j,this.matrix)
        this.poseInstance(mesh,j,0,0,-chat,shift,this.rainWet)
        contacts.add(s.x,s.y,s.z,s.h,.96,.77)
      }
    }
    for(const m of this.meshes) {
      m.visible=m.count>0
      if(!m.visible)continue
      m.instanceMatrix.needsUpdate=true
      m.geometry.getAttribute('phase').needsUpdate=true
      m.geometry.getAttribute('armL').needsUpdate=true
      m.geometry.getAttribute('armR').needsUpdate=true
      m.geometry.getAttribute('wet').needsUpdate=true
    }
  }
}
