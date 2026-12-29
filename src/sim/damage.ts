import {abs,clamp,cos,max,min,mix,sign,sin,sqrt,smooth,translate} from '../core/math'
import {breakParts,resetParts,swingParts} from './parts'
import type {PartEvent} from './parts'
import {intactGlass,stressPane} from './glass'
import {resetLids,swingLids} from './lids'
import {carSpecs} from './car-specs'
import type {RoadBody,Vehicle} from './vehicle'

// Front, middle and rear. Each pair is left then right in the car's local frame.
export type Panels=[number,number,number,number,number,number]
export const intact=():Panels=>[0,0,0,0,0,0]
export function readPanels(data:unknown):Panels{
  const panels=intact()
  if(Array.isArray(data))for(let i=0;i<6;i++){
    const n=data[i]
    if(typeof n==='number'&&Number.isFinite(n))panels[i]=clamp(n)
  }
  return panels
}
export function repair(c:Vehicle){
  c.ignition=c.wreckedAt=undefined
  c.health=100
  c.panels=intact()
  c.impact=c.dentTimer=c.lastHit=c.partTimer=0
  c.dents.length=0
  c.dentRev++
  c.glass=intactGlass()
  c.punctures.length=0
  c.glassRev++
  resetParts(c)
  resetLids(c)
}
/** The solver uses a row of discs. Store the normal pointing from the car
 * into its obstruction and the forward offset of the struck disc. */
export function recordStrike(c:RoadBody,speed:number,nx:number,nz:number,offset:number,cosmetic=false){
  if(speed<=c.impact)return
  c.impact=speed
  c.cosmeticImpact=cosmetic
  const r=.49*c.model.width
  c.strikeSide=(cos(c.h)*nx+sin(c.h)*nz)*r
  c.strikeFront=offset+(sin(c.h)*nx-cos(c.h)*nz)*r
}
export interface Impact {
  x:number;y:number;z:number;ground:number
  vx:number;vz:number
  at:number;strength:number;color:number
  side:number;front:number;carId:number
  /** A shower of fragments knocked off a glazing sheet rather than paint chips. */
  glass?:boolean
}

/** A localised bodywork strike in the car's own frame: centre, outward normal,
 * catch radius and depth. The renderer presses shallow craters around these
 * instead of wrinkling the whole end. */
export interface Dent {
  x:number;y:number;z:number
  nx:number;ny:number;nz:number
  r:number;d:number
}

/** Fold a new bowl into the nearest existing dent in the same crease, if any. */
function mergeDent(list:Dent[],q:Dent){
  for(let i=list.length-1;i>=0;i--){
    const p=list[i]
    const dx=p.x-q.x,dy=p.y-q.y,dz=p.z-q.z
    const reach=(p.r+q.r)*.42
    if(dx*dx+dy*dy+dz*dz>reach*reach)continue
    if(p.nx*q.nx+p.ny*q.ny+p.nz*q.nz<.25)continue
    const old=p.d
    const added=min(old,q.d)*(.42-.16*min(1,old/.13))
    p.d=min(.15,max(old,q.d)+added)
    p.r=min(.74,max(p.r,q.r)*1.03+added*.35)
    p.x=mix(p.x,q.x,.32);p.y=mix(p.y,q.y,.32);p.z=mix(p.z,q.z,.32)
    const l=max(.2,sqrt(p.nx*p.nx+p.ny*p.ny+p.nz*p.nz))
    p.nx=(p.nx*.68+q.nx*.32)/l;p.ny=(p.ny*.68+q.ny*.32)/l;p.nz=(p.nz*.68+q.nz*.32)/l
    return
  }
  list.push(q)
}

/** Resolves only the strongest contact for each body in a physics tick. Updates
 * replace the tuple so a model can detect a new dent by reference. */
