import { Vector3 } from 'three'
import { abs, clamp, cos, max, min, PI, sin, smooth, sq, TAU } from '../core/math'
import { accessLayout } from '../sim/access'
import { carSpecs, proportions } from '../sim/car-specs'
import type { RoofFinish } from '../sim/car-specs'
import { models } from '../sim/vehicle'
import type { CarKind } from '../sim/vehicle'
import { type Batch, shade } from './mesh'
import type { Tint, UV, XYZ } from './mesh'

export interface Sections {
  body:Batch; trim:Batch; glass:Batch; metal:Batch; chrome:Batch; cabin:Batch; wind:Batch; lights:Batch; tail:Batch
  /** Body-coloured panels that swing: the bonnet skin and the boot lid. Built onto their
   * own pivots by car-model, so a sheet drawn here leaves the body when it is opened. */
  hood:Batch; boot:Batch
}
export interface Door {side:number;q:Sections}

export function panelKind(kind:CarKind){
  if(kind==='trail')return 'gauges'
  return kind==='coupe'||kind==='compact'||kind==='lander'||kind==='crossover'||kind==='hatch'||kind==='suv'||kind==='patrol'||
    kind==='evsedan'||kind==='evsuv'||kind==='evcompact'||kind==='turbohatch'||kind==='evtruck'||kind==='luxsuv'||kind==='supercar'||kind==='gtcoupe'||kind==='wagon'||kind==='van'||kind==='bus'||kind==='ambulance'
    ?'map':'radio'
}

/** Shoulder height of the pressed body, in metres. It is the published belt
 * line of the same reference car whose overall height sets the roof. */
export function bodyHeight(kind:CarKind) {
  return carSpecs[kind].belt
}

// Distances above the seat base. Shared by the mounted column and the
// full-detail wrist solver so changing an eye line cannot detach the hands.
// Every body puts the wheel at the same place relative to the driver's eye:
// about 22 cm below it and 37 cm ahead. That frames the rim across the lower
// cockpit with the instruments sitting cleanly inside its upper opening, the
// way a real column is placed, instead of looming at the bottom edge of the
// windscreen. The open car used to carry its own absolute offset, leaving
// every closed cabin's wheel hanging off the bottom of the view.
export function columnPosition(kind:CarKind,l=accessLayout(kind)){
  // The roadster's long, open cowl already framed its rim and instruments;
  // keep its own rest geometry, which sits slightly lower and further ahead.
  return kind==='cabrio'?{x:-.41,y:l.seatY+.405,z:-.45}:{x:-l.seatX,y:l.seatY+.48,z:l.seatZ-.52}
}
export function clusterPosition(kind:CarKind){
  const l=accessLayout(kind)
  return {x:-l.seatX,y:l.seatY+(kind==='cabrio'?.494:.482),z:min(l.front+.191,l.seatZ-.704)+.037}
}

// One shared body recipe per class. Every number comes from the real-vehicle
// spec in car-specs.ts (roof span, rake, bonnet drop, deck rise, waist inset,
// wheel gap, rocker, bumper beam, roof finish), so the silhouette and the
// collision envelope cannot drift apart. There are no per-kind geometry tables
// left here: a model only overrides the recipe where its reference car is
// genuinely a different proportion, and that override lives on its spec row.
export const tallBody=(kind:CarKind)=>proportions(carSpecs[kind]).tall

export function vehicleShape(kind:CarKind){
  const spec=carSpecs[kind],model=models[kind],l=accessLayout(kind),p=proportions(spec)
  const {radius}=model
  const {roofFront:front,roofBack:back,rearGlassFoot:end,tumble:rake,drop,rise,inset}=p
  const open=p.open,sport=p.sport,big=p.tall,ev=p.ev
  const W=l.w,L=model.length*.5,H=spec.belt,A=model.wheelbase*.5
  const gap=p.recipe.gap,low=spec.sill,bumper=spec.bumper
  const arch=radius+gap
  const tail=H-(open?.195:big?.245:.18)
  const roof={front,back,end,half:W-.087-rake,y:model.height-(sport?.046:.066),
    peak:model.height+(sport?.032:0),crown:sport?.036:big?.029:.041}
  const nose=l.front-.046
  return {kind,model,l,W,L,H,A,radius,arch,low,bumper,tail,roof,nose,open,sport,big,ev,drop,rise,inset,
    finish:p.roof,style:p.style,recipe:p.recipe,bumperClass:p.bumperClass}
}
export type Shape=ReturnType<typeof vehicleShape>

