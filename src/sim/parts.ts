import {abs,clamp,hypot,max,sin,cos,smooth,translate} from '../core/math'
import {carSpecs} from './car-specs'
import type {Vehicle} from './vehicle'

/**
 * What a body carries on the outside that a crash can take off.
 *
 * The list is fixed so a vehicle's state is one small typed array allocated at
 * creation, and the render layer maps each slot onto geometry the car builders
 * already emit. A slot the kind does not have simply never produces a template, so
 * breaking it is a no-op there rather than a special case here.
 */
export const PART=['bumperF','bumperR','mirrorL','mirrorR'] as const
export type PartSlot=typeof PART[number]
export const partCount=PART.length
export const slotOf=(p:PartSlot)=>PART.indexOf(p)

/** Trim still on the car, trim drooping on its harness, trim on the road. */
export const ON=0, HANGING=1, GONE=2

export const intactParts=()=>new Uint8Array(partCount)
export const intactHang=()=>new Float32Array(partCount)

/**
 * A piece that just came off or started to hang.
 *
 * The renderer owns the flight: it knows where the part is bolted and how big it is,
 * and it already integrates cosmetic debris analytically in impacts.ts. This carries
 * what only the sim knows — which body, which fitting, and how the car was moving when
 * it parted, because a bumper peels off differently at a standstill and at 30 m/s.
 */
export interface PartEvent{
  carId:number;slot:number;state:number;at:number
  /** Mount point in the car's own frame: metres forward of the hub, metres right. */
  mount:number;wing:number
  x:number;y:number;z:number;vx:number;vz:number
  /** Unit outward direction in world XZ, along the face that was struck. */
  nx:number;nz:number
  /** Closing speed of the strike that did it, metres per second. */
  force:number
}

/**
 * Speeds at which each slot lets go.
 *
 * They are read against the strike the solver records, which is the closing speed of the
 * impact shared out by mass: a car-to-car ram registers a little over half of it, while a
 * car into a wall or a lamppost registers the whole of it. So a mirror, which is a lever on
 * a thin stalk, goes at a speed that would not even mark a bumper, and a bumper spanning the
 * width of the car has to be folded hard before it parts. `hang` is where the fitting fails
 * and the piece stays by its own wiring or its upper clips, `off` where it is torn clean
 * away, and a piece already hanging goes at the lower `again` threshold — that is what lets
 * a second scrape along a kerb finish the job the first one started.
 *
 * `nose` and `flank` say which way the part faces, and therefore which component of the
 * strike normal loads it; `mount` and `wing` are where it sits, as fractions of the
 * body's own length and width so one table serves every car kind.
 */
const limits:Record<PartSlot,{nose:number;flank:number;mount:number;wing:number;hang:number;off:number;again:number}>={
  bumperF:{nose:1,flank:0,mount:.47,wing:0,hang:5.2,off:9.4,again:4.4},
  bumperR:{nose:-1,flank:0,mount:.47,wing:0,hang:4.8,off:8.6,again:4.2},
  mirrorL:{nose:.34,flank:-1,mount:.19,wing:.56,hang:2.6,off:5.4,again:2.2},
  mirrorR:{nose:.34,flank:1,mount:.19,wing:.56,hang:2.6,off:5.4,again:2.2},
}

/**
 * Decide what the strike did to the trim.
 *
 * `side` and `forward` are the struck normal in the car's own frame, normalised to
 * -1..1 by the damage recorder, so a nose-on hit loads the front slots and a rail
 * scrape loads the door side. A corner clip loads both, which is why the alignment is
 * a weight on the load rather than a gate: a mirrored scrape takes the near mirror and
 * only bruises the bumper.
 */