export function dent(c:Vehicle,time:number):Impact|null{
  if(c.wreckedAt!==undefined||c.impact<=5.2||c.dentTimer>0)return null
  c.dentTimer=.26
  const side=clamp(c.strikeSide/(c.model.width*.5),-1,1)
  const forward=clamp(c.strikeFront/(c.model.length*.5),-1,1)
  const end=smooth(.22,.8,abs(forward))
  // Body coordinates: local -z is the nose, +x is the driver's right. Clamp the
  // hit onto the struck face so glancing rail contacts still mark the panel.
  const hx=clamp(c.strikeSide,-c.model.width*.46,c.model.width*.46)
  const hz=clamp(-c.strikeFront,-c.model.length*.46,c.model.length*.46)
  const hy=c.model.height*mix(.52,.4,end)
  const nx=sign(side)*(1-end)*.92,nz=-sign(forward||1)*end
  const ny=.24+.3*(1-abs(nx)-abs(nz)*.5)
  const nl=max(.35,sqrt(nx*nx+ny*ny+nz*nz))
  if(c.cosmeticImpact){
    // Bullets and scrapes leave shallow dimples. Real crashes bend the panels.
    const r=.05+.02*min(1,(c.impact-4)/12)
    const nd={x:hx,y:hy,z:hz,nx:nx/nl,ny:ny/nl,nz:nz/nl,r,d:.008+.005*min(1,(c.impact-4)/12)}
    mergeDent(c.dents,nd)
  }else{
    const severity=clamp((c.impact-5)/24,0,1)
    const next:Panels=[...c.panels]
    const left=1-smooth(-.06,.76,side)
    const right=smooth(-.76,.06,side)
    for(let j=0;j<6;j++){
      const k=j<2?(forward>0?end:0):j<4?1-end:forward<0?end:0
      const amount=severity*k*(j%2?right:left)
      next[j]=min(1,next[j]+amount*(1-.42*next[j]))
    }
    c.panels=next
    // Depth and radius follow the closing energy and the panel's stiffness:
    // a 12 m/s corner clip leaves roughly a 9 cm bowl inside a 0.6 m radius,
    // while a light nudge barely creases the paint. A repeated hit in the same
    // crease deepens the existing dent with diminishing returns rather than
    // stacking two concentric bowls.
    // A stiffer trim package (reinforced bumpers/clamps) resists the same
    // strike a little longer. Shared spec table, no per-kind branch here.
    const stiffness=carSpecs[c.kind]?.trimStrength??1
    const nd={x:hx,y:hy,z:hz,nx:nx/nl,ny:ny/nl,nz:nz/nl,
      r:.16+min(.48,severity*1.18+sqrt(severity)*.1),d:min(.13,(.013+severity*.25)/stiffness)}
    mergeDent(c.dents,nd)
    // Glass fails with the bodywork around it, not with the bullet energy: a
    // crushed corner bows the pane in its aperture until the seal lets go.
    stressPane(c,forward>0?0:forward<0?4:2,side,severity)
    // The player condition model is still owned by Game.dynamics. Keep
    // ambient drivers mobile and carry damage into a later vehicle swap.
    if(c.role==='parked'||c.role==='loose'||c.role==='traffic')
      c.health=min(c.health,max(42,c.health-max(0,c.impact-4)*.7))
  }
  if(c.dents.length>14)c.dents.splice(0,c.dents.length-14)
  c.dentRev++
  const p=translate(c,c.h,c.strikeFront,c.strikeSide)
  return {...p,ground:c.y,y:c.y+c.model.height*.416,at:time,strength:c.cosmeticImpact?.06:clamp((c.impact-5)/24,.04,.85),color:c.color,
    side,front:forward,carId:c.id,vx:c.vx,vz:c.vz}
}

export class Impacts {
  events:Impact[]=[]
  /**
   * Trim that let go this tick. The renderer drains it in the same frame it is
   * written, which is how a piece that came off a car two blocks away is already
   * on the ground by the time the player turns there.
   */
  parts:PartEvent[]=[]
  update(cars:readonly Vehicle[],time:number,dt:number){
    while(this.events.length&&time-this.events[0].at>2.45)this.events.shift()
    this.parts.length=0
    for(const c of cars){
      if(c.dentTimer>0)c.dentTimer=max(0,c.dentTimer-dt)
      if(c.partTimer>0)c.partTimer=max(0,c.partTimer-dt)
      swingParts(c,dt,time)
      swingLids(c,dt,time)
      if(c.impact<=2.4)continue
      const side=clamp(c.strikeSide/(c.model.width*.5),-1,1)
      const forward=clamp(c.strikeFront/(c.model.length*.5),-1,1)
      // Trim parts before the bodywork is pressed, and on a shorter gate than the
      // dent: a mirror goes off a scrape far too soft to bend a wing. Paint chips and
      // bullet dimples shake the trim, they do not tear it off.
      if(c.partTimer<=0&&c.wreckedAt===undefined&&!c.cosmeticImpact){
        breakParts(c,side,forward,c.impact,time,this.parts)
        c.partTimer=.42
      }
      if(c.impact<=5.2)continue
      const event=dent(c,time)
      if(!event)continue
      this.events.push(event)
      if(this.events.length>16)this.events.shift()
    }
  }
}
