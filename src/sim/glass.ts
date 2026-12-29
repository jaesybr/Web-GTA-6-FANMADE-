import {abs,clamp,cos,max,min,sin,sqrt} from '../core/math'
import type {CarKind,Vehicle} from './vehicle'

const round=Math.round

export type Vec3=[number,number,number]

/**
 * One glazing sheet of a car kind, in the body's own coordinates: local −z is
 * the nose, +x is the driver's right, y is measured up from the frame origin.
 * The renderer fills these in while it draws the panes, so the geometry a
 * bullet tests against is literally the geometry that was drawn.
 */
export interface Pane{
  /** 0 windscreen, 1 rear screen, 2/3 front doors, 4/5 rear quarters. */
  id:number
  /** Which mesh of the mounted template carries this sheet. */
  mesh:'wind'|'door-wind'
  /** The two body panels whose crushing webs this pane in a crash. */
  panel:[number,number]
  /** Tempered side glass dices and falls; the laminated windscreen spiders and holds. */
  tempered:boolean
  corners:[Vec3,Vec3,Vec3,Vec3]
}

export interface PaneRange{start:number;cols:number;rows:number}

export interface Glazing{
  /** Shoulder height of the bodywork. A round landing below this struck metal, not glass. */
  belt:number
  panes:Pane[]
  /** Where each pane's grid sits inside its mesh, per built template. */
  ranges:Record<number,PaneRange>
}

const frames=new Map<string,Glazing>()
const canonical=new Map<CarKind,Glazing>()

/** Called once per built template. The plain outside copy of a kind is what the
 * ballistics use, since every variant draws the same sheets in the same places;
 * the per-variant records stay in the table so the fracture renderer can find a
 * pane's vertices inside the mesh it is deforming. */
export function registerGlazing(key:string,kind:CarKind,glazing:Glazing,primary=false){
  frames.set(key,glazing)
  if(primary)canonical.set(kind,glazing)
}
export const paneTable=(key:string)=>frames.get(key)
export const glazingFor=(kind:CarKind)=>canonical.get(kind)

export const paneCount=6
export const intactGlass=()=>Float32Array.from({length:paneCount},()=>1)

/** A recorded strike on one sheet, in that sheet's own 0..1 face space. */
export interface Puncture{
  pane:number
  u:number
  v:number
  /** 0 is a whisper of etching, 1 is a blown-out cone. */
  sev:number
  /** Radius of missing glass, metres. Zero leaves the sheet whole but webbed. */
  r:number
  seed:number
}

/**
 * A pane is drawn as a bilinear grid between its four corners: P(u,v) = a + u·e +
 * v·f + u·v·g, where a is the bottom-left corner, e runs along the sill, f up the
 * leading edge, and g is the twist that lets the top edge be shorter and raked
 * inward like a real side light. That twist is small but not zero, and a flat
 * plane fit to the corners rejects perfectly good hits near the top of a door.
 */
interface Face{a:Vec3;e:Vec3;f:Vec3;g:Vec3;ee:number;ef:number;ff:number;o:Vec3;n:Vec3}
const faces=new WeakMap<Pane,Face>()

/** Build the bilinear frame of a pane. The winding of a procedurally drawn sheet
 * is not guaranteed to be consistent between the body and the moving door leaf,
 * so the centre normal is pointed away from the car's own middle: that is outward. */
function faceOf(p:Pane):Face{
  let q=faces.get(p)
  if(!q){
    const [a,b,c,d]=p.corners
    const e:Vec3=[b[0]-a[0],b[1]-a[1],b[2]-a[2]]
    const f:Vec3=[d[0]-a[0],d[1]-a[1],d[2]-a[2]]
    const g:Vec3=[c[0]-b[0]-d[0]+a[0],c[1]-b[1]-d[1]+a[1],c[2]-b[2]-d[2]+a[2]]
    // Tangent axes at the middle of the sheet, and the normal across them.
    const ux=e[0]+g[0]*.5,uy=e[1]+g[1]*.5,uz=e[2]+g[2]*.5
    const vx=f[0]+g[0]*.5,vy=f[1]+g[1]*.5,vz=f[2]+g[2]*.5
    let nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx
    const nl=max(1e-6,sqrt(nx*nx+ny*ny+nz*nz))
    nx/=nl;ny/=nl;nz/=nl
    const o:Vec3=[a[0]+(e[0]+f[0]+g[0])*.5,a[1]+(e[1]+f[1]+g[1])*.5,a[2]+(e[2]+f[2]+g[2])*.5]
    if(nx*o[0]+ny*(o[1]-.6)+nz*o[2]<0){nx=-nx;ny=-ny;nz=-nz}
    q={a:[a[0],a[1],a[2]],e,f,g,ee:e[0]*e[0]+e[1]*e[1]+e[2]*e[2],
      ef:e[0]*f[0]+e[1]*f[1]+e[2]*f[2],ff:f[0]*f[0]+f[1]*f[1]+f[2]*f[2],o,n:[nx,ny,nz]}
    faces.set(p,q)
  }
  return q
}

