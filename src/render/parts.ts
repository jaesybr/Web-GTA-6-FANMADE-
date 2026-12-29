import * as T from 'three'
import { clamp, cos, hypot, max, min, sin } from '../core/math'
import { GONE, HANGING, ON, PART, partCount } from '../sim/parts'
import type { Vehicle } from '../sim/vehicle'
import type { Point } from '../core/math'
import type { City } from '../world/city'

/**
 * The render side of trim that a crash can take off.
 *
 * Every car carries four fittings bolted to their own pivots: sim/parts.ts decides when
 * they let go, car-model.ts builds them. This file only turns that state into pictures —
 * a drooping fitting turns its pivot, a missing one is hidden while a copy of its
 * geometry tumbles down the street. The copies are clones of the template, so they share
 * its buffers and cost nothing to make.
 */
const names=PART.map(p=>'part-'+p)
/** What the builder calls a slot's pivot, in the order of sim/parts.ts. */
export const trimName=(slot:number)=>names[slot]
// Which way each hanging slot leans: a mirror falls away from the side it is mounted on,
// a cover has no side to fall towards.
const outboard=[0,0,-1,1]

interface Pin{mx:number;my:number;mz:number;cx:number;cy:number;cz:number;r:number;rope?:boolean}

/** One car's fittings, and whatever the renderer last saw them doing. */
export class TrimRig {
  private pivots:(T.Group|undefined)[]=[]
  // The second joint of a fitting that hangs on nothing but its own harness. Absent on a
  // cover, which parts at the bolts and has no cable left to sag on.
  private links:(T.Group|undefined)[]=[]
  private mode:number[]=[]
  // Where each pivot was bolted in its parent, which is not the mount for the mirror on a
  // hinged door. Recorded once per body copy so a repair can put the piece back exactly.
  private base=new Float32Array(partCount*3)
  /** Re-resolve whenever the model copy changes: getting into a car swaps the whole body. */
  bind(body:T.Group){
    for(let i=0;i<partCount;i++){
      const pivot=this.pivots[i]=body.getObjectByName(names[i]) as T.Group|undefined
      const u=pivot?.userData as Pin|undefined
      this.links[i]=pivot?.getObjectByName(names[i]+'-link') as T.Group|undefined
      // A droop only ever moves a pivot down, so the other two and the mount height are
      // the untouched build values even when the copy is swapped mid-sag.
      this.base[i*3]=pivot?.position.x??0
      this.base[i*3+1]=u?.my??0
      this.base[i*3+2]=pivot?.position.z??0
    }
    this.mode.length=0
  }
  /** Body-coloured panels inside the fittings: they wear the car's paint, not a tint. */
  paints(){
    const out:T.Mesh[]=[]
    for(const pivot of this.pivots)pivot?.traverse((o)=>{
      if(o.name==='body'&&o instanceof T.Mesh)out.push(o)
    })
    return out
  }
  /**
   * Match the bodywork to the simulation.
   *
   * Slots that just parted are listed in `broke`, and ones a repair has bolted back on in
   * `recalled`, so the caller can throw or fetch a copy without this file owning the
   * street. A piece that was already gone before this car was ever looked at stays gone:
   * nothing throws a fresh wreck behind it, because the crash that lost it happened out of
   * sight. Both lists are reused, because a car is redrawn every frame.
   */
  broke:number[]=[]
  recalled:number[]=[]
  apply(c:Vehicle){
    const p=c.parts
    this.broke.length=0
    this.recalled.length=0
    for(let i=0;i<partCount;i++){
      const pivot=this.pivots[i]
      if(!pivot)continue
      const link=this.links[i]
      const state=p[i],was=this.mode[i]
      this.mode[i]=state
      const bx=this.base[i*3],by=this.base[i*3+1],bz=this.base[i*3+2]
      if(state!==was){
        if(state===GONE){
          pivot.visible=false
          pivot.rotation.set(0,0,0)
          link?.rotation.set(0,0,0)
          pivot.position.set(bx,by,bz)
          if(was!==undefined)this.broke.push(i)
        }else{
          pivot.visible=true
          if(state===ON){
            pivot.rotation.set(0,0,0)
            link?.rotation.set(0,0,0)
            pivot.position.set(bx,by,bz)
            if(was===GONE)this.recalled.push(i)
          }
        }
      }
      if(state!==HANGING)continue
      // sim/parts.ts integrates one damped pendulum per slot, in units of its own droop.
      const hang=c.hang[i]
      if(i<2){
        // A cracked cover drops a little and tips outward on the clips still holding it.
        pivot.position.set(bx,by-.062*hang,bz)
        pivot.rotation.x=(i?-1:1)*.22*hang
        pivot.rotation.z=(i?.05:-.05)*hang
      }else{
        // A mirror on a sheared stalk has no support at all. It falls until the wiring
        // runs out, turns its face to the sky, and shivers in the slipstream. Two joints:
        // the cable bends at the broken stalk end and the housing bends again on the far
        // end of the wiring, so the head hangs clear below its own arm.
        const d=outboard[i],droop=.94*hang
        // Whatever is pulling the head down also swings it fore and aft, so the pitch reads
        // the droop's own rate instead of a second estimate of the car's acceleration.
        const lag=clamp(c.hangVel[i]*.09,-.2,.2)
        // The harness itself gives, which is the only reason a torn mirror hangs clear below
        // the shoulder it came out of rather than sitting level with it.
        pivot.position.set(bx,by-.075*hang,bz)
        pivot.rotation.set(lag*.45,-d*.07*hang,-d*droop*.56)
        if(link)link.rotation.set(lag,-d*.1*hang,-d*droop*.44)
      }
    }
  }
}

