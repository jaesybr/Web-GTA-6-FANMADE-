import {abs,angle,clamp,damp,max,min,PI,sign,sin,smooth,TAU} from '../core/math'
import type {CarKind,Vehicle} from '../sim/vehicle'
import {grips,helmState,hornReach,reach,reachArc,restReach,rimLock,shiftReach,steeringAngle} from './driver-pose'
import type {SteerStyle} from './driver-pose'
import {gearGate,knobAt,aimKnobAt} from './shifter'

/**
 * How a driver's hands work a rim through an angle.
 *
 * A hand holds a rim-local point, so its spatial clock angle is that point plus
 * however far the wheel has wound. Left alone that carries the arm round the dial
 * like a clock hand, which is what the old pose did. Instead each hand keeps an
 * anchor: the clock angle it is content to sit at. When the rim has dragged it too
 * far from that anchor it lets go, travels an arc and closes again.
 *
 * The arc is the technique. Returning to the same anchor is a shuffle — the hands
 * stay on their own side and the driver inches the wheel round. Advancing the
 * anchor by half a turn puts a hand on the far side of the rim, which is
 * hand-over-hand: both ends of the pair flip together so the hands stay opposite,
 * staggered in time so one crosses while the other is still pulling.
 */
interface Track{
  /** Rim-local angle while attached, so the hand rides the rim between grips. */
  local:number;
  theta:number;
  /** 0 attached, 1 travelling. A negative clock is a partner's lead-in. */
  phase:number;
  /** The far end of the arc, kept so a partner waiting its turn can re-aim at it. */
  to:number;dir:number;
  t:number;from:number;span:number;dur:number;
  /** The anchor this hand was last aimed at, held while it is committed to a move. */
  aim:number;
}
const track:Track[]=[
  {local:PI,theta:PI,phase:0,t:0,from:PI,to:PI,span:0,dur:.2,dir:1,aim:PI},
  {local:0,theta:0,phase:0,t:0,from:0,to:0,span:0,dur:.2,dir:1,aim:0},
]
/**
 * Radians a hand may be dragged from its anchor before it has to let go. This is a
 * property of the arm and of how the hand is holding, not of the car's rack, so it
 * stays in radians while the choice of technique below is measured in rack.
 */
const limit={hold:1.15,inch:.95,single:1.3,cross:.75}
/**
 * The most drift a hand may accumulate while its partner owns the slot. Past this the
 * waiting arm is no longer inching, it is being towed: the rim carries it up into the
 * quadrant the driver looks through, and in a cockpit view the forearm fills the road.
 * Measured against the crown, which is ninety degrees from either nine-or-three anchor.
 */
const hard=1.0
/**
 * How far the rim has to be wound, as a share of this car's own lock, before a
 * shuffle stops paying and the hands have to advance. Nothing happens at all until
 * the wheel is a third of the way to lock — a lane change is two hands turning with
 * the rim, not a technique. Trading sides is saved for the part of the dial where an
 * arm genuinely cannot hold on any further, and a fast sweep only discounts that
 * number, it never replaces it: nobody crosses over through twenty degrees of rim.
 * Both gates drop back a little once the technique is running, so a wheel held on
 * the boundary cannot stutter between styles.
 */
const inchAt=.3,crossAt=.5,inchLeave=.22,crossLeave=.38
/**
 * Travel time per radian, with a floor and a ceiling. A hand crossing half the dial
 * takes about as long as it takes to move an arm across your body; anything quicker
 * reads as a flail.
 */
const hopRate=.3,hopMin=.38,hopMax=.9
/** Where the palm-over-top grip sits, and how long a cruise takes to relax into it. */
const crown=PI/2,relaxAfter=2.6
/** Half a turn: the difference between holding your own side and crossing over. */
const swap=PI

/**
 * How far the pair of hands has crossed the dial, shared rather than per hand: a
 * hand-over-hand move trades the two sides over, so it is one event with two hands
 * in it. Kept separate they drift apart and end up stacked on the same spoke.
 */
let pair=0
let travelling=0,straight=0,idle=0
const gate={x:0,z:0},knob={x:0,y:0,z:0,rx:0,rz:0}
/** Where each hand wants to be, held across the frame so both passes agree. */
const anchors=[0,0]
/** How far off its anchor each hand sits this frame, so the strained arm gets the slot. */
const strain=[0,0]
/** How far round the dial the rim has actually carried each hand, unwrapped. */
const ride=[0,0]
let kind:CarKind='sedan'
const homeAt=(i:number)=>home(kind,i)

