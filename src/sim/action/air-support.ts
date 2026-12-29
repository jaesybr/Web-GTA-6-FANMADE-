import {abs,angle,bearing,clamp,damp,dampAngle,dist,hypot,max,min,mix,sin,smooth,translate} from '../../core/math'
import type {Pos} from '../../core/math'
import type {City} from '../../world/city'
import type {LandingPad} from '../../world/airfields'
import {padRadius} from '../../world/airfields'
import {traceBox} from '../../world/spatial'
import type {Report} from './dispatch'

/** A single aircraft stays with the dispatch report for the whole chase.
 * This also keeps the search circle independent of an unseen player's route. */
export class AirSupport implements Pos {
  x:number
  z:number
  y:number
  h:number
  bank=0
  pitch=0
  age=0
  readonly light:Pos={x:0,y:0,z:0}
  blocked=false
  /** The ship has to reach the scene before it can describe it. Until this is
   * set the crew is climbing out of their own pad and cannot share a fix. */
  onStation=false
  private course:number
  private pad:LandingPad
  constructor(city:City,report:Report,pad:LandingPad){
    this.pad=pad
    this.course=bearing(pad,report)
    this.x=pad.x
    this.z=pad.z
    this.h=pad.h
    this.y=pad.y+1.1
    this.update(city,report,0,0)
  }
  private altitude(city:City){
    let top=13.2+sin(this.age*1.37)*.48
    // Start climbing before reaching a roof. Include the rotor disc and
    // leave room for the parapets above the coarse city solids.
    for(const s of city.grid.query(this.x,this.z,144,144)){
      if(s.top<8)continue
      const dx=max(0,abs(this.x-s.x)-s.w*.5),dz=max(0,abs(this.z-s.z)-s.d*.5)
      const gap=max(0,hypot(dx,dz)-6)
      top=max(top,s.top+(s.type==='wall'?6:2.4)-gap*1.22)
    }
    return top
  }
  /** Run-in from the pad. Nothing about the suspect is used here beyond the
   * address dispatch already holds, so a distant player gains no early fix. */
  private runIn(city:City,report:Report,dt:number){
    const d=dist(this,report)
    const goal=translate(this,this.course,max(24,min(d-padRadius*2,240)))
    const advance=min(1-Math.exp(-dt*.92),dt*27/max(.01,d))
    this.x=mix(this.x,goal.x,advance)
    this.z=mix(this.z,goal.z,advance)
    this.y=damp(this.y,max(this.altitude(city)+.4,22+min(20,d*.06)),.62,dt)
    this.h=dampAngle(this.h,bearing(this,report),1.7,dt)
    this.bank=damp(this.bank,clamp(angle(bearing(this,report)-this.h)*.5,-.2,.2),3,dt)
    this.pitch=damp(this.pitch,.16*smooth(60,10,d),3,dt)
    this.light.x=this.x
    this.light.z=this.z
    this.light.y=city.ground(this)+.055
    this.blocked=false
    if(d<150&&this.y>19)this.onStation=true
  }
  update(city:City,report:Report,unseen:number,dt:number){
    this.age+=dt
    if(!this.onStation)return this.runIn(city,report,dt)
    const t=this.age,search=smooth(.8,3.6,unseen)
    const travelling=report.driving&&report.speed>5&&unseen<1.5
    this.course=travelling?dampAngle(this.course,report.h,1.45,dt):this.course+smooth(2,6,t)*dt*.29
    const goal=translate(report,this.course,40+4*sin(t*.61),-5+sin(t*.92)*4.5)
    const d=dist(this,goal)
    const advance=min(1-Math.exp(-dt*1.46),dt*43/max(.01,d))
    this.x=mix(this.x,goal.x,advance)
    this.z=mix(this.z,goal.z,advance)
    const floor=this.altitude(city)
    this.y=max(floor,damp(this.y,floor+.45,1.3,dt))
    const heading=bearing(this,report)+.52*sin(t*.51)
    this.bank=damp(this.bank,clamp(angle(heading-this.h)*.46,-.24,.24),3,dt)
    this.pitch=damp(this.pitch,-.13*smooth(2,27,d),3,dt)
    this.h=dampAngle(this.h,heading,2.35,dt)
    const radius=.65+search*10
    this.light.x=report.x+sin(t*1.9)*radius
    this.light.z=report.z+sin(t*2.75)*radius*.74
    this.light.y=city.ground(this.light)+.055
    this.clipLight(city)
  }
  private clipLight(city:City){
    const b=this.light,x=this.x,z=this.z,y=this.y-1
    let end=1
    for(const s of city.grid.query((b.x+x)*.5,(b.z+z)*.5,abs(b.x-x),abs(b.z-z))){
      if(s.type!=='wall'||s.top<=b.y)continue
      const t=max(traceBox(this,b,s),clamp((y-s.top)/(y-b.y)))
      if(t>=end)continue
      const dx=abs(mix(x,b.x,t)-s.x),dz=abs(mix(z,b.z,t)-s.z)
      if(dx<=s.w*.5+.001&&dz<=s.d*.5+.001)end=t
    }
    this.blocked=end<1
    b.x=mix(x,b.x,end)
    b.y=mix(y,b.y,end)
    b.z=mix(z,b.z,end)
  }
}
