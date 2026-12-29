import * as T from 'three'
import {PI,TAU,angle,clamp,cos,max,min,mix,sin,smooth} from '../core/math'
import type {Vehicle} from '../sim/vehicle'
import type {Vault} from '../sim/vault'
import type {Limb} from './rig'
import {gripOf,handReach,steeringTilt} from './driver-pose'
import {seat} from '../sim/seat'
import {Batch,shade,tint} from './mesh'
import {FINGER_U,FINGER_W,PLAIN_U,PLAIN_W} from './skin'

/** All profiles are in millimetres around the palm control point. They share
 * topology, including the web of the thumb and the creases at each joint. */
type Pose='loose'|'curl'|'rim'|'crown'|'flat'|'horn'|'rail'|'bar'|'stroke'|'lever'|'knob'
type Digit=[number,number,number,number][]
const fingerSides=20,fingerRings=16,palmSides=20,palmRows=9
/** Anatomical fractions along a hanging finger, shared by the pose profiles,
 * the resampled rings and the crease bands painted on the skin sheet. */
const fingerFractions=[0,.13,.369,.46,.686,.774,.933,1]
const evenFractions=fingerFractions.map((_,i)=>i/(fingerFractions.length-1))
const bump=(x:number,c:number,w:number)=>{const d=(x-c)/w;return Math.exp(-d*d)}
/** Where each wrapped object's centre sits in palm space, metres, for the right
 * hand: the left hand mirrors X along with every finger path. The arm target for
 * a grip is offset back by this much so the palm lands on the object, not beside
 * it. */
export const wrapCenter={
  lever:{x:-.022,y:-.040},knob:{x:-.056,y:-.006},horn:{x:-.040,y:0},
}
const vector=(a:number[])=>new T.Vector3(a[0],a[1],a[2])

/** Smooth the eight control points of a pose profile into a tube of `rings`
 * sections, keeping the anatomical fraction of every control point so the
 * crease bands on the skin sheet land on the joints. */
function resample(path:Digit,fracs:number[],rings:number):Digit{
  const last=path.length-1,out:Digit=[]
  for(let j=0;j<rings;j++){
    const t=j/(rings-1)
    let i=0
    while(i<last-1&&fracs[i+1]<t)i++
    const f=clamp((t-fracs[i])/max(1e-5,fracs[i+1]-fracs[i]))
    const p0=path[max(0,i-1)],p1=path[i],p2=path[i+1],p3=path[min(last,i+2)]
    const cr=(a:number,b:number,c:number,d:number)=>{
      const f2=f*f,f3=f2*f
      return .5*(2*b+(-a+c)*f+(2*a-5*b+4*c-d)*f2+(-a+3*b-3*c+d)*f3)
    }
    out.push([cr(p0[0],p1[0],p2[0],p3[0]),cr(p0[1],p1[1],p2[1],p3[1]),cr(p0[2],p1[2],p2[2],p3[2]),
      max(.5,cr(p0[3],p1[3],p2[3],p3[3]))])
  }
  return out
}