/**
 * Which technique the driver is asked for. `auto` is what a person does: hold the
 * rim through a lane change, shuffle it through a corner, trade sides only once the
 * wheel is wound past what two arms can reach. The rest pin one of those so the
 * player can drive the way they want instead of the way the angle happens to fall.
 */
export type HelmMode='auto'|'cross'|'inch'|'single'
export const helmModes:HelmMode[]=['auto','cross','inch','single']
export const helmLabel=(m:HelmMode)=>m==='auto'?'Both hands, automatic':m==='cross'?'Hand over hand':m==='inch'?'Inching, no crossings':'One hand on the rim'
export const helmShort=(m:HelmMode)=>m==='auto'?'Auto':m==='cross'?'Hand-over-hand':m==='inch'?'Inching':'One hand'
const store='breakwater.steer'
const readMode=():HelmMode=>{
  try{const v=localStorage.getItem(store);return helmModes.includes(v as HelmMode)?v as HelmMode:'auto'}catch{return 'auto'}
}
let mode=readMode()
export const steeringMode=()=>mode
/** Step to the next technique and remember it. Returns the label for the toast. */
export function cycleSteeringMode(){
  mode=helmModes[(helmModes.indexOf(mode)+1)%helmModes.length]
  saveMode()
  return helmLabel(mode)
}
export function setSteeringMode(m:HelmMode){
  mode=m
  saveMode()
}
function saveMode(){try{localStorage.setItem(store,mode)}catch{}}

/** Nine and three, lifted 3° on the open car to match the thumb clearance noted
 * in rimAngle. Index 0 is the driver's left hand. */
function home(kind:CarKind,i:number){
  const grip=kind==='cabrio'?PI/60:0
  return i===0?PI-grip:grip
}

/**
 * The arc from where the hand is to where it wants to be. A shuffle takes the
 * short way back — `dir` 0 asks for exactly that. A crossing is forced to keep going
 * the way the wheel is turning, so the hand passes over the rim rather than unwinding
 * back through it.
 *
 * The forced branch has to add a turn in the direction being travelled, not subtract
 * one: the short way to the target is against `dir`, so the correct long way is that
 * distance measured the other way round, `s + dir*TAU`. Subtracting put the hand
 * through up to three hundred degrees of the wrong way round the dial, which is what
 * read as a limb thrashing rather than a driver working a wheel. A shuffle aimed the
 * same way was worse still, because the drift being measured is the hand's offset
 * from its anchor, so its sign is the opposite of the travel needed to get back.
 */
function route(from:number,to:number,dir:number){
  const s=angle(to-from)
  return !dir||s===0||sign(s)===dir?s:s+dir*TAU
}

/**
 * Which way round the dial a crossing hand swings.
 *
 * Under the crown. The top of the rim sits a hand's width from the driver's face, so an
 * arm that trades sides through it blots out the road for the whole move, which is the
 * single thing that made the technique read as a ragdoll rather than a driver. Reaching
 * across the bottom is not a compromise either: winding a lock in a car park is exactly
 * where people steer from the low half. Only an input faster than a park turn earns the
 * hand over the top, because that one is a swerve and the arm does belong in the sightline.
 */
function swing(from:number,to:number,over:boolean){
  const up=route(from,to,1)
  return (sin(angle(from+up*.5))>0)===over?1:-1
}

/** The reachable sweep for one arm, or null when that arm can work the whole dial. */
function arc(i:number){
  const w=reachArc(kind,i===0?-1:1)
  return w.half>=PI-.02?null:w
}

/**
 * How far the lone steering hand may drift from its rest clock position before it
 * has to let go and re-grip. Never more than the arm's own sweep on this car, or
 * the open car would leave the hand pinned at the edge of reach while the rim
 * carried on underneath it.
 */
function singleRoom(i:number){
  const w=arc(i)
  return w?max(.35,w.half-abs(angle(homeAt(i)-w.mid))):limit.single
}

/**
 * Where a hop should land: the nearest point on the rim that arm can actually hold.
 * Aiming is allowed to pick the near side, so the shortest way round the dial is the
 * right measure here. Only bites on the open car, whose shallow seat leaves the far
 * side of the rim out of reach for either hand.
 */
function reachable(i:number,target:number){
  const w=arc(i)
  return w?w.mid+clamp(angle(target-w.mid),-w.half,w.half):target
}