/** Intersect a ray with the bilinear sheet. Returns the ray parameter and the
 * sheet's own (u,v), or null for a miss / an edge-on graze. */
function meetSheet(q:Face,ox:number,oy:number,oz:number,ix:number,iy:number,iz:number){
  const {a,e,f,g,o,n}=q
  // Start from the tangent plane at the sheet's middle, then Newton-refine the
  // three exact equations O + t·d = a + u·e + v·f + uv·g together.
  const dn=ix*n[0]+iy*n[1]+iz*n[2]
  if(abs(dn)<1e-7)return null
  let t=((o[0]-ox)*n[0]+(o[1]-oy)*n[1]+(o[2]-oz)*n[2])/dn
  let hx=ox+ix*t-a[0],hy=oy+iy*t-a[1],hz=oz+iz*t-a[2]
  const det=q.ee*q.ff-q.ef*q.ef
  if(abs(det)<1e-9)return null
  const he=hx*e[0]+hy*e[1]+hz*e[2],hf=hx*f[0]+hy*f[1]+hz*f[2]
  let u=(he*q.ff-hf*q.ef)/det,v=(hf*q.ee-he*q.ef)/det
  for(let k=0;k<5;k++){
    const rx=ox+ix*t-a[0]-u*e[0]-v*f[0]-u*v*g[0]
    const ry=oy+iy*t-a[1]-u*e[1]-v*f[1]-u*v*g[1]
    const rz=oz+iz*t-a[2]-u*e[2]-v*f[2]-u*v*g[2]
    if(rx*rx+ry*ry+rz*rz<1e-12)break
    const c0=[ix,iy,iz]
    const c1=[-(e[0]+v*g[0]),-(e[1]+v*g[1]),-(e[2]+v*g[2])]
    const c2=[-(f[0]+u*g[0]),-(f[1]+u*g[1]),-(f[2]+u*g[2])]
    const bx=-rx,by=-ry,bz=-rz
    const c12=[c1[1]*c2[2]-c1[2]*c2[1],c1[2]*c2[0]-c1[0]*c2[2],c1[0]*c2[1]-c1[1]*c2[0]]
    const D=c0[0]*c12[0]+c0[1]*c12[1]+c0[2]*c12[2]
    if(abs(D)<1e-10)return null
    const bxc2=[by*c2[2]-bz*c2[1],bz*c2[0]-bx*c2[2],bx*c2[1]-by*c2[0]]
    const c1xb=[c1[1]*bz-c1[2]*by,c1[2]*bx-c1[0]*bz,c1[0]*by-c1[1]*bx]
    t+=(bx*c12[0]+by*c12[1]+bz*c12[2])/D
    u+=(c0[0]*bxc2[0]+c0[1]*bxc2[1]+c0[2]*bxc2[2])/D
    v+=(c0[0]*c1xb[0]+c0[1]*c1xb[1]+c0[2]*c1xb[2])/D
  }
  return {t,u,v}
}

/**
 * The first intact sheet this segment crosses, or null.
 *
 * A glazing sheet is a thin two-sided surface: a round fired from inside the cabin
 * leaves through the same pane a round fired from the street enters by, so both
 * faces register. Crossing the far side of a car after a sheet has already been
 * blown out is a clean pass through the gap: sheets at or under the shattered
 * threshold are skipped rather than breaking the same window twice, and when
 * several intact sheets lie along one line the nearest crossing wins.
 */
export function paneStrike(c:Vehicle,x:number,y:number,z:number,dx:number,dy:number,dz:number){
  const frame=canonical.get(c.kind)
  if(!frame)return null
  const co=cos(c.h),sn=sin(c.h)
  const ox=(x-c.x)*co+(z-c.z)*sn,oz=(z-c.z)*co-(x-c.x)*sn,oy=y-c.y
  const ix=dx*co+dz*sn,iz=dz*co-dx*sn,iy=dy
  let best:{t:number;pane:Pane;u:number;v:number}|null=null
  for(const p of frame.panes){
    if(c.glass[p.id]<=.04)continue
    const hit=meetSheet(faceOf(p),ox,oy,oz,ix,iy,iz)
    if(!hit)continue
    const {t,u,v}=hit
    if(t<1e-5||t>1)continue
    if(oy+iy*t<frame.belt-.075)continue
    if(u<.012||u>.988||v<.016||v>.984)continue
    if(best&&best.t<=t)continue
    best={t,pane:p,u,v}
  }
  return best
}