function digit(b:Batch,s:number,skin:number,path:Digit,thumb=false,fracs:number[]=fingerFractions){
  const n=fingerSides,cols=n+1,base=b.count
  const vertical=new T.Vector3(0,0,1)
  const normal=new T.Vector3()
  const nail=tint(skin,0xecb8a8,.55)
  const pts=resample(path,fracs,fingerRings)
  const points=pts.map(([x,y,z])=>vector([x*s,y,z]))
  for(let j=0;j<pts.length;j++){
    const f=j/(pts.length-1)
    const tangent=points[min(j+1,points.length-1)].clone().sub(points[max(0,j-1)]).normalize()
    const across=vertical.clone().cross(tangent).normalize()
    const side=tangent.clone().cross(across)
    const p=points[j]
    // Joints swell over the knuckle and both hinges, with a slight waist either
    // side and a pinch on the flexor crease.
    const bulge=1+.046*bump(f,.465,.055)+.034*bump(f,.72,.05)+.038*bump(f,.13,.07)
    const pinch=1-.032*bump(f,.54,.03)-.028*bump(f,.78,.028)-.022*bump(f,.24,.05)
    const r=pts[j][3]*bulge*pinch
    const crease=1-.075*bump(f,.515,.026)-.06*bump(f,.775,.024)-.04*bump(f,.11,.028)
    const ridge=bump(f,.13,.065)+bump(f,.465,.06)+bump(f,.72,.05)
    for(let k=0;k<cols;k++){
      const theta=k/n*TAU,a=cos(theta),c=sin(theta)
      normal.copy(across).multiplyScalar(a).addScaledVector(side,c)
      const edge=j===pts.length-1?1:j===0?-.21:0
      const dir=normal.clone().addScaledVector(tangent,edge).normalize()
      // Side facing away from the palm: the nail grows on the dorsal tip.
      const backness=thumb?-c:a*s
      const dors=max(0,backness),palm=max(0,-backness)
      // Rounded back of the finger, flatter pad underneath.
      const rr=r*(1-.062*palm)*(1+.032*dors*ridge)+.26*(dors>.45?smooth(.78,.87,f)*(1-smooth(.975,1,f)):0)
      const lit=clamp((.952+.056*backness)*crease*(1+.03*dors*ridge),.78,1.06)
      const nailMix=dors>.45?smooth(.78,.87,f)*(1-smooth(.975,1,f)):0
      const colour=shade(skin,lit)
      b.vertex((p.x+normal.x*rr)*.001,(p.y+normal.y*rr)*.001,(p.z+normal.z*rr)*.001,
        dir.x,dir.y,dir.z,nailMix>0?tint(colour,nail,.72*nailMix):colour,
        FINGER_U+k/n*FINGER_W,1-f)
      if(j&&k<n){
        const i=base+j*cols+k
        b.idx.push(i-cols,i+1-cols,i+1,i-cols,i+1,i)
      }
    }
  }
  const last=base+(pts.length-1)*cols
  for(let k=1;k<n-1;k++)b.idx.push(base,base+k+1,base+k,last,last+k,last+k+1)
}

/** Girth down a hanging finger: relaxed tips keep more of the palm's flesh
 * than a gripping hand, which is squeezed flat where it hooks the object. */
const hang=(i:number,k:number)=>k*(1-(i-1.5)*.019)