// A fixed finish stays independent of the car's paint in every batch. The
// shared roof finish drives the material: body colour, panoramic glass,
// contrast panel or soft top. No kind checks are needed in the builders.
const roofFinishColour:Record<RoofFinish,number>={body:0xffffff,glass:0x151a21,contrast:0x1d2026,soft:0xd8c3a0}
export function roofSkin(q:Pick<Sections,'body'|'trim'>,s:Shape){
  if(s.finish==='body')return {skin:q.body,colour:0xffffff}
  return {skin:q.trim,colour:roofFinishColour[s.finish]}
}

// Keep the mounting positions and the outline shared across all distances.
export function mirrorMount(s:Shape,d:number){
  const {big,sport,W,H,l}=s
  // Mirror heads sit narrower on the door: the old 99/130 mm stand-off plus the
  // housing half-width put the outer edge ~0.2 m per side past the flank, which
  // made the car 0.40 m wider than its reference and read as blocky ears.
  const x=d*(W+(big?.072:.046)),y=H+(big?.188:sport?.099:.129)
  const z=l.front+(sport?.23:.173)
  const u=big?.144:sport?.114:.104,h=big?.093:sport?.052:.061
  return {x,y,z,u,h}
}

// Both ends use +Z as their outward axis. Keep the radius and face depth
// at distance, sampling the turns with fewer corners and shorter returns.
export function bumperLine(s:Shape,dy:number,offset:number,steps:number){
  const {W,big,sport,bumper:y}=s
  const radius=big?.192:sport?.304:.252
  const x=W-radius-.012,depth=big?.034:.028
  const r=radius+offset,points:XYZ[]=[]
  for(const d of [-1,1]){
    const half:XYZ[]=[]
    for(let i=0;i<=steps;i++){
      const a=i*PI/(2*steps)
      half.push([d*(x+sin(a)*r),y+dy,depth-radius+r*cos(a)])
    }
    // On a short overhang the bumper return ends before the wheel well.
    const end=min(.422,s.L-s.A-s.arch-.016)
    const inner=end===.422?.352:(end+radius-depth)*.5
    if(steps>=5)half.push([d*(x+r-.015),y+dy,-inner],[d*(x+r-.043),y+dy,-end])
    if(steps<5)half.push([d*(x+r-.021),y+dy,-min(.383,end)])
    points.push(...(d<0?half.reverse():half))
  }
  return points
}

/** Longitudinal stations of the outer wing. The broad shoulder overtakes
 * the waist near each axle and curls into the lamp panel at either end. */
export function station(s:Shape,z:number){
  const {W,H,L,A,low,drop,rise,inset,sport,big}=s
  const nose=smooth(L-(sport?.91:.72),L,-z),tail=smooth(L-.42,L,z)
  const flare=1-smooth(.09,.83,abs(abs(z)-A))
  const waist=1-smooth(.31,1.29,abs(z))
  const hip=smooth(.24,A,z)
  const curl=1-Math.sqrt(max(0,1-sq(clamp(1-(L-abs(z))/(big?.264:.351)))))
  const haunch=s.kind==='hardtop'?.76*smooth(.17,1.114,z)*(1-smooth(1.97,L,z)):
    s.kind==='muscle'?smooth(.36,1.313,z)*(1-smooth(1.765,L-.06,z)):0
  const w=W-inset*waist+.02*flare+.043*haunch-.024*nose-.012*tail-curl*(big?.093:.124)
  const top=H-drop*nose+rise*hip+.016*flare+.064*haunch-(sport?.012:.03)*tail-.024*curl
  const floor=low+.059*nose+.046*tail
  return {z,w,top,floor,waist,flare}
}

