import * as T from 'three'
import {abs,angle,clamp,cos,damp,hypot,max,min,PI,sign,sin,sqrt,smooth,TAU} from '../core/math'
import type {Vehicle} from '../sim/vehicle'
import {accessLayout} from '../sim/access'
import {seat} from '../sim/seat'
import {rimLock,rimPointAt,seatAnchor} from './driver-pose'
import {gearGate,knobAt} from './shifter'

type Layout=ReturnType<typeof accessLayout>

/**
 * The arm chain the crowd shader turns, measured off the standing mesh
 * `walkerGeometry` builds. The forearm swings about (`EL_Y`,`EL_Z`), the whole arm
 * about (`SH_Y`,0), and both yaw about the vertical through `x=YAW_X` on each side.
 * `palmY`/`palmZ` are where that chain ends at rest and `u` is how far the palm sits
 * outside the yaw axis, which the yaw has to carry round with it rather than aim
 * through the axis.
 */
export interface ArmChain{palmY:number;palmZ:number;u:number}
const YAW_X=.19,SH_Y=1.39,EL_Y=1.107,EL_Z=.031
const L1=hypot(SH_Y-EL_Y,EL_Z),G1=Math.atan2(-EL_Z,SH_Y-EL_Y)
const sq=(n:number)=>n*n
const ease=(t:number)=>t*t*(3-2*t)

/** Eight floats per instance: shoulder pitch, shoulder yaw, elbow pitch and the
 * blend weight, left hand then right. A zero weight leaves the shader's canned
 * seated pose alone, so every other crowd role is untouched by the solver. */
export const armsPerWalker=8

/**
 * Aim one crowd arm at a point in the figure's own space and hand back the three
 * hinge angles the shader turns. Solved against the mesh's rest chain instead of
 * tuned by eye, so the palm lands on the rim rather than wherever a fixed pose
 * happens to leave it. A point past the arm's reach walks the arm toward it.
 */
export function crowdArm(s:number,ch:ArmChain,x:number,y:number,z:number,out:Float32Array,o:number){
  const u=s*ch.u
  const L2=hypot(EL_Y-ch.palmY,ch.palmZ-EL_Z)
  const G2=Math.atan2(EL_Z-ch.palmZ,EL_Y-ch.palmY)
  const ax=x-YAW_X*s,az=z,ay=SH_Y-y,run=hypot(ax,az)
  // The palm's height inside the working plane follows from the horizontal run,
  // because the chain ends `u` off the axis the whole arm turns about.
  let hz=-sqrt(max(0,sq(run)-sq(u))),down=ay,d=hypot(ay,hz)
  const hi=L1+L2-.012,lo=abs(L1-L2)+.02
  if(d>hi||d<lo){
    const k=(d>hi?hi:lo)/d
    down*=k;hz*=k;d*=k
  }
  // Yaw the rest offset onto the line to the target, then fold the two links in that
  // plane with the elbow hung below the wrist, which is how an arm sits.
  out[o]=Math.atan2(-hz,down)-Math.acos(clamp((sq(L1)+sq(d)-sq(L2))/(2*L1*d),-1,1))-G1
  out[o+1]=Math.atan2(hz,u)-Math.atan2(az,ax)
  const psi=Math.atan2(-hz,down)-Math.acos(clamp((sq(L1)+sq(d)-sq(L2))/(2*L1*d),-1,1))
  out[o+2]=Math.atan2(-hz-L1*sin(psi),down-L1*cos(psi))-out[o]-G2
  return out
}

/**
 * One hand's place on the rim. Follows the player's track in steering.ts: a hand
 * holds a rim-local point so it rides the rim between grips, lets go once the rack
 * has dragged it past what the arm can hold, and travels an arc back.
 */
interface Track{
  local:number;theta:number;
  from:number;to:number;span:number;dir:number;t:number;dur:number;air:boolean;
}

/** How the rest of the street drives. Nothing as deliberate as the player's
 * technique selector: the spread and where the idle hand goes are habits the driver
 * is born with, and the rack does the rest. */
interface Helm{
  spread:number;rest:number;
  prev:number;pair:number;air:number;calm:number;lone:number;pick:number;seen:number;
  wind:number;hand:[Track,Track];
}
const rigs=new Map<Vehicle,Helm>()
const anchor=new T.Vector3(),rim=new T.Vector3(),rest=new T.Vector3(),point=new T.Vector3()
const gate={x:0,z:0},knob={x:0,y:0,z:0,rx:0,rz:0}