function fingers(b:Batch,s:number,skin:number,pose:Pose){
  const rim=pose==='rim',flat=pose==='flat',horn=pose==='horn',rail=pose==='rail',closed=pose==='curl'
  const bar=pose==='bar',lever=pose==='lever',knob=pose==='knob',drape=pose==='crown'
  const lengths=[70,77,71,55],widths=[10.1,10.5,9.9,8.8]
  for(let i=0;i<4;i++){
    const z=(i-1.5)*(horn?20.9:drape?21.9:20.7),t=(i-1.5)/1.5
    const length=lengths[i],r=widths[i]
    const arc=pose==='stroke'?.048:closed?2.76:1.02+i*.157
    let path:Digit
    if(rim){
      // Four fingertips hook over the far side, the thumb opposes them
      // from the driver's side. The rim itself has a 21–23 mm section, so each
      // finger's centreline rides the circle concentric with it at exactly one
      // girth out — the pad presses on the band instead of floating off it — and
      // the arc is swept by that finger's own length. Four identical chains read
      // as one slab laid across the wheel; a long finger that comes round past the
      // short ones is what makes a grip legible.
      const tube=21.5,bulk=[.86,.82,.76,.68][i],girth=r*bulk
      // Arc-length parameterised: a finger can only curl as far along the band's
      // section as it is long, which is what separates the four tips instead of
      // laying four identical hooks at the same clock angle.
      const sweep=length/(tube+girth)
      path=[]
      for(let j=0;j<8;j++){
        const u=j/7,g=girth*mix(1.06,.74,u)*(j===7?.45:1)
        const th=.16-u*sweep,shell=tube+g
        path.push([shell*cos(th),shell*sin(th),z*(.97+u*.03),g])
      }
    }else if(drape){
      // Nothing to hold. The palm lies across the crown and the fingers hang
      // over the far face under their own weight: the same chain length as the
      // wrap, most of it spent going down rather than curling back under, and
      // the tips left open instead of hooking round the section.
      path=[[30,4,z,r*1.06],[31,-11,z*1.004,r*hang(i,.95)],
        [27,-23,z*1.008,r*.87],[19,-34,z*1.012,r*.82],
        [8,-42,z*1.015,r*.78],[-4,-47,z*1.012,r*.73],
        [-14,-49,z*1.008,r*.62],[-19,-50,z*1.004,r*.28]]
    }else{
      path=[]
      let x=horn?-26:closed?9:0,y=-15+(i===3?5:0),last=0
      const ext=flat?14:horn?13:rail||bar?3:pose==='stroke'?1.75:closed?-1:5
      for(const [portion,alpha,radius] of [
        [0,0,1.17],[.13,.1,1.06],[.369,.187,.91],[.46,.36,1],[.686,.68,.87],[.774,.87,.89],[.933,1,.77],[1,1,.31]
      ]){
        const advance=portion-last
        last=portion
        if(bar){
          // Tighter than the vault rail. Follow the front and underside
          // of the grip rather than stretching the hand over the brake.
          const theta=.195+portion*length*.0329
          const shell=24.6+radius*r
          x=-63+shell*cos(theta)
          y=-shell*sin(theta)
        }else if(rail){
          // Curl around the 45 mm round bar, keeping all four pads in contact.
          const theta=.205+portion*length*.0176
          const shell=46.2+radius*r
          x=-85+shell*cos(theta)
          y=-shell*sin(theta)
        }else if(lever||knob){
          // Wrap the handle: a small stalk lever or the ball of the gear knob.
          // The first knuckles ride the ramp in to the surface, then each
          // finger follows the arc of the bar or ball at its own radius.
          const cx=lever?-22:-56,cy=lever?-40:-6
          const shell=(lever?13:30)+radius*r+(lever?18:21)*(1-smooth(0,.42,portion))
          const theta=(lever?-.72:.142)+portion*length*(lever?.0395:.0215)
          x=cx+shell*cos(theta)
          y=cy-shell*sin(theta)
        }else if(flat){
          x=-40+radius*r+4*(1-smooth(0,.39,portion))
          y-=length*advance
        }else if(horn){
          // Relaxed hand laid over the boss: the knuckles start at the palm
          // face and each finger arcs out with its tip curling back toward
          // the palm, the way a real hand spans a horn pad instead of
          // pressing a flat board.
          const bend=.34+i*.07
          x-=length*advance*sin(alpha*bend)
          y-=length*advance*cos(alpha*bend)
        }else{
          x-=length*advance*sin(alpha*arc)
          y-=length*advance*cos(alpha*arc)
        }
        path.push([x,y,z+ext*t*portion,radius*r])
      }
    }
    digit(b,s,skin,path,false,rim||drape?evenFractions:fingerFractions)
  }
  const thumb:Digit=drape?[[8,43,-16,17],[-2,36,-22,15],[-12,29,-28,13],
      [-22,20,-33,12],[-29,10,-36,11],[-33,1,-35,11],[-35,-6,-32,10],[-35,-9,-30,4]]:
    rim?[[8,43,-19,15],[-3,36,-26,13],[-13,30,-32,12],
    [-24,22,-35,11],[-29,12,-33,10],[-28,4,-29,10],[-27,-3,-25,9],[-21,-4,-24,4]]:
    lever?[[-4,35,-20,17],[-10,28,-31,16],[-17,20,-36,14],[-25,9,-39,13],
      [-31,-6,-40,12],[-36,-19,-38,11],[-39,-29,-33,10],[-40,-34,-28,4]]:
    knob?[[-4,35,-20,17],[-34,24,-25,15],[-55,29,-26,14],[-75,24,-24,13],
      [-89,10,-20,12],[-94,-6,-15,11],[-90,-21,-11,9],[-82,-26,-9,4]]:
    bar?[[-18,35,-23,17],[-26,26,-35,15],[-39,29,-43,13],[-55,36,-45,13],
      [-68,35,-42,11],[-79,31,-37,11],[-87,24,-34,10],[-89,19,-31,3]]:
    horn?[[-2,34,-22,17],[-12,27,-36,15],[-24,19,-50,13],[-34,10,-60,12],
      [-41,0,-66,11],[-45,-10,-68,10],[-46,-18,-66,9],[-46,-22,-62,4]]:
    flat||rail?[[-18,36,-23,17],[-21,28,-36,15],[-23,22,-45,13],[-24,15,-56,13],
      [-25,7,-64,11],[-26,1,-67,11],[-27,-6,-69,10],[-27,-10,-70,3]]:
    closed?[[-4,36,-20,17],[-10,26,-31,15],[-16,12,-40,14],[-23,-2,-39,13],
      [-27,-11,-34,12],[-30,-16,-29,11],[-33,-21,-16,9],[-33,-22,-13,4]]:
    [[-4,35,-21,17],[-8,25,-34,16],[-13,14,-42,14],[-17,4,-48,13],
      [-21,-9,-52,12],[-23,-16,-52,11],[-24,-23,-51,9],[-24,-27,-51,3]]
  digit(b,s,skin,thumb,true)
}