interface Scrap{
  holder:T.Group
  x:number;y:number;z:number
  vx:number;vy:number;vz:number
  wx:number;wy:number;wz:number
  yaw:number;r:number;rest:boolean;life:number
  car:number;slot:number
}

const turn=new T.Quaternion(),axis=new T.Vector3(),flat=new T.Quaternion(),euler=new T.Euler()
const spot:Point={x:0,z:0}

/**
 * Trim lying on the road.
 *
 * A short list of free pieces kept in the render layer rather than the simulation: they
 * are scenery, nothing queries them and nothing collides with them. Fifteen is more than
 * a stretch of street keeps in view at once, and the oldest goes first when it overflows.
 */
export class LooseTrim {
  root=new T.Group()
  private list:Scrap[]=[]
  private cap=15
  /** Throw a copy of `source` out of the face that was struck, carrying the car's own speed. */
  spawn(source:T.Group,c:Vehicle,strength:number,slot:number){
    const u=source.userData as Pin
    const inner=source.clone()
    // The fitting's geometry is written in the car's own coordinates, so shifting it by
    // the mount minus the middle centres the piece on its holder, which is what it then
    // rolls about instead of sweeping a circle around the hub.
    inner.position.set(u.mx-u.cx,u.my-u.cy,u.mz-u.cz)
    const holder=new T.Group()
    holder.add(inner)
    const h=c.h
    // Car local (x, z) to world under the same -heading turn the vehicles themselves use.
    const x=c.x+cos(h)*u.cx-sin(h)*u.cz
    const z=c.z+sin(h)*u.cx+cos(h)*u.cz
    // Out along the face that took the hit, so a bumper peels off the nose it was folded
    // onto rather than dropping straight down between the wheels.
    const l=max(.4,hypot(c.strikeSide,c.strikeFront))
    const nx=c.strikeSide/l,nz=-c.strikeFront/l
    const kick=clamp(strength*.17,.7,4.4)
    const scrap:Scrap={holder,x,y:c.y+u.cy+u.r*.4,z,
      vx:c.vx+(cos(h)*nx-sin(h)*nz)*kick,
      vy:1.2+min(3.4,strength*.16),
      vz:c.vz+(sin(h)*nx+cos(h)*nz)*kick,
      wx:(Math.random()-.5)*strength*.5,wy:(Math.random()-.5)*strength*.34,
      wz:(Math.random()-.5)*strength*.5,
      yaw:-h,r:u.r,rest:false,life:14,car:c.id,slot}
    holder.position.set(scrap.x,scrap.y,scrap.z)
    holder.rotation.y=scrap.yaw
    this.root.add(holder)
    this.list.push(scrap)
    while(this.list.length>this.cap)this.retire(this.list[0])
  }
  /** Drop the pieces belonging to one fitting of one car, for a repair. */
  forget(car:number,slot:number){
    for(let i=this.list.length-1;i>=0;i--){
      const s=this.list[i]
      if(s.car===car&&s.slot===slot)this.retire(s)
    }
  }
  private retire(s:Scrap){
    s.holder.removeFromParent()
    const at=this.list.indexOf(s)
    if(at>=0)this.list.splice(at,1)
  }
  update(dt:number,city:City,p:Point){
    for(let i=this.list.length-1;i>=0;i--){
      const s=this.list[i]
      s.life-=dt
      // Debris two streets away is worth neither a draw call nor an integration.
      if(s.life<=0||hypot(s.x-p.x,s.z-p.z)>118){this.retire(s);continue}
      if(!s.rest)s.vy-=9.81*dt
      s.x+=s.vx*dt;s.z+=s.vz*dt
      if(!s.rest){
        s.y+=s.vy*dt
        spot.x=s.x;spot.z=s.z
        const floor=city.ground(spot)+s.r*.62
        if(s.y<floor){
          s.y=floor
          if(s.vy<-.9){
            // The first slap of a hollow panel is dead and sideways; it does not skip
            // like a stone, it lands, sheds most of its speed and goes sliding.
            s.vy*=-.22
            s.vx*=.58;s.vz*=.58
            s.wx*=.4;s.wy*=.4;s.wz*=.4
          }else{s.rest=true;s.vy=0}
        }
      }else{
        const grip=max(0,1-5.6*dt)
        s.vx*=grip;s.vz*=grip
        if(hypot(s.vx,s.vz)<.14){s.vx=0;s.vz=0}
      }
      const spin=hypot(s.wx,hypot(s.wy,s.wz))
      if(spin>.002){
        axis.set(s.wx/spin,s.wy/spin,s.wz/spin)
        turn.setFromAxisAngle(axis,spin*dt)
        s.holder.quaternion.premultiply(turn)
        // Friction against the street takes the tumble out long before the slide ends.
        const slow=max(0,1-(s.rest?9:1.4)*dt)
        s.wx*=slow;s.wy*=slow;s.wz*=slow
      }else if(s.rest){
        // Set it down once it stops rolling, so a piece reads as debris come to rest on
        // the asphalt instead of a shard frozen mid-fall at some odd angle.
        flat.setFromEuler(euler.set(0,s.yaw,0))
        s.holder.quaternion.slerp(flat,min(1,7*dt))
      }
      s.holder.position.set(s.x,s.y,s.z)
    }
  }
  clear(){
    while(this.list.length)this.retire(this.list[0])
  }
}