export function breakParts(c:Vehicle,side:number,forward:number,force:number,time:number,out:PartEvent[]){
  const p=c.parts,strength=carSpecs[c.kind]?.trimStrength??1
  for(const slot of PART){
    const lim=limits[slot]
    const at=slotOf(slot)
    if(p[at]===GONE)continue
    // How squarely this face was hit: 1 dead on, 0 alongside, negative for the far side.
    // The table's own size is how strongly that axis loads the fitting, so a mirror that
    // faces mostly sideways barely feels a head-on ram while its stalk snap still counts.
    const along=lim.nose*forward
    const across=lim.flank*side
    const aim=max(along,across)
    if(aim<=.06)continue
    const load=force*smooth(.1,.8,aim)/strength
    const need=p[at]===HANGING?lim.again:lim.off
    if(load>=need){
      p[at]=GONE
      c.partRev++
      publish(c,at,GONE,lim,side,forward,time,force,out)
    }else if(lim.hang>0&&p[at]===ON&&load>=lim.hang){
      p[at]=HANGING
      c.partRev++
      publish(c,at,HANGING,lim,side,forward,time,force,out)
    }
  }
}


function publish(c:Vehicle,at:number,state:number,lim:{nose:number;flank:number;mount:number;wing:number},
  side:number,forward:number,time:number,force:number,out:PartEvent[]){
  const mount=lim.mount*c.model.length
  const wing=lim.wing*c.model.width
  // Start the pendulum from the car's speed at the instant of the strike, so
  // the first integration step does not read the whole old speed as one huge
  // acceleration spike.
  c.hangSpeed=c.speed
  const p=translate(c,c.h,mount,wing)
  // Thrown back out of the face that took the hit, so a glancing scrape lifts the piece
  // sideways along the door rather than straight off the nose.
  const f=forward||lim.nose,s=side||lim.flank
  const l=max(.35,hypot(f,s))
  const fu=sin(c.h)*(f/l)+cos(c.h)*(s/l),fuZ=-cos(c.h)*(f/l)+sin(c.h)*(s/l)
  out.push({carId:c.id,slot:at,state,at:time,mount,wing,
    x:p.x,y:c.y,z:p.z,vx:c.vx,vz:c.vz,nx:fu,nz:fuZ,force})
  if(out.length>24)out.shift()
}

/**
 * Droop and wobble for the pieces still connected by nothing but a harness.
 *
 * A hanging mirror is a pendulum on a broken stalk: it settles under gravity, swings
 * when the car accelerates or stands on the brakes, and flutters once there is enough
 * air on it. A bumper cracked off its clips does the same thing on a much shorter
 * throw, because the sheet still spans the width of the car. Integrated here rather
 * than in the renderer so a car nobody is looking at costs the same few
 * multiply-adds as one everybody is.
 */
export function swingParts(c:Vehicle,dt:number,time:number){
  const p=c.parts
  // Longitudinal acceleration is what actually moves a loose part, and the change in
  // the car's own speed since the last step is the cheapest honest reading of it.
  const accel=clamp((c.speed-c.hangSpeed)/max(dt,1/240),-16,16)
  c.hangSpeed=c.speed
  const wind=smooth(9,32,abs(c.speed))
  for(let i=0;i<partCount;i++){
    if(p[i]!==HANGING){
      if(c.hang[i]||c.hangVel[i]){c.hang[i]=0;c.hangVel[i]=0}
      continue
    }
    // Braking pitches the glass forward, pulling away drops it back, and the airflow
    // presses a dangling fitting flat against the bodywork at speed.
    const flex=clamp(-accel*.02,-.26,.3)-wind*.34
    if(i<2){
      // Bumpers: one stiff detent holding a heavy cover, so it sags and shudders
      // rather than swinging free. The value is a fraction of its own drop.
      const want=.62+flex*.4+wind*.22
      c.hangVel[i]+=((want-c.hang[i])*34-c.hangVel[i]*6.4)*dt
      c.hangVel[i]+=sin(time*19.4+i*1.7)*wind*wind*.4*dt
    }else{
      const want=1.02+flex
      c.hangVel[i]+=((want-c.hang[i])*17-c.hangVel[i]*3.4)*dt
      // A loose fitting buzzes rather than hanging dead still once the wind is on it.
      c.hangVel[i]+=sin(time*11.3+i*2.4)*wind*wind*.55*dt
    }
    c.hang[i]=clamp(c.hang[i]+c.hangVel[i]*dt,.18,i<2?1.3:1.72)
  }
}

/** Reset for a repaired car, and for a body handed back to the pool. */
export function resetParts(c:Vehicle){
  c.parts=intactParts()
  c.hang=intactHang()
  c.hangVel=intactHang()
  c.hangSpeed=0
  c.partRev++
}