/** Radians the rim may carry a hand from its post before it has to let go. Tighter
 * than the player's, because these arms are seen from outside through glass. */
const limit=1.02,crossAt=.78
/** Where the technique turns over, as a share of this car's own rack. The traffic AI
 * only winds a third of the way to lock, so most of the street never crosses over. */
const inchAt=.3,inchLeave=.22
const hopRate=.3,hopMin=.38,hopMax=.9
/** Half a turn: the difference between holding your own side and crossing over. */
const swap=PI

const homeOf=(h:Helm,i:number)=>(i===0?PI-h.spread:h.spread)+h.pair
const track=(i:number,helm:number):Track=>{
  const b=i===0?PI:0
  return {local:b-helm,theta:b,from:b,to:b,span:0,dir:0,t:0,dur:.2,air:false}
}

/** The short way round the dial, or the long way when a crossing has to keep up with
 * the rim instead of unwinding straight back through it. */
function route(from:number,to:number,dir:number){
  const s=angle(to-from)
  return !dir||s===0||sign(s)===dir?s:s+dir*TAU
}

function reset(h:Helm,c:Vehicle){
  h.hand[0]=track(0,c.helm);h.hand[1]=track(1,c.helm)
  h.prev=c.helm;h.pair=0;h.air=0;h.calm=0;h.lone=0;h.pick=0;h.wind=0
}

function hop(h:Helm,i:number,to:number,dir:number,delay=0){
  const t=h.hand[i]
  if(t.air)return
  t.from=t.theta;t.to=to;t.dir=dir
  t.span=route(t.from,t.to,dir)
  t.dur=clamp(abs(t.span)*hopRate,hopMin,hopMax)
  // The beat between the two hands leaving is seconds, not a share of the partner's
  // arc, or a slow crossing drags the waiting arm across the dial.
  t.t=-min(delay*t.dur,.16)
  h.air++
}

/** Ride the rim, then decide. Both hands are placed before either commits, so a hop
 * always starts from the grip the frame is actually showing. */
function step(h:Helm,c:Vehicle,dt:number){
  const helm=c.helm
  const rate=clamp((helm-h.prev)/max(dt,1e-4),-14,14)
  h.prev=helm
  const demand=abs(helm)/rimLock(c.kind)
  const dir=sign(helm)||1
  // Hand technique belongs to low speed. On a highway the rim barely moves.
  const low=smooth(15,7,abs(c.speed))
  let open=0
  for(let i=0;i<2;i++){
    const t=h.hand[i]
    if(t.air){
      t.t+=dt/max(t.dur,.02)
      if(t.t<0){
        // Waiting a beat is not being in the air. The hand is still gripped, so it
        // rides the rim and the arc it is about to fly is re-aimed from where it has
        // got to rather than from where the move was called.
        t.theta=t.local+helm
        t.from=t.theta
        t.span=route(t.from,t.to,t.dir)
      }else if(t.t>=1){
        t.t=0;t.air=false;h.air--
        t.theta=t.to
        t.local=angle(t.theta-helm)
      }else{
        t.theta=t.from+t.span*ease(t.t)
        open=max(open,sin(PI*clamp(t.t))*min(1,abs(t.span)/1.5))
      }
    }else t.theta=t.local+helm
  }
  // Effort on the rim, signed for the way the front end is pointed. The shoulders
  // wind into the corner a beat behind the grip, which is what the instance turns.
  const want=clamp(-dir*(demand*.5+clamp(abs(rate)/2.4,0,1)*.5)*(low*.7+.3),-1,1)
  h.wind=abs(want)>abs(h.wind)?damp(h.wind,want,7.2,dt):damp(h.wind,want,3.4,dt)
  // A hand leaves the rim only once the car has settled into its stride, and goes
  // straight back the moment the rack is worked again.
  const straight=demand<.1&&abs(rate)<.06&&abs(c.speed)>1.2&&open===0
  h.calm=straight?h.calm+dt:0
  const lone=h.rest>0&&h.calm>(h.rest===1?2.4:1.1)?1:0
  h.lone=damp(h.lone,lone,3.2,dt)
  if(h.air)return open
  const strain=[0,1].map(i=>abs(angle(h.hand[i].theta-homeOf(h,i))))
  const i=strain[0]>=strain[1]?0:1,away=angle(h.hand[i].theta-homeOf(h,i))
  // Nothing happens until the wheel is a third of the way to lock, and the gate drops
  // once the technique is running so a rim held on the boundary cannot stutter.
  if(demand>(h.pair?inchLeave:inchAt)&&low>.3&&abs(away)>crossAt){
    // Hand over hand: both posts advance half a turn together so the pair stays
    // diametric, and the partner leaves a beat later so one arm is still pulling.
    h.pair=angle(h.pair+swap*dir)
    hop(h,i,homeOf(h,i),sign(away))
    hop(h,1-i,homeOf(h,1-i),sign(away),.42)
  }else if(abs(away)>limit)hop(h,i,homeOf(h,i),0)
  else if(demand<.07&&abs(h.pair)>.2){
    // Only once the rim is back near centre do the hands walk home. That is the one
    // moment a driver squares the wheel up.
    const back=-sign(h.pair)
    h.pair=0
    hop(h,0,homeOf(h,0),back)
    hop(h,1,homeOf(h,1),back,.42)
  }
  return open
}