function form(s:number,skin:number,pose:Pose){
  const b=new Batch(),rim=pose==='rim',flat=pose==='flat'||pose==='rail'||pose==='bar',drape=pose==='crown'
  const shift=flat?-.019:rim?.0315:pose==='horn'?-.020:pose==='curl'?.009:pose==='knob'?.012:pose==='lever'?.006:drape?.0285:0
  b.loft([
    [-.024,.012,.034,s*shift],[-.017,.016,.042,s*shift],
    [-.006,rim?.014:.02,.044,s*shift],[.016,rim?.015:.022,.043,s*shift*.95,-.002],
    [.032,.021,.04,s*shift*.68,-.003],[.044,.022,.037,s*shift*.33,-.004],
    [.055,.0235,.0345,0,-.003],[.07,.024,.0312,0,-.0015],[.084,.0247,.0298,0,-.0011]
  ],skin,palmSides,.93)
  for(let i=0;i<b.count;i++){
    const k=i*3
    const warmth=.935+.057*b.norm[k]*s+.046*sin(b.pos[k+2]*310)*smooth(.019,-.019,b.pos[k+1])
    b.col[k]*=warmth;b.col[k+1]*=warmth;b.col[k+2]*=warmth
    // Palm maps onto the plain strip of the skin sheet.
    const q=i*2
    b.uv[q]=PLAIN_U+b.uv[q]*PLAIN_W
    b.uv[q+1]=.004+b.uv[q+1]*.992
  }
  const palm=b.count
  fingers(b,s,skin,pose)
  // Bend the palm's flesh round the section it lies on. A drape only covers the
  // crown of the rim, so the palm curves about two thirds as hard as a wrap. The
  // fingers ride their own arc, so cupping stops at the knuckles.
  const hug=rim?1:drape?.66:0
  if(hug)for(let j=0;j<palm*3;j+=3){
    b.pos[j]-=s*b.pos[j+2]**2/.215*smooth(.055,.01,b.pos[j+1])*hug
  }
  return b
}

const basis=new T.Matrix4(),turn=new T.Quaternion(),hinge=new T.Quaternion()
const owner=new T.Quaternion(),identity=new T.Quaternion(),twist=new T.Quaternion()
const axis=new T.Vector3(0,1,0)
const x=new T.Vector3(),y=new T.Vector3(),z=new T.Vector3()
const p=new T.Vector3(),n=new T.Vector3()

/** The palm shares a draw with its forearm. Move just the final section of
 * that buffer, fading the wrist twist to zero at the watch. */