/**
 * Where a struck pane's edge is nearest, so a radial crack running that way can
 * be allowed to reach the rubber instead of stopping short of it.
 */
export function edgeDistance(u:number,v:number){
  return min(u,1-u,v,1-v)
}

/**
 * A round landing on glass.
 *
 * Laminated and tempered glass fail completely differently, and getting that
 * backwards is the whole reason a shot window looks wrong. A windscreen is a
 * plastic sandwich: it takes a conical plug out of the struck face, stays in the
 * opening because the interlayer holds the fragments, and webs with a dense
 * spider that grows worse every time it is hit. Side and rear glass is tempered:
 * it is one blow or it is gone, dicing into thousands of pebbles that fall out of
 * the frame in a heap. So a windscreen loses a little integrity per round and a
 * window loses most of it in one.
 */
export function shootPane(c:Vehicle,pane:Pane,u:number,v:number,penetration:number){
  const id=pane.id
  const before=c.glass[id]
  if(before<=.04)return null
  const sev=clamp(pane.tempered?.72+penetration*.28:.3+penetration*.42)
  // A plug the size of a fist for a rifle through a windscreen; a saucer for a pistol.
  const r=pane.tempered?.055+penetration*.05:.028+penetration*.036
  const puncture:Puncture={pane:id,u,v,sev,r,seed:(c.id*733+id*97+round(u*997)+round(v*997))%2147483647}
  c.punctures.push(puncture)
  if(c.punctures.length>24)c.punctures.splice(0,c.punctures.length-24)
  c.glass[id]=clamp(before-(pane.tempered?.62+penetration*.38:.1+penetration*.16))
  c.glassRev++
  return {puncture,shattered:c.glass[id]<=.04,tempered:pane.tempered}
}

/**
 * A crushing of the bodywork around a pane. Panels only bend in a real crash, so
 * this is what webs the glass when a car is hit rather than shot at: the sheet
 * nearest the crushed corner goes first, and a heavy crush takes the whole side.
 */
export function stressPane(c:Vehicle,panel:number,side:number,amount:number){
  const frame=canonical.get(c.kind)
  if(!frame)return
  for(const p of frame.panes){
    if(p.panel[0]!==panel&&p.panel[1]!==panel)continue
    const strength=clamp(max(c.panels[p.panel[0]],c.panels[p.panel[1]]))
    if(strength<.2)continue
    // A windscreen and a rear screen span both flanks, so either end's crush webs
    // them. Side glass only fails on the struck side: nobody's left quarter window
    // shatters because someone hoonked the right door into a bollard.
    const sided=(p.panel[0]&1)===(p.panel[1]&1)
    if(sided&&(p.panel[0]&1)!==(side<0?0:1))continue
    const existing=c.punctures.filter(q=>q.pane===p.id).length
    if(existing>2)continue
    const seed=(c.id*311+p.id*151+round(strength*89))%2147483647
    const u=p.tempered?.3+.4*(((seed%997)/997)):.18+.64*(((seed%613)/613))
    c.punctures.push({pane:p.id,u,v:.28+.44*(((seed%419)/419)),
      sev:clamp(strength*(.42+amount*.7)),r:p.tempered&&strength>.72?.11+strength*.16:0,seed})
    c.glass[p.id]=clamp(c.glass[p.id]-strength*(p.tempered?.58:.14)*(.4+amount))
    if(c.punctures.length>24)c.punctures.splice(0,c.punctures.length-24)
  }
  c.glassRev++
}

/** Roughly how far a round has left after crossing a sheet, in the same 0..1
 * scale the pane damage model consumes. Rifle and shotgun keep most of their
 * energy through tempered glass; a pistol barely makes it through a windscreen. */
export function pierce(gun:string,pane:Pane,remaining:number){
  if(pane.tempered)return remaining*(gun==='rifle'?1:gun==='shotgun'?.86:.78)
  return remaining*(gun==='rifle'?.8:gun==='shotgun'?.5:.34)
}

export const glassLoss=(c:Vehicle,id:number)=>1-clamp(c.glass[id])