/** Where one hand sits this frame, in the walker's own space. */
function handLocal(h:Helm,c:Vehicle,i:number,l:Layout,width:number,rise:number,open:number){
  // The rim mesh of every car is positioned from the live seat setup in
  // cars.ts, so the NPC hands have to use that same seat rather than rest.
  const t=h.hand[i],at=seatAnchor(c.kind,l,seat,anchor)
  rimPointAt(c.kind,t.theta,t.air&&t.t>0?open*.02:0,l,seat,rim)
  point.x=at.x+rim.x;point.y=at.y+rim.y;point.z=at.z+rim.z
  // The idle hand slides off the rim onto the shifter or its own lap in the same beat
  // the grip ramps. Nobody snaps a wrist across the cabin.
  if(i===1&&h.lone>.002){
    if(h.rest===1){
      gearGate(c.gear,c.speed<-.1,gate)
      knobAt(c.kind,gate.x,gate.z,knob)
      rest.x=knob.x;rest.y=knob.y;rest.z=knob.z
    }else{rest.x=at.x+.135;rest.y=at.y+.055;rest.z=at.z-.2}
    const w=smooth(0,.8,h.lone)
    point.x+=(rest.x-point.x)*w;point.y+=(rest.y-point.y)*w;point.z+=(rest.z-point.z)*w
  }
  // Body space to instance space: the walker is planted by hip height, so the rim has
  // to come back through the same seat anchor it was measured from.
  point.x=(l.seatX+point.x)/width
  point.y=(.84*rise-l.seatY+point.y)/rise
  point.z=(-l.seatZ+point.z)/width
  return point
}

/**
 * Step a driver behind the wheel of a car the player is not in, and write the arm aim
 * the crowd shader needs. `seated` drops the hands back into the canned pose as the
 * driver climbs out. The return value is how hard the rim is being wound, so the
 * torso can lean into the same sweep the hands are holding.
 */
export function crowdArms(
  c:Vehicle,dt:number,seed:number,l:Layout,width:number,rise:number,seated:number,
  time:number,chain:ArmChain,out:Float32Array,
){
  let h=rigs.get(c)
  if(!h){
    h={
      // A third of the street holds the rim high and a couple in five drive with one
      // hand off once they are up to speed.
      spread:seed%3===1?.5:seed%3===2?.26:0,
      rest:seed%5===2?1:seed%5===3?2:0,
      prev:c.helm,pair:0,air:0,calm:0,lone:0,pick:0,seen:time,wind:0,
      hand:[track(0,c.helm),track(1,c.helm)],
    }
    rigs.set(c,h)
    // Traffic is recycled constantly, so drop whoever left the draw distance.
    if(rigs.size>64)for(const [car,past] of rigs)if(past.seen<time-2)rigs.delete(car)
  }
  const span=clamp(dt,0,.1)
  // A rig that has been off screen, or has arrived with the rack nowhere near where it
  // last stood, gets its hands back rather than sweeping them across the dial.
  if(time-h.seen>.5||abs(angle(h.prev-c.helm))>rimLock(c.kind))reset(h,c)
  h.seen=time
  const open=step(h,c,span)??0
  h.pick=min(1,h.pick+span*5)
  const hold=clamp(seated,0,1)*h.pick
  for(const i of [0,1]){
    const at=handLocal(h,c,i,l,width,rise,open)
    crowdArm(i?1:-1,chain,at.x,at.y,at.z,out,i*4)
    out[i*4+3]=hold
  }
  return h.wind
}