export class Hand {
  readonly start:number
  readonly length:number
  readonly fingers:number
  private forms:Record<Pose,{pos:Float32Array;norm:Float32Array}>
  private position!:T.BufferAttribute
  private normal!:T.BufferAttribute
  private last=new T.Quaternion()
  private pose:Pose='loose'
  private weight=0
  constructor(b:Batch,side:number,skin:number){
    const loose=form(side,skin,'loose')
    const build=(pose:Pose)=>{
      const source=pose==='loose'?loose:form(side,skin,pose)
      return {pos:Float32Array.from(source.pos),norm:Float32Array.from(source.norm)}
    }
    this.forms={loose:build('loose'),curl:build('curl'),rim:build('rim'),crown:build('crown'),flat:build('flat'),horn:build('horn'),rail:build('rail'),bar:build('bar'),stroke:build('stroke'),lever:build('lever'),knob:build('knob')}
    this.start=b.count
    this.length=loose.count
    this.fingers=this.start+palmRows*(palmSides+1)
    for(let i=0;i<this.length;i++){
      const j=i*3
      b.vertex(loose.pos[j],loose.pos[j+1]-.318,loose.pos[j+2],
        loose.norm[j],loose.norm[j+1],loose.norm[j+2],new T.Color().fromArray(loose.col,j),
        loose.uv[i*2],loose.uv[i*2+1])
    }
    for(const i of loose.idx)b.idx.push(i+this.start)
  }
  bind(fore:T.Group){
    const geo=(fore.children[0] as T.Mesh).geometry
    this.position=geo.getAttribute('position') as T.BufferAttribute
    this.normal=geo.getAttribute('normal') as T.BufferAttribute
    this.position.setUsage(T.DynamicDrawUsage)
    this.normal.setUsage(T.DynamicDrawUsage)
    geo.boundingSphere=new T.Sphere(new T.Vector3(0,-.191,0),.257)
  }
  private set(pose:Pose,weight:number,orient=identity){
    const w=clamp(weight)
    if(this.pose===pose&&Math.abs(this.weight-w)<.001&&1-Math.abs(this.last.dot(orient))<1e-7)return
    this.last.copy(orient);this.weight=w;this.pose=pose
    const a=this.forms.loose,b=this.forms[pose]
    let twist=-1
    for(let i=0;i<this.length;i++){
      const j=i*3
      const px=mix(a.pos[j],b.pos[j],w),py=mix(a.pos[j+1],b.pos[j+1],w),pz=mix(a.pos[j+2],b.pos[j+2],w)
      const nx=mix(a.norm[j],b.norm[j],w),ny=mix(a.norm[j+1],b.norm[j+1],w),nz=mix(a.norm[j+2],b.norm[j+2],w)
      // Rotate each cross section as one unit to preserve wrist volume at
      // large bend angles. The centreline still follows the shorter arc.
      const t=this.start+i>=this.fingers?1:smooth(.083,.028,py)
      if(t!==twist){
        twist=t
        hinge.copy(identity).slerp(orient,t)
      }
      p.set(px,0,pz).applyQuaternion(hinge)
      n.set(0,py,0).applyQuaternion(orient)
      this.position.setXYZ(this.start+i,p.x+n.x*t,p.y+mix(py,n.y,t)-.318,p.z+n.z*t)
      n.set(nx,ny,nz).applyQuaternion(hinge).normalize()
      this.normal.setXYZ(this.start+i,n.x,n.y,n.z)
    }
    for(const attr of [this.position,this.normal]){
      attr.clearUpdateRanges()
      attr.addUpdateRange(this.start*3,this.length*3)
      attr.needsUpdate=true
    }
  }
  relax(curl=0){this.set(curl>.01?'curl':'loose',curl)}
  swim(){this.set('stroke',1)}
  private orient(q:Limb,body:T.Group,pose:Pose,w:number){
    // X points out from the back of the right hand, Y toward the wrist.
    // Convert the supplied actor-space frame to the forearm's coordinates.
    if(w===0){this.relax();return}
    z.crossVectors(x,y)
    owner.copy(body.quaternion).multiply(q.arm.quaternion).multiply(q.fore.quaternion).invert()
    turn.setFromRotationMatrix(basis.makeBasis(x,y,z)).premultiply(owner).normalize()
    // The two-bone solver sets the bend but leaves roll unconstrained.
    // Split pronation from wrist flexion. Choose a continuous branch on each
    // side of the wheel, even when the roll passes through a half-turn.
    const rest=pose==='rim'?q.s*1.28:pose==='crown'?q.s*.22:0
    const roll=rest+angle(2*Math.atan2(turn.y,turn.w)-rest)
    q.fore.quaternion.multiply(twist.setFromAxisAngle(axis,w*roll))
    turn.premultiply(twist.setFromAxisAngle(axis,-roll)).slerp(identity,1-w)
    this.set(pose,w,turn)
  }
  plant(q:Limb,body:T.Group,v:Vault){
    const t=v.phase,w=smooth(.055,.32,t)*(1-smooth(.614,.857,t))
    const bar=v.ledge.style==='bars'
    let heading=0
    if(bar){
      const across=v.ledge.w<v.ledge.d
      const normal=across?(v.end.x>v.start.x?PI*.5:-PI*.5):(v.end.z>v.start.z?PI:0)
      heading=v.heading-normal
    }
    x.set(0,q.s,0);y.set(sin(heading),0,cos(heading))
    this.orient(q,body,bar?'rail':'flat',w)
  }
  tap(q:Limb,body:T.Group,w:number){
    x.set(0,q.s,0)
    y.set(0,0,1)
    this.orient(q,body,'flat',w)
  }
  /** Lay the palm on a surface. `bx,by,bz` is the outward normal of the back of
   * the hand (for the right hand; mirror with the side as in plant) and
   * `ux,uy,uz` runs from the fingertips back toward the wrist, both actor-space. */
  contact(q:Limb,body:T.Group,pose:'flat'|'curl'|'loose',w:number,
    bx:number,by:number,bz:number,ux:number,uy:number,uz:number){
    x.set(bx,by,bz)
    y.set(ux,uy,uz)
    this.orient(q,body,pose,w)
  }
  handlebar(q:Limb,body:T.Group,turn:number,w=1){
    x.set(0,q.s,0)
    y.set(-sin(turn),0,cos(turn))
    this.orient(q,body,'bar',w)
  }
  wheel(q:Limb,body:T.Group,c:Vehicle,w=1){
    // The left hand works the seating hardware; the right hand crosses to the
    // horn pad or the shifter and back whenever either calls for it.
    const r=handReach(q.s,c)
    const grip=r?r.weight:0
    // The technique module owns where each hand holds and how hard the fingers
    // are closed on it. The arm solver reads the same record, so a hand cannot
    // be drawn at a clock angle the arm was never aimed at.
    const g=gripOf(q.s),drape=g.crown
    // Only the column's rake is wanted here. Reading it directly avoids the object
    // rimPose would have to hand back twice a frame, in the middle of the pose path.
    const tilt=steeringTilt(c.kind)+seat.tilt
    // A wrap mirrors between the two sides of the rim; a drape lies palm-down on
    // the crown, so the back of either hand faces out along the radius.
    x.set(cos(g.theta),sin(g.theta)*cos(tilt),sin(g.theta)*sin(tilt)).multiplyScalar(drape?1:q.s)
    y.set(0,-sin(tilt),cos(tilt))
    const hold=w*g.weight
    if(!r||grip<=0){this.orient(q,body,drape?'crown':'rim',hold);return}
    // Fingers let go of the rim, the arm travels, then they close on the grip.
    const open=hold*(1-smooth(0,.3,grip)),close=hold*smooth(.72,1,grip)
    if(open>=close){this.orient(q,body,drape?'crown':'rim',open);return}
    // The fingers spread along the wrapped bar, which is the hand's local Z;
    // local Y runs back up the forearm toward the shoulder.
    y.set(r.ux,r.uy,r.uz)
    z.set(r.bx,r.by,r.bz)
    x.crossVectors(y,z)
    if(x.lengthSq()<1e-8)x.set(0,q.s,0)
    x.normalize()
    this.orient(q,body,r.pose,close)
  }
}