// Row-major indexed surface. Calculate the central tangents before splitting
// at a moving joint. Adjacent pieces then have identical reflections at rest.
const u=new Vector3(),v=new Vector3(),n=new Vector3(),t=new Vector3()
function tangent(out:Vector3,a:XYZ|undefined,b:XYZ,c:XYZ|undefined){
  out.fromArray(b)
  if(!a)return out.fromArray(c!).sub(t.fromArray(b))
  out.sub(t.fromArray(a)).normalize()
  if(c)out.add(t.fromArray(c).sub(n.fromArray(b)).normalize())
  return out
}
export function surface(batch:Batch,rows:XYZ[][],colors:Tint[],reverse=false,part?:(j:number)=>Batch){
  const last=rows.length-1,width=rows[0].length
  let previous:Batch|undefined
  function addStrip(b:Batch,j:number){
    const row=rows[j]
    for(let i=0;i<width;i++){
      const p=row[i]
      tangent(u,row[i-1],p,row[i+1])
      tangent(v,rows[j-1]?.[i],p,rows[j+1]?.[i])
      n.crossVectors(u,v).normalize()
      if(reverse)n.negate()
      b.vertex(...p,n.x,n.y,n.z,colors[i]??colors[0])
    }
  }
  for(let j=0;j<last;j++){
    const b=part?part(j):batch
    if(previous!==b)addStrip(b,j)
    const start=b.count-width
    addStrip(b,j+1)
    for(let i=0;i<width-1;i++){
      const a=start+i,c=a+width
      if(reverse)b.idx.push(a,c,c+1,a,c+1,a+1)
      else b.idx.push(a,a+1,c+1,a,c+1,c)
    }
    previous=b
  }
}

/** A shallow die-stamped fitting facing local +Z. The shoulders are bevelled
 * into a smaller face. Applied in a rotated Batch frame on the nose and sides.
 * Corners follow circular arcs so lenses, grilles and trims read as rounded
 * stampings; a positive `dome` swells the face into a convex lens. */
