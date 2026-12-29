import {clamp,cos,hypot,max,min,sin,TAU} from '../core/math'
import type {Point} from '../core/math'

export interface Pixel {x:number;y:number}
export interface Exclusion extends Pixel {w:number;h:number}
export interface Anchor extends Pixel {
  key:string
  radius:number
  dx?:number
  dy?:number
  /** Pixels the drawn body of the marker rises above the point it marks.
   * A teardrop pin covers two circles, so placement and hit testing both
   * have to reserve room for the head as well as the tip. */
  lift?:number
}
export interface Pin<A extends Anchor=Anchor> extends Pixel {
  anchor:A
  radius:number
}
interface Blocker extends Pixel {radius:number;lift:number}

/** Keep collocated destinations independently selectable. The city remains
 * in world coordinates. Only the little screen-space signs can move. */
export function placePins<A extends Anchor>(anchors:A[],player:Pixel,w:number,h:number,blocked:Exclusion[]=[]){
  const pins:Pin<A>[]=[]
  const obstacles:Blocker[]=[{...player,radius:14,lift:0}]
  const away=(x:number,y:number,r:number,b:Blocker)=>
    min(hypot(x-b.x,y-b.y)-r-b.radius,hypot(x-b.x,y-b.y+b.lift)-r-b.radius)
  const clearance=(x:number,y:number,r:number)=>{
    let room=min(x,w-x,y,h-y)-r
    for(const b of blocked){
      const dx=x-clamp(x,b.x,b.x+b.w),dy=y-clamp(y,b.y,b.y+b.h)
      room=min(room,hypot(dx,dy)-r)
    }
    for(const b of obstacles)room=min(room,away(x,y,r,b))
    return room
  }
  for(const a of anchors){
    if(a.x<0||a.x>w||a.y<0||a.y>h)continue
    const r=a.radius,lift=a.lift??0
    let px=a.x+(a.dx??0),py=a.y+(a.dy??0)
    let space=clearance(px,py,r)
    if(space<0){
      const x=px,y=py
      // Sample concentric rings from the preferred spot. Equal radii
      // favour the position closest to the street or venue it marks.
      for(let d=3;d<=46;d+=3){
        let best=Infinity
        const count=max(12,Math.ceil(TAU*d/5))
        for(let i=0;i<count;i++){
          const qx=x+d*cos(TAU*i/count),qy=y+d*sin(TAU*i/count)
          const room=clearance(qx,qy,r)
          if(room>=0){
            const score=hypot(qx-a.x,qy-a.y)-min(4,room)*.6
            if(score<best){best=score;px=qx;py=qy;space=room}
          }else if(room>space){px=qx;py=qy;space=room}
        }
        if(space>=0)break
      }
    }
    const pin={x:px,y:py,radius:r,anchor:a}
    pins.push(pin);obstacles.push({x:px,y:py,radius:r,lift})
  }
  return pins
}

export function nearestPin<A extends Anchor>(pins:Pin<A>[],point:Pixel){
  let best:Pin<A>|null=null,distance=Infinity
  for(const pin of pins){
    const lift=pin.anchor.lift??0
    const d=min(hypot(point.x-pin.x,point.y-pin.y),hypot(point.x-pin.x,point.y-pin.y+lift))
    if(d<distance&&d<=max(12,pin.radius+3)){best=pin;distance=d}
  }
  return best
}

/** Zoom about a fixed point on the glass. The mouse and touch
 * cases pass the old and new centres of a gesture to the same function. */
export class ChartCamera {
  center={x:480,z:36}
  factor=1
  zoom=.5
  w=1
  h=1
  private constrain(){
    // Clamp by what is actually on screen at this zoom, allowing a modest
    // ocean overscroll past the baked sheet instead of locking to centre
    // whenever the cover framing crops the city.
    const hw=this.w/(2*this.zoom)-190,hh=this.h/(2*this.zoom)-190
    this.center.x=hw>=681?480:clamp(this.center.x,480-681+hw,480+681-hw)
    this.center.z=hh>=696?36:clamp(this.center.z,36-696+hh,36+696-hh)
  }
  resize(w:number,h:number){
    this.w=w;this.h=h
    this.zoom=min(w/1362,h/1392)*this.factor
    this.constrain()
  }
  project(p:Point){
    return {x:this.w*.5+(p.x-this.center.x)*this.zoom,y:this.h*.5+(p.z-this.center.z)*this.zoom}
  }
  world(p:Pixel){
    return {x:this.center.x+(p.x-this.w*.5)/this.zoom,z:this.center.z+(p.y-this.h*.5)/this.zoom}
  }
  change(ratio:number,from:Pixel,to:Pixel=from){
    const anchor=this.world(from)
    this.factor=clamp(this.factor*ratio,1,7)
    this.resize(this.w,this.h)
    this.center.x=anchor.x-(to.x-this.w*.5)/this.zoom
    this.center.z=anchor.z-(to.y-this.h*.5)/this.zoom
    this.constrain()
  }
  focus(p?:Point){
    this.factor=p?4.4:1
    this.center={x:p?.x??480,z:p?.z??36}
    this.resize(this.w,this.h)
  }
  /** Fill the frame edge-to-edge (the square city cropped top/bottom on a
   * wide screen) instead of fitting it with dead ocean on both sides.
   * Zooming out to factor 1 still returns the whole-city overview. */
  cover(){
    const fit=min(this.w/1362,this.h/1392),fill=max(this.w/1362,this.h/1392)
    this.factor=clamp(fill/max(fit,.0001),1,7)
    this.center={x:480,z:36}
    this.resize(this.w,this.h)
  }
}