/**
 * Whether a crossing is worth starting. Hand over hand trades the two sides over, so
 * it asks each arm to hold a point half a turn round the dial from its own shoulder.
 * On the low open car those points sit some twenty degrees past what the arm reaches
 * from a fixed seat, and an unreachable grip is worse than no crossing at all: the
 * hand is held at the edge of its sweep, the rim turns underneath it, and the driver
 * ends up with two statues while the wheel spins. Where the crossed side cannot be
 * held the technique stays a shuffle, which keeps both hands on their own half of the
 * dial and is what a driver actually does in a wheel that shallow.
 */
function canCross(dir:number){
  const next=angle(pair+swap*dir)
  for(let i=0;i<2;i++){
    const want=homeAt(i)+next
    if(abs(angle(reachable(i,want)-want))>.12)return false
  }
  return true
}

/**
 * The same limit applied to what the frame shows, which has to be measured
 * differently. Carried around by the rim, a hand's angle runs well past half a turn
 * from the middle of its reach, and a wrapped delta would put it on the opposite edge
 * of that reach the moment it passes the far side — a two-hundred-degree jump in one
 * frame with nothing to travel through it. So the sweep is followed instead of
 * re-wrapped: the hand hangs at whichever edge it reached first until a hop brings it
 * back inside.
 */
function onRim(i:number,target:number){
  const w=arc(i)
  if(!w){ride[i]=0;return target}
  const d=angle(target-w.mid-ride[i])+ride[i]
  ride[i]=d
  return w.mid+clamp(d,-w.half,w.half)
}

function hop(i:number,target:number,dir:number,delay=0){
  const h=track[i]
  // Start the arc from the grip being shown, not from the track underneath it: the
  // reach limit can be holding the hand at the edge of its sweep, and an arc measured
  // from somewhere else begins on a spot the fingers are not on.
  h.from=grips[i].theta
  h.to=reachable(i,target)
  h.dir=dir
  // The arc ends exactly on the target, so landing cannot snap the hand sideways.
  h.span=route(h.from,h.to,dir)
  h.dur=clamp(abs(h.span)*hopRate,hopMin,hopMax)
  // The beat between the two hands leaving is a span of seconds, not a share of the
  // partner's arc. Measured as a share, a slow crossing dragged its partner along for
  // nearly half a second of rim, and at wind-on rates that is a hundred degrees of dial
  // the waiting hand has to be towed through before it is allowed to lift.
  h.t=-min(delay*h.dur,.16)
  // Re-aiming a hand that is already in the air is allowed — a crossing called while the
  // partner waits its turn has to be able to take it — but it must not be counted twice,
  // or the tally never falls back to zero and no hand is ever free to move again.
  if(!h.phase)travelling++
  h.phase=1
}

/**
 * Hold the partner hand on the rim until the leading hand has closed again. The
 * clock is normalized to each hand's own travel time, so waiting for the leader's
 * whole arc is leader.dur / waiter.dur; a small extra beat guarantees the waiter
 * lifts a frame after the leader has landed rather than the same frame.
 */
function follows(leader:number,waiter:number){
  const h=track[leader],w=track[waiter]
  w.t=-(h.dur/max(w.dur,.02)+.08)
}

/** Park the right hand on the shifter knob while the left hand works alone. */
function idleRight(c:Vehicle,dt:number,want:number){
  idle=damp(idle,want,5.4,dt)
  if(idle<.002){
    idle=0
    if(restReach.car===c)restReach.car=null
    restReach.weight=0
    return
  }
  gearGate(c.gear,c.speed<0,gate)
  knobAt(c.kind,gate.x,gate.z,knob)
  aimKnobAt(restReach,c,idle,knob.x,knob.y,knob.z)
}

export function resetSteering(c?:Vehicle){
  // Carry the rack's current angle into the rim-local grips so a car handed over
  // with its wheels already turned does not snap the hands back to dead centre.
  const rim=c?steeringAngle(c):0
  for(let i=0;i<2;i++){
    const h=track[i],b=home(c?.kind??kind,i)
    h.local=b-rim;h.theta=b;h.phase=0;h.t=0;h.span=0;h.to=b;h.aim=b
    ride[i]=0
    grips[i].theta=b;grips[i].weight=1;grips[i].lift=0;grips[i].crown=false
  }
  travelling=0;straight=0;idle=0;pair=0
  helmState.style='hold'
  helmState.wind=0
  helmState.helm=helmState.rim=rim
  helmState.held=1
  helmState.contact=2
  if(restReach.car===c)restReach.car=null
  restReach.weight=0
}