export function bezel(b:Batch,x:number,y:number,z:number,w:number,h:number,r:number,color:Tint,depth=.012,tilt=0,
  mapFace?:(u:number,v:number)=>UV,dome=0){
  const dx=w*.5,dy=h*.5
  r=min(r,dx*.985,dy*.985)
  const edge=min(r*.58,depth*.74)
  const segs=r>.0025?6:1
  const loop=(inset:number,d:number):XYZ[]=>{
    const a=dx-inset,c=dy-inset,k=max(0,r-inset*.66)
    const pts:XYZ[]=[]
    const corners:[number,number,number][]=[[-a+k,-c+k,PI],[a-k,-c+k,PI*1.5],[a-k,c-k,0],[-a+k,c-k,PI*.5]]
    for(const [cx,cy,a0] of corners){
      if(k<.0006){pts.push([x+cx,y+cy+cx*tilt,z+d]);continue}
      for(let s=0;s<=segs;s++){
        const ang=a0+s*PI*.5/segs
        const i=cx+cos(ang)*k,j=cy+sin(ang)*k
        pts.push([x+i,y+j+i*tilt,z+d])
      }
    }
    return pts
  }
  const outer=loop(0,-depth),face=loop(edge,0)
  const N=outer.length
  const wall=(i:number):XYZ=>{
    const fx=face[i][0]-x,fy=(face[i][1]-y)-(face[i][0]-x)*tilt
    const len=Math.hypot(fx,fy)||1,inv=1/Math.hypot(edge,depth)
    return [fx/len*depth*inv,fy/len*depth*inv,edge*inv]
  }
  const tone=(ny:number)=>shade(color,.48+.76*clamp(ny*.5+.5,0,1))
  for(let i=0;i<N;i++){
    const j=(i+1)%N
    const n0=wall(i),n1=wall(j)
    const k0=tone(n0[1]),k1=tone(n1[1])
    const p0=b.vertex(...outer[i],...n0,k0),p1=b.vertex(...outer[j],...n1,k1)
    const p2=b.vertex(...face[j],...n1,shade(k1,1.07)),p3=b.vertex(...face[i],...n0,shade(k0,1.07))
    b.idx.push(p0,p1,p2,p0,p2,p3)
  }
  if(!mapFace&&dome>0){
    const k=.58
    const inner=face.map(([px,py]):XYZ=>{
      const ox=px-x,oy=(py-y)-ox*tilt
      return [x+ox*k,y+oy*k+ox*k*tilt,z+dome*k]
    })
    const bias=dome/max(.012,min(dx-edge,dy-edge))
    const normal=(p:XYZ):XYZ=>{
      const ox=p[0]-x,oy=(p[1]-y)-ox*tilt
      const nx=ox*bias,ny=oy*bias,l=1/Math.hypot(nx,ny,1)
      return [nx*l,ny*l,l]
    }
    const ring=(pts:XYZ[],col:Tint)=>pts.map(p=>b.vertex(...p,...normal(p),col))
    const a=ring(face,color),c=ring(inner,shade(color,1.08))
    for(let i=0;i<N;i++){
      const j=(i+1)%N
      b.idx.push(a[i],a[j],c[j],a[i],c[j],c[i])
    }
    const tip=b.vertex(x,y+x*tilt,z+dome,0,0,1,shade(color,1.24))
    for(let i=0;i<N;i++)b.idx.push(c[i],c[(i+1)%N],tip)
    return
  }
  const first=b.count
  for(const p of face){
    if(!mapFace)b.vertex(...p,0,0,1,color)
    else{
      const uv=mapFace(.5+.5*(p[0]-x)/(dx-edge),.5+.5*(p[1]-y-(p[0]-x)*tilt)/(dy-edge))
      b.vertex(...p,0,0,1,color,...uv)
    }
  }
  for(let i=1;i<N-1;i++)b.idx.push(first,first+i,first+i+1)
}

// Plan outline of the pressed roof at a given station. Shared by the roof
// panel and the fabric top so both round into the pillars at the ends.
export function roofPlan(s:Shape,z:number){
  const {roof}=s
  const start=roof.front-.018,end=roof.back+.030
  const v=clamp((z-start)/(end-start),0,1)
  const vv=abs(v-.5)*2
  return {v,hw:roof.half+.033-.023*vv*vv,
    round:.034*(1-smooth(0,.09,min(v,1-v))),
    cam:.024*vv*vv+.011*(1-smooth(0,.085,min(v,1-v)))}
}

// A circular lens, or a metal ring that slopes inwards around it.
export function optic(b:Batch,x:number,y:number,z:number,r:number,colour:number,n:number,hole=0,depth=0){
  const base=b.count
  for(let i=0;i<n;i++){
    const a=i*TAU/n,u=cos(a),v=sin(a)
    const j=base+i,k=base+(i+1)%n
    b.vertex(x+u*r,y+v*r,z,0,0,1,colour)
    if(hole)b.idx.push(j,k,k+n,j,k+n,j+n)
    else b.idx.push(j,k,base+n)
  }
  if(!hole)b.vertex(x,y,z,0,0,1,colour)
  else for(let i=0;i<n;i++){
    const a=i*TAU/n
    b.vertex(x+cos(a)*hole,y+sin(a)*hole,z-depth,0,0,1,colour)
  }
}

// A shallow strip with a sloped centre line. No back faces are needed for
// inlaid trim and optical elements.
export function accent(b:Batch,x:number,y:number,z:number,w:number,h:number,color:Tint,tilt=0){
  const a=x-w*.5,c=x+w*.5,l=y-tilt*w*.5,r=y+tilt*w*.5
  b.quad([a,l-h*.5,z],[c,r-h*.5,z],[c,r+h*.5,z],[a,l+h*.5,z],color,0,0,1,1,shade(color,1.23))
}