/**
 * Advance the grip technique one frame. Called for the car whose driver is being
 * rigged, before the limbs are solved, so the arm targets and the finger poses
 * read the same angles.
 */
export function updateSteering(c:Vehicle,dt:number){
  kind=c.kind
  const speed=abs(c.speed)
  // A lever owns a hand: it is off the rim, so its grip is parked where it will
  // come back to rather than left winding with the wheel.
  const leftOff=reach.weight>0&&reach.side<0
  const lever=(shiftReach.car===c&&shiftReach.weight>0)||(hornReach.car===c&&hornReach.weight>0)
  // One-handed mode takes the right hand off the rim and keeps it there, the same way
  // a driver rests a wrist on the shifter and works the wheel with the other arm.
  const lone=mode==='single'&&!leftOff
  const rightOff=lever||lone
  // Which hands are physically on the rim as the frame begins. Waiting a beat behind
  // a partner (negative clock) is still a grip; only a hand in the air or parked on a
  // lever has let go.
  let contact=0
  for(let i=0;i<2;i++){
    const h=track[i]
    if(!(i===0?leftOff:rightOff)&&!(h.phase===1&&h.t>=0))contact++
  }
  // The rim is turned by the hands, never by the rack on its own. While at least one
  // hand owns the rim it carries the wheel to the rack's angle; the instant nobody is
  // holding it the wheel holds its place, and the rack is pinned back to the rim so
  // the next grip resumes from the same angle instead of jumping to catch up. The
  // mesh, the grips and the car all read this one angle through `helmState`.
  let helm=steeringAngle(c)
  if(contact===0){
    helm=helmState.rim
    c.helm=helm
  }
  helmState.rim=helm
  const rate=clamp((helm-helmState.helm)/max(dt,1e-4),-18,18)
  helmState.helm=helm
  helmState.rate=rate
  helmState.drift=0
  // Measured against the car's own rack, so the same technique thresholds hold
  // for a truck's three and a half turns and a coupe's two and a half.
  const demand=abs(helm)/rimLock(kind)
  const prev=helmState.style
  // Hand technique belongs to low speed. On a highway the rim barely moves.
  const low=smooth(15,7,speed)
  let style:SteerStyle
  const dir=sign(helm)||1
  if(rightOff)style='single'
  else if(leftOff)style='hold'
  else if(mode==='cross'&&low>.2&&demand>.06&&canCross(dir))style='cross'
  else if(mode==='inch'&&low>.2&&demand>.04)style='inch'
  else if(mode!=='auto')style='hold'
  else{
    const inching=prev==='inch'||prev==='cross'?inchLeave:inchAt
    // A shuffle only pays while the rim is slower than one hand can re-grip and the other
    // take its turn. Winding to lock outruns that, and the partner gets towed up past the
    // crown waiting for a slot it never gets. But being quick is not the same as being
    // far: a flick through a shallow corner is still two hands on their own side of the
    // dial, so a fast sweep only pulls the angle gate down instead of skipping it.
    const outrun=abs(rate)*hopMin*2>limit.inch
    // Only a hand already trading sides gets the cheaper gate back, or the moment the
    // shuffle starts it would qualify for a crossing and the inching band vanishes.
    const crossing=(prev==='cross'?crossLeave:crossAt)*(outrun?.72:1)
    if(demand>crossing&&low>.35&&canCross(dir))style='cross'
    else if(demand>inching&&low>.35)style='inch'
    else style='hold'
  }
  // Cruising near straight, a driver drops a hand off the rim and leaves the other
  // lying across the crown. Standing still they keep both hands on, so the dwell
  // needs some forward speed. It latches rather than re-arming every frame, or the
  // hand would flick back to the rim as soon as it got there.
  if(demand>.34||speed>9||abs(rate)>.55)straight=0
  else if(demand<.2&&speed>.9&&speed<7&&abs(rate)<.06&&!rightOff)straight+=dt
  if(mode==='auto'&&style==='hold'&&straight>relaxAfter)style='single'
  // A lone hand grips the rim while the wheel is being worked. The palm-over-top
  // drape is only what a driver does when the rim is nearly straight and staying
  // there, so it is judged on its own rather than taken from the hand count. The
  // rack is asked to stay put as well: while a re-grip has the rim pinned its own
  // rate is zero, and reading that as "cruising" used to send the returning hand
  // to the crown instead of back to its anchor, freezing the wheel for good.
  const calm=contact>0&&abs(c.steer)<.06
  const drape=style==='single'&&demand<.26&&abs(rate)<.5&&calm
  helmState.style=style
  // Effort on the rim, signed for the way the front end is pointed: a right-hand
  // sweep is positive. The angle is what holds a body wound into a corner after the
  // hands stop moving, the rate is what starts it, and the two are followed up at
  // different speeds — the shoulders wind in a beat behind the grip and unwind
  // slowly. A slider wired straight to the rim has no such lag, which is exactly
  // why the old pose looked like the wheel turning on its own.
  const burden=max(low,.3)*(style==='single'?.45:1)
  const want=clamp(-dir*(demand*.5+clamp(abs(rate)/2.4,0,1)*.5)*burden,-1,1)
  helmState.wind=damp(helmState.wind,want,abs(want)>abs(helmState.wind)?7.2:3.4,dt)
  idleRight(c,dt,(drape||lone)&&!lever?1:0)
  let drift=0
  // One rim move at a time. A crossing is a pair event, and a shuffle that starts
  // under a hand still in the air is what let the two end up on the same spoke.
  // Read live inside the loop rather than once outside it: both hands are welded to
  // the same rim, so they reach their limit on the same frame, and a snapshot taken
  // before the first hop starts lets the second hand leave with it. Then the pair
  // travels in lockstep forever and the driver reads as a mechanism rather than two
  // arms taking turns. One hand working while the other holds is what inching is.
  const busy=()=>travelling>0
  // Placement first, decisions second. A hop has to start from the grip the frame is
  // actually showing, and it is aimed for both hands at once, so the two cannot be
  // interleaved in one pass without one hand reading the other's stale angle.
  for(let i=0;i<2;i++){
    const h=track[i],g=grips[i]
    const off=i===0?leftOff:rightOff
    // The drape parks the left palm on the crown, not on its own side.
    const live=homeAt(i)+pair+(drape&&i===0&&!off?angle(crown-homeAt(i)-pair):0)
    // A committed hand keeps the anchor it was aimed at. A crossing advances the whole pair half
    // a turn the instant it is called, and re-measuring a hand that is already waiting its turn
    // against the new anchor moves the ceiling it is held under by a hundred and eighty degrees,
    // so on the following frame the clamp drags it right across the dial. That one-frame slide
    // was most of what read as a ragdoll arm: the hand did not travel, it teleported.
    const anchor=anchors[i]=h.phase===1||off?h.aim:(h.aim=live)
    if(h.phase===1){
      h.t+=dt/max(h.dur,.02)
      if(h.t<0){
        // Waiting a beat behind the partner is not the same as being in the air. The
        // hand is still gripped, so it keeps riding the rim and the arc it is about to
        // fly is re-aimed from where it has got to; measured from where the move was
        // called, the instant it lifts off it snaps back to the older angle.
        h.theta=h.local+helm
        h.from=g.theta
        h.span=route(h.from,h.to,h.dir)
        // The partner is still holding the rim while it waits, so it rides the wheel
        // and never leaves early however far the turn carries it. Its clock reaches
        // zero only once the leading hand has landed (see follows), which is what
        // keeps at least one grip on the wheel through a crossing.
      }else if(h.t>=1){
        h.theta=h.to
        h.local=h.to-helm
        h.phase=0
        travelling--
      }else{
        const t=h.t,e=t*t*(3-2*t)
        h.theta=h.from+h.span*e
      }
    }else{
      h.theta=h.local+helm
      // A hand that has left the rim for the horn or the shifter is not welded to it. Left to
      // ride, the rack carries it a hundred and seventy degrees from where the arm actually is,
      // and when the press ends the reach blends back onto the rim and the arm has to cross half
      // the wheel to find it. Park it within a shoulder's reach of its anchor and let the rim
      // slide underneath.
      if(off){
        const tow=angle(h.theta-anchor)
        if(abs(tow)>hard){
          // Walked to the ceiling, not put there. The rim can sit a hundred degrees past it on the
          // frame a press begins, and a grip that arrives in a single step is the flail this path
          // exists to avoid. The published hand is under the reach blend anyway, so a few frames of
          // settling reads as the hand easing off the rim rather than jumping.
          const want=anchor+sign(tow)*hard,step=min(abs(angle(want-h.theta)),dt*4.2)
          h.theta+=sign(angle(want-h.theta))*step
          h.local=h.theta-helm
        }
      }
    }
    const away=angle(h.theta-anchor)
    strain[i]=away
    drift=max(drift,abs(away))
    const moving=h.phase===1&&h.t>=0
    // The rim can drag an attached hand past what the arm holds, on the open car
    // whose seat sits low behind a steeply raked wheel. The published grip stops
    // at the arc; the track underneath keeps riding so the next hop is aimed right.
    g.theta=onRim(i,h.theta)
    // Fingers loosen through the middle of a hop and the palm peels off the rim,
    // but the hand keeps its curved shape. Letting the wrap blend all the way out
    // gives a splayed, dropping hand, which is what read as a ragdoll limb. The
    // opening is scaled by the size of the move: an inch along the band keeps a
    // closed hand, only a crossing over the top has any reason to open.
    const open=moving?sin(PI*clamp(h.t))*min(1,abs(h.span)/1.5):0
    g.weight=1-open*.2
    g.lift=open*.011
    // The drape is a pose on the crown, so it belongs to a hand only once that hand
    // is there. Judged against the anchor distance rather than the intent keeps the
    // fingers and the arm target telling the same story.
    g.crown=drape&&i===0&&!off&&abs(away)<.26
  }
  const first=abs(strain[0])>=abs(strain[1])?0:1
  for(let k=0;k<2;k++){
    // The strained arm takes the next slot. Both hands are welded to the same rim so they
    // drift together, but their anchors sit on opposite sides of the dial and one of them
    // is always further from home. Letting index zero win every frame is what let the
    // other ride a hundred degrees up into the crown while its partner worked.
    const i=k?1-first:first
    const h=track[i],anchor=anchors[i]
    const off=i===0?leftOff:rightOff
    if(off||h.phase===1)continue
    // One rim move at a time. The hand still on the rim does not let go until the
    // travelling hand has closed again, so there is always a grip carrying the wheel.
    // A hand past `hard` is not allowed to break that rule: freezing the rim while it
    // waits one landing beat is the honest read, since no hand is turning it then.
    if(busy())break
    const away=strain[i]
    // Getting up onto the crown is a deliberate move, so it starts on request instead
    // of waiting for the rim to drag the arm past what it can hold.
    if(drape&&i===0){
      const to=angle(crown-h.theta)
      if(abs(to)>.26)hop(i,crown,sign(to))
    }else if(style==='cross'&&abs(away)>limit.cross){
      // Hand over hand. The rim has wound the pair past what an arm holds without
      // crossing, so both anchors advance half a turn at once and the hands trade
      // sides. The partner keeps its grip and rides the rim until the first hand has
      // planted, then crosses in its turn — the pair stays diametric and at no point
      // are both hands in the air with the wheel coasting underneath them.
      pair=angle(pair+swap*dir)
      // Around the bottom, not over the top: the crown is where the driver looks.
      const over=abs(rate)>3.4,j=1-i
      hop(i,homeAt(i)+pair,swing(grips[i].theta,homeAt(i)+pair,over),0)
      hop(j,homeAt(j)+pair,swing(grips[j].theta,homeAt(j)+pair,over),0)
      follows(i,j)
    }else if(abs(away)>(style==='single'?min(limit.single,singleRoom(i)):limit[style]))hop(i,anchor,0)
    // A crossing leaves the hands half a turn off the dial, and a hand that closed
    // while the rim was still returning is carried a little off its home clock
    // position. Once the wheel is back near centre the driver squares up: the pair
    // offset resets, and any hand not at nine or three shimmies home, one then the
    // other. Without this the last-planted hand ended up permanently a quarter of an
    // hour-mark off while the rim sat straight.
    else if(demand<.08){
      const homeT=homeAt(i),miss=angle(homeT-h.theta)
      if(abs(pair)>.2)pair=0
      if(abs(miss)>.14)hop(i,homeT,0)
    }
  }
  // How much of the rim the hands own at the end of this frame. The wheel mesh and
  // the rack already obey the contact gate above; these numbers are the published
  // statement of it for the HUD, probes and any caller that wants to know.
  let held=0
  contact=0
  for(let i=0;i<2;i++){
    if(i===0?leftOff:rightOff)continue
    const h=track[i]
    if(h.phase===1&&h.t>=0)continue
    contact++
    held=max(held,grips[i].weight)
  }
  helmState.contact=contact
  helmState.held=held
  helmState.drift=drift
}
