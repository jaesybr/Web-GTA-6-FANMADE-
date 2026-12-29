import * as T from 'three'
import {abs,clamp,cos,floor,hypot,max,min,PI,Random,sin,smooth,TAU} from '../core/math'
import type {Glazing,Pane,PaneRange,Puncture} from '../sim/glass'
import type {Vehicle} from '../sim/vehicle'

const atan2=Math.atan2

/**
 * How broken glass actually looks, painted onto the sheet that was hit.
 *
 * The old pass built its cracks as a few ribbons and a coarse vertex-alpha hole. At
 * the distance a player stands from a car that is a handful of straight spokes around
 * a jagged ring, and at any distance the hole itself is a staircase of ten-centimetre
 * cells — the two reasons a shot window read as a low-poly decal instead of glass.
 *
 * Real glass gives two completely different pictures. A laminated windscreen is a
 * plastic sandwich: the round punches a conchoidal crater out of the struck face, the
 * interlayer holds the crushed plug in the opening, and a dense spider of radial and
 * concentric cracks spreads from it — with branches, stray hairlines and a halo of
 * frosted crumbs. A tempered side window dices end to end into thousands of small
 * polygonal cubes at once; it frosts over, holds together for a moment, and on the
 * next blow lets go of the whole sheet except for a jagged crown of cube-tipped
 * teeth still gripped by the rubber.
 *
 * Both pictures are drawn into a canvas at several hundred pixels per metre — long
 * before a 3D mesh would have enough triangles to say the same thing — and that
 * canvas is hung on a light mesh that samples the same bowed pane geometry the glass
 * uses, so the picture follows every dent in a crash. The pane's own vertex alpha
 * still cuts the physical hole clean through to the cabin behind, on a much finer
 * grid than before.
 */

/** A glazing sheet read back out of the mesh it was drawn into. Sampling the mesh
 * rather than the pane's four corners means a crack follows the sheet as a crash
 * bows it, instead of floating where the glass used to be flat. */
class Sheet{
  n:T.Vector3
  width:number
  height:number
  constructor(public geo:T.BufferGeometry,public r:PaneRange,pane:Pane){
    const [a,b,,dd]=pane.corners
    this.width=hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2])
    this.height=hypot(dd[0]-a[0],dd[1]-a[1],dd[2]-a[2])
    this.n=cross(pane)
  }
  /** Bilinear in the cell holding (fu,fv), matching Batch.grid's own vertex layout. */
  at(fu:number,fv:number,out:T.Vector3){
    const {start,cols,rows}=this.r,p=this.geo.getAttribute('position')
    const i=clamp(fu)*cols,j=clamp(fv)*rows
    const i0=min(cols-1,floor(i)),j0=min(rows-1,floor(j)),tu=i-i0,tv=j-j0
    const wide=cols+1,k=start+j0*wide+i0
    const w0=(1-tu)*(1-tv),w1=tu*(1-tv),w2=tu*tv,w3=(1-tu)*tv
    out.set(p.getX(k)*w0+p.getX(k+1)*w1+p.getX(k+wide+1)*w2+p.getX(k+wide)*w3,
      p.getY(k)*w0+p.getY(k+1)*w1+p.getY(k+wide+1)*w2+p.getY(k+wide)*w3,
      p.getZ(k)*w0+p.getZ(k+1)*w1+p.getZ(k+wide+1)*w2+p.getZ(k+wide)*w3)
    return out
  }
}

/** The sheet's own face normal, from the corners it was drawn between. */
function cross(pane:Pane){
  const [a,b,,d]=pane.corners
  const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2]
  const vx=d[0]-a[0],vy=d[1]-a[1],vz=d[2]-a[2]
  const n=new T.Vector3(uy*vz-uz*vy,uz*vx-ux*vz,ux*vy-uy*vx)
  return n.lengthSq()<1e-12?new T.Vector3(0,1,0):n.normalize()
}

/** How deep the crown of surviving tempered glass reaches in from the rubber at a
 * point on a shattered pane, in metres. Shared by the vertex cut and the painted rim
 * so the painted glints sit exactly on the edge the mesh actually leaves behind. */
function toothEdge(u:number,v:number,w:number,h:number,seed:number){
  const dl=u*w,dr=(1-u)*w,db=v*h,dt=(1-v)*h
  let s=0,len=1
  if(dl<=dr&&dl<=db&&dl<=dt){s=v*h;len=h}
  else if(dr<=db&&dr<=dt){s=v*h;len=h}
  else if(db<=dt){s=u*w;len=w}
  else{s=u*w;len=w}
  const corner=min(s,len-s)
  const n=sin(s*160+seed*.013)+.55*sin(s*377+seed*.0071)+.35*sin(s*823+seed*.021)+.25*sin(s*1410+seed*.004)
  // Corners keep more glass because the seal grips two flanges there.
  return clamp(.019+.0105*n+.013*(1-smooth(0,.085,corner)),.004,.052)
}

interface View{ctx:CanvasRenderingContext2D;cw:number;ch:number;sx:number;sy:number;px:number}

/** How far a ray heading `a` from (u,v) can run before reaching the frame, metres. */
function freeRunM(sheet:Sheet,u:number,v:number,a:number){
  const ca=cos(a),sa=sin(a)
  const tx=(ca>0?1-u:u)*sheet.width/max(.05,abs(ca))
  const ty=(sa>0?1-v:v)*sheet.height/max(.05,abs(sa))
  return min(tx,ty)
}

const pale=(alpha:number)=>`rgba(238,248,255,${alpha})`
const shade=(alpha:number)=>`rgba(8,15,21,${alpha})`

/** A crack is a gap first and a scatterer second: a dark slit with bright chipped
 * shoulders. Passing the path twice with slightly different width makes a hairline
 * read as depth instead of a white pencil stroke. */
function strokeLine(v:View,pts:{x:number;y:number}[],width:number,alpha:number,shadow=true){
  if(pts.length<2)return
  const {ctx}=v
  ctx.lineCap='round';ctx.lineJoin='round'
  const draw=(w:number,style:string,ox=0,oy=0)=>{
    ctx.beginPath()
    ctx.moveTo(pts[0].x+ox,pts[0].y+oy)
    for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i].x+ox,pts[i].y+oy)
    ctx.lineWidth=w;ctx.strokeStyle=style;ctx.stroke()
  }
  // A crack is a prism: one lip catches the light, the opposite lip goes dark
  // against it. Offsetting the two passes a fraction of a pixel is what makes a
  // hairline look cut into the sheet instead of drawn on top of it.
  if(shadow){
    draw(width+1.25,shade(alpha*.36),.55,.8)
    draw(width+.9,pale(alpha*.13),-.3,-.4)
  }
  draw(width,pale(alpha))
}

interface Spoke{pts:{x:number;y:number;m:number}[];reach:number}

function alongSpoke(sp:Spoke,r:number){
  const p=sp.pts
  if(!p.length||r<p[0].m||r>p[p.length-1].m)return null
  for(let i=1;i<p.length;i++){
    if(p[i].m>=r){
      const d=p[i].m-p[i-1].m,t=d<1e-7?0:(r-p[i-1].m)/d
      return {x:p[i-1].x+(p[i].x-p[i-1].x)*t,y:p[i-1].y+(p[i].y-p[i-1].y)*t}
    }
  }
  return p[p.length-1]
}

function branchOut(v:View,sheet:Sheet,q:Puncture,rng:Random,x:number,y:number,a:number,len:number,depth:number){
  // Coordinates here are metres relative to the impact on the sheet's face.
  const px=q.u*v.cw,py=(1-q.v)*v.ch
  let mx=x,my=y,ang=a
  const path:{x:number;y:number}[]=[{x:px+mx*v.sx,y:py-my*v.sy}]
  for(let guard=0,m=0;m<len&&guard<14;guard++){
    const step=min(rng.range(.004,.011),len-m)
    ang+=rng.range(-.16,.16)
    mx+=cos(ang)*step;my+=sin(ang)*step;m+=step
    const u=q.u+mx/sheet.width,vv=q.v+my/sheet.height
    if(u<.012||u>.988||vv<.014||vv>.986)break
    path.push({x:px+mx*v.sx,y:py-my*v.sy})
    if(depth>0&&rng.chance(.26)&&m<len*.55)
      branchOut(v,sheet,q,rng,mx,my,ang+(rng.chance(.5)?1:-1)*rng.range(.35,.8),(len-m)*rng.range(.3,.55),0)
  }
  if(path.length>1)strokeLine(v,path,depth?.62:.78,depth?.46:.6)
}

/**
 * One impact in a laminated windscreen: a conchoidal crater with a crushed plug, a
 * ring of radial cracks that fork and die against each other, and the incomplete
 * concentric webs that tie them together.
 */
function laminatedShot(v:View,sheet:Sheet,cell:number,q:Puncture){
  const {ctx}=v
  const rng=new Random(q.seed)
  const px=q.u*v.cw,py=(1-q.v)*v.ch
  const cone=.52
  const holeR=max(q.r*cone,cell*.55)
  let rim=Math.max(.05,q.r*6.2)
  // Frosted halo first: broken glass scatters light across a much wider disc than it loses.
  const haze=ctx.createRadialGradient(px,py,0,px,py,rim*v.px)
  haze.addColorStop(0,`rgba(226,242,250,${.3*q.sev})`)
  haze.addColorStop(.26,`rgba(208,231,244,${.19*q.sev})`)
  haze.addColorStop(.58,`rgba(196,222,238,${.075*q.sev})`)
  haze.addColorStop(1,'rgba(190,216,234,0)')
  ctx.fillStyle=haze;ctx.beginPath();ctx.arc(px,py,rim*v.px,0,TAU);ctx.fill()

  // Radial cracks. Angles start nearly even and are jittered hard: an even fan looks printed.
  const n=13+floor(q.sev*8)+(rng.chance(.45)?1:0)
  const gap=TAU/n
  const spokes:Spoke[]=[]
  for(let k=0;k<n;k++){
    const base=(k+rng.range(-.48,.48))*gap
    const free=freeRunM(sheet,q.u,q.v,base)
    const reach=min(free*.985,max(holeR*1.25,(.03+free*(.3+.68*q.sev))*rng.range(.36,1.1)))
    let ang=base,m=holeR*.8,mx=cos(base)*m,my=sin(base)*m
    const pts=[{x:mx,y:my,m}]
    for(let guard=0;guard<48&&m<reach;guard++){
      const step=min(rng.range(.006,.018),reach-m)
      ang+=rng.range(-.12,.12)+(rng.chance(.11)?rng.range(-.36,.36):0)+(base-ang)*.09
      mx+=cos(ang)*step;my+=sin(ang)*step;m+=step
      const u=q.u+mx/sheet.width,vv=q.v+my/sheet.height
      if(u<.01||u>.99||vv<.012||vv>.988)break
      pts.push({x:mx,y:my,m})
    }
    const sp:Spoke={pts,reach:m}
    spokes.push(sp)
    // A couple of forks along each run, some of which fork again.
    const forks=rng.int(0,q.sev>.55?3:2)
    for(let f=0;f<forks;f++){
      const at=rng.int(1,max(1,pts.length-2))
      const p=pts[at]
      if(!p||sp.reach-p.m<.016)continue
      const dir=atan2(pts[min(pts.length-1,at+1)].y-p.y,pts[min(pts.length-1,at+1)].x-p.x)
      const len=min(sp.reach-p.m,rng.range(.016,.085)*rng.range(.5,1.2))
      if(len>.012)branchOut(v,sheet,q,rng,p.x,p.y,dir+(rng.chance(.5)?1:-1)*rng.range(.3,.8),len,1)
    }
  }

  // Concentric webs: incomplete polygons threaded through the spokes.
  const sorted=spokes.map(s=>s.reach).sort((a,b)=>a-b)
  const outer=sorted[floor(sorted.length*.58)]??holeR*2.4
  const rings=clamp(floor(2+q.sev*3),2,5)
  for(let k=1;k<=rings;k++){
    const f=k/(rings+1)
    const radius=holeR*1.2+(outer-holeR)*Math.pow(f,.82)*1.05
    if(radius>outer*1.03)continue
    ctx.lineCap='round';ctx.lineJoin='round'
    ctx.beginPath()
    let pen=false
    for(let i=0;i<n;i++){
      const p0=alongSpoke(spokes[i],radius),p1=alongSpoke(spokes[(i+1)%n],radius)
      if(!p0||!p1||rng.chance(.3)){pen=false;continue}
      const mx=(p0.x+p1.x)*.5,my=(p0.y+p1.y)*.5,ml=hypot(mx,my)||1
      const bulge=radius*rng.range(.02,.13)
      const ax=px+p0.x*v.sx,ay=py-p0.y*v.sy
      const bx=px+p1.x*v.sx,by=py-p1.y*v.sy
      const qx=px+(mx+mx/ml*bulge)*v.sx,qy=py-(my+my/ml*bulge)*v.sy
      if(!pen){ctx.moveTo(ax,ay);pen=true}
      ctx.quadraticCurveTo(qx,qy,bx,by)
    }
    const w=.55+(1-f)*.24
    ctx.lineWidth=w+1.1;ctx.strokeStyle=shade(.24+(1-f)*.08);ctx.stroke()
    ctx.lineWidth=w;ctx.strokeStyle=pale(.34+(1-f)*.26);ctx.stroke()
  }

  // Draw the radials over the webs. A real web is not one pen weight: some
  // spokes have taken the whole load and are near opaque, others are a whisper.
  for(const sp of spokes){
    const path=sp.pts.map(p=>({x:px+p.x*v.sx,y:py-p.y*v.sy}))
    strokeLine(v,path,rng.range(.78,1.22),rng.range(.58,.94))
  }

  // Crazing: hundreds of short hairlines and dust specks around the crater.
  const dust=floor(36+q.sev*100)
  for(let k=0;k<dust;k++){
    const a=rng.range(0,TAU),d=holeR*rng.range(.85,5.2)
    const x=px+cos(a)*d*v.sx,y=py-sin(a)*d*v.sy
    const len=rng.range(.003,.018)*(1+(holeR*3/Math.max(.02,d))*q.sev)
    const dir=a+rng.range(-1.1,1.1)
    ctx.beginPath();ctx.moveTo(x,y)
    ctx.lineTo(x+cos(dir)*len*v.sx,y-sin(dir)*len*v.sy)
    ctx.lineWidth=rng.range(.45,.85)
    ctx.strokeStyle=pale(rng.range(.16,.52)*(1-smooth(holeR*1.15,holeR*5.2,d)))
    ctx.stroke()
  }

  // Crushed conchoidal plug: a jagged white lens over the hole with concentric shells
  // and a dark parting ring where the plug sheared out of the sheet.
  const verts=26
  const rimPts:{x:number;y:number}[]=[]
  for(let i=0;i<verts;i++){
    const a=i*TAU/verts
    const rr=holeR*(1+.13*sin(a*3+q.seed*.011)+.085*sin(a*7+q.seed*.023)+.055*sin(a*13+q.seed*.017)+rng.range(-.06,.06))
    rimPts.push({x:px+cos(a)*rr*v.sx,y:py-sin(a)*rr*v.sy})
  }
  ctx.save()
  ctx.beginPath();ctx.moveTo(rimPts[0].x,rimPts[0].y)
  for(let i=1;i<rimPts.length;i++)ctx.lineTo(rimPts[i].x,rimPts[i].y)
  ctx.closePath();ctx.clip()
  const cr=ctx.createRadialGradient(px,py,holeR*v.px*.08,px,py,holeR*v.px*1.08)
  cr.addColorStop(0,'rgba(166,190,204,.34)')
  cr.addColorStop(.42,'rgba(214,233,244,.55)')
  cr.addColorStop(.76,'rgba(241,250,255,.88)')
  cr.addColorStop(1,'rgba(252,254,255,.96)')
  ctx.fillStyle=cr
  ctx.fillRect(px-holeR*v.sx*1.5,py-holeR*v.sy*1.5,holeR*v.sx*3,holeR*v.sy*3)
  // Conchoidal shells: partial arcs stepping inward from the lip.
  for(let h=0;h<3;h++){
    const rr=holeR*(.82-h*.23)
    ctx.beginPath()
    const a0=rng.range(0,TAU),span=rng.range(.9,1.8)*PI
    for(let s=0;s<=12;s++){
      const a=a0+span*s/12,wob=.94+.1*sin(a*3+h*1.7)
      const x=px+cos(a)*rr*wob*v.sx,y=py-sin(a)*rr*wob*v.sy
      if(s===0)ctx.moveTo(x,y);else ctx.lineTo(x,y)
    }
    ctx.lineWidth=.9;ctx.strokeStyle=shade(.24+h*.04);ctx.stroke()
    ctx.lineWidth=.6;ctx.strokeStyle=pale(.55-h*.08);ctx.stroke()
  }
  ctx.restore()
  // Dark parting ring, then the bright chipped lip.
  ctx.lineCap='round';ctx.lineJoin='round'
  ctx.beginPath();ctx.moveTo(rimPts[0].x,rimPts[0].y)
  for(let i=1;i<rimPts.length;i++)ctx.lineTo(rimPts[i].x,rimPts[i].y)
  ctx.closePath()
  ctx.lineWidth=2.1;ctx.strokeStyle=shade(.46);ctx.stroke()
  ctx.lineWidth=1.05;ctx.strokeStyle=pale(.95);ctx.stroke()
  // Powdered crumbs thrown clear of the lip.
  const crumbs=floor(28+q.sev*74)
  for(let k=0;k<crumbs;k++){
    const a=rng.range(0,TAU),d=holeR*rng.range(.95,2.6)*rng.range(.9,1.15)
    const x=px+cos(a)*d*v.sx + (rng.chance(.5)?1:-1)*rng.range(-.1,.1)*v.sx*5
    const y=py-sin(a)*d*v.sy + (rng.chance(.5)?1:-1)*rng.range(-.1,.1)*v.sy*5
    const s=rng.range(.6,2.3)*(1-d/(holeR*4))
    ctx.fillStyle=pale(rng.range(.25,.85))
    ctx.fillRect(x,y,Math.max(.6,s),Math.max(.6,s))
  }
}

/** A small pale fleck used for glass dust. */
function fleck(ctx:CanvasRenderingContext2D,x:number,y:number,r:number,alpha:number){
  ctx.fillStyle=pale(alpha)
  ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fill()
}

/**
 * Tempered glass: the whole sheet is diced into small irregular polygons. Drawn as a
 * true Voronoi partition over the pane, so the cubes have natural sizes, shared walls
 * and none of the straight graph-paper look of the old stipple. Edges are bucketed by
 * brightness and stroked in a few passes, and on a sheet that has let go only the
 * cubes still clinging to the seal are painted.
 */
function drawDice(v:View,sheet:Sheet,shots:Puncture[],cleared:boolean,goneSeed:number,rng:Random){
  const {ctx}=v
  const W=sheet.width,H=sheet.height
  // Tempered car glass dices into pebbles a centimetre or two across; anything
  // closer to three leaves tiles the size of playing cards on a door.
  const spacing=clamp(Math.sqrt(W*H/1150),.016,.032)
  const stepX=spacing,stepY=spacing*.866
  type Seed={x:number;y:number}
  const seeds:Seed[]=[]
  const cols=Math.ceil(W/stepX)+2,rows=Math.ceil(H/stepY)+2
  for(let j=-1;j<=rows;j++)for(let i=-1;i<=cols;i++){
    // Sparse gaps merge a few cubes into larger twins, which is how tempered glass breaks.
    if(rng.chance(.1))continue
    const x=(i+(j&1)*.5)*stepX+rng.range(-.3,.3)*stepX
    const y=j*stepY+rng.range(-.28,.28)*stepY
    if(x<-spacing*.1||x>W+spacing*.1||y<-spacing*.1||y>H+spacing*.1)continue
    seeds.push({x,y})
  }
  const inv=1/spacing,buckets=new Map<number,number[]>()
  const key=(gx:number,gy:number)=>(gx+1024)*4096+(gy+1024)
  for(let i=0;i<seeds.length;i++){
    const s=seeds[i],k=key(floor(s.x*inv),floor(s.y*inv))
    const list=buckets.get(k);if(list)list.push(i);else buckets.set(k,[i])
  }
  const remains=(x:number,y:number)=>{
    const u=x/W,vv=y/H
    if(u<0||u>1||vv<0||vv>1)return false
    const rim=min(min(u,1-u)*W,min(vv,1-vv)*H)
    return rim<toothEdge(u,vv,W,H,goneSeed)
  }
  const near=(x:number,y:number)=>{
    let w=0
    for(const q of shots){
      const dd=hypot(x-q.u*W,y-q.v*H)
      w=max(w,1-smooth(q.r*.7,max(.05,q.r*4.8),dd))
    }
    return w
  }
  // A sheet that has diced but not yet let go has gone milky and pearled all over:
  // the frost sits as a faint translucent film and the cube walls are small grey-
  // white flecks, just a little brighter around the strike. A sheet that has let go
  // keeps only the cubes still keyed into the rubber, and those are sharp, bright
  // and fairly sparse, so the classes are much stronger there.
  const classes=cleared?[
    {a:.34,w:.55,glow:.22,halo:1.7,segs:[] as number[][]},
    {a:.5,w:.64,glow:.26,halo:1.9,segs:[] as number[][]},
    {a:.68,w:.74,glow:.3,halo:2.1,segs:[] as number[][]},
    {a:.88,w:.86,glow:.34,halo:2.3,segs:[] as number[][]},
  ]:[
    {a:.08,w:.42,glow:.08,halo:1.3,segs:[] as number[][]},
    {a:.13,w:.46,glow:.1,halo:1.4,segs:[] as number[][]},
    {a:.2,w:.52,glow:.11,halo:1.5,segs:[] as number[][]},
    {a:.33,w:.6,glow:.13,halo:1.6,segs:[] as number[][]},
  ]
  if(!cleared){
    const wash=ctx.createLinearGradient(0,0,v.cw,v.ch)
    wash.addColorStop(0,'rgba(172,194,210,.04)')
    wash.addColorStop(.5,'rgba(206,224,236,.07)')
    wash.addColorStop(1,'rgba(180,201,216,.045)')
    ctx.fillStyle=wash;ctx.fillRect(0,0,v.cw,v.ch)
  }
  // Walls are shared by the two cubes either side; stroke each one once.
  const seen=new Set<string>()
  for(let si=0;si<seeds.length;si++){
    const s=seeds[si]
    let poly=[[0,0],[W,0],[W,H],[0,H]]
    const gx=floor(s.x*inv),gy=floor(s.y*inv)
    for(let by=-2;by<=2;by++)for(let bx=-2;bx<=2;bx++){
      const list=buckets.get(key(gx+bx,gy+by))
      if(!list)continue
      for(const oi of list){
        // Every neighbour clips this cell, not only the ones seeded after it:
        // clipping against half the neighbours leaves half the cells as huge
        // overlapping shards that pile up into a solid white pane.
        if(oi===si)continue
        const o=seeds[oi]
        const dx=o.x-s.x,dy=o.y-s.y
        if(dx*dx+dy*dy>spacing*spacing*6.4)continue
        // Half-plane closer to our own seed than to this neighbour.
        const mx=(s.x+o.x)*.5,my=(s.y+o.y)*.5
        const out:number[][]=[]
        for(let k=0;k<poly.length;k++){
          const p=poly[k],q=poly[(k+1)%poly.length]
          const dp=(p[0]-mx)*dx+(p[1]-my)*dy,dq=(q[0]-mx)*dx+(q[1]-my)*dy
          if(dp<=0)out.push(p)
          if((dp<0&&dq>0)||(dp>0&&dq<0)){
            const t=dp/(dp-dq)
            out.push([p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t])
          }
        }
        poly=out
        if(poly.length<3)break
      }
      if(poly.length<3)break
    }
    if(poly.length<3)continue
    if(!cleared){
      // Each surviving cube is a tiny lens: some face the light and go chalky,
      // some turn edge-on and darken, and most carry one brighter facet. Filling
      // the cells as well as drawing their walls is what turns the sheet from a
      // white wireframe into a frosted mosaic you can still almost see through.
      let cx=0,cy=0
      for(const p of poly){cx+=p[0];cy+=p[1]}
      cx/=poly.length;cy/=poly.length
      const prox=near(cx,cy)
      ctx.beginPath()
      ctx.moveTo(poly[0][0]*v.sx,v.ch-poly[0][1]*v.sy)
      for(let k=1;k<poly.length;k++)ctx.lineTo(poly[k][0]*v.sx,v.ch-poly[k][1]*v.sy)
      ctx.closePath()
      const tone=clamp(rng.range(.06,.22)+prox*.22,0,.5)
      ctx.fillStyle=rng.chance(.28)?shade(tone*.45):pale(tone)
      ctx.fill()
      if(rng.chance(.55)){
        const j=rng.int(0,poly.length-1),a0=poly[j],a1=poly[(j+1)%poly.length]
        const f=rng.range(.45,.85)
        ctx.beginPath()
        ctx.moveTo(cx*v.sx,v.ch-cy*v.sy)
        ctx.lineTo((cx+(a0[0]-cx)*f)*v.sx,v.ch-(cy+(a0[1]-cy)*f)*v.sy)
        ctx.lineTo((cx+(a1[0]-cx)*f)*v.sx,v.ch-(cy+(a1[1]-cy)*f)*v.sy)
        ctx.closePath()
        ctx.fillStyle=pale(rng.range(.12,.34)+prox*.16)
        ctx.fill()
      }
    }
    for(let k=0;k<poly.length;k++){
      const p=poly[k],q=poly[(k+1)%poly.length]
      const mx=(p[0]+q[0])*.5,my=(p[1]+q[1])*.5
      if(cleared&&!remains(mx,my))continue
      if(rng.chance(cleared?.08:.14))continue
      const ax=Math.round(p[0]*v.sx*20),ay=Math.round((v.ch-p[1]*v.sy)*20)
      const qx=Math.round(q[0]*v.sx*20),qy=Math.round((v.ch-q[1]*v.sy)*20)
      const ka=ax+','+ay+','+qx+','+qy,kb=qx+','+qy+','+ax+','+ay
      if(seen.has(ka)||seen.has(kb))continue
      seen.add(ka)
      const w=near(mx,my)
      const level=cleared?rng.range(.28,1):clamp(rng.range(.12,.48)+w*.62,0,1)
      if(!cleared&&rng.chance(.18)&&w<.25)continue
      const ci=level<.3?0:level<.5?1:level<.72?2:3
      classes[ci].segs.push([p[0]*v.sx,v.ch-p[1]*v.sy,q[0]*v.sx,v.ch-q[1]*v.sy])
    }
  }
  ctx.lineCap='round';ctx.lineJoin='round'
  for(const cls of classes){
    if(!cls.segs.length)continue
    const trace=(ox=0,oy=0)=>{
      ctx.beginPath()
      for(const g of cls.segs){ctx.moveTo(g[0]+ox,g[1]+oy);ctx.lineTo(g[2]+ox,g[3]+oy)}
    }
    if(cleared){
      trace(.5,.7);ctx.lineWidth=cls.w;ctx.strokeStyle=shade(cls.a*.26);ctx.stroke()
      trace();ctx.lineWidth=cls.w*cls.halo;ctx.strokeStyle=pale(cls.a*cls.glow);ctx.stroke()
    }else{
      trace();ctx.lineWidth=cls.w*cls.halo;ctx.strokeStyle=pale(cls.a*cls.glow);ctx.stroke()
    }
    trace();ctx.lineWidth=cls.w;ctx.strokeStyle=pale(cls.a);ctx.stroke()
  }
}

/** The crushed entry ring of a round through tempered glass, before the sheet lets go. */
function temperedHit(v:View,cell:number,q:Puncture){
  const {ctx}=v
  const rng=new Random(q.seed)
  const px=q.u*v.cw,py=(1-q.v)*v.ch
  const holeR=max(q.r*.46,cell*.52)
  const glow=Math.max(.035,q.r*3.9)
  const g=ctx.createRadialGradient(px,py,holeR*v.px*.55,px,py,glow*v.px)
  g.addColorStop(0,`rgba(245,252,255,${.72*q.sev})`)
  g.addColorStop(.24,`rgba(225,242,251,${.5*q.sev})`)
  g.addColorStop(.6,`rgba(204,228,242,${.18*q.sev})`)
  g.addColorStop(1,'rgba(196,220,236,0)')
  ctx.fillStyle=g;ctx.beginPath();ctx.arc(px,py,glow*v.px,0,TAU);ctx.fill()
  // Short radial shivers around the hole.
  const n=9+floor(q.sev*5)
  for(let k=0;k<n;k++){
    const a=(k+rng.range(-.35,.35))*TAU/n
    let m=holeR*rng.range(.7,1),x=px+cos(a)*m*v.sx,y=py-sin(a)*m*v.sy
    const path=[{x,y}]
    const reach=holeR*rng.range(1.4,3.6)
    for(let s=0;s<5&&m<reach;s++){
      const ang=a+rng.range(-.22,.22),step=holeR*rng.range(.22,.42)
      m+=step;x+=cos(ang)*step*v.sx;y-=sin(ang)*step*v.sy
      path.push({x,y})
    }
    strokeLine(v,path,.72,.62,false)
  }
  // Jagged transparent cone left in the opening: dark inner shadow, bright broken lip.
  const pts:{x:number;y:number}[]=[]
  const verts=18
  for(let i=0;i<verts;i++){
    const a=i*TAU/verts
    const rr=holeR*(1+.16*sin(a*3+q.seed*.013)+.1*sin(a*5+q.seed*.007)+rng.range(-.08,.08))
    pts.push({x:px+cos(a)*rr*v.sx,y:py-sin(a)*rr*v.sy})
  }
  ctx.beginPath();ctx.moveTo(pts[0].x,pts[0].y)
  for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i].x,pts[i].y)
  ctx.closePath()
  ctx.fillStyle='rgba(14,22,28,.24)';ctx.fill()
  ctx.lineWidth=2.2;ctx.strokeStyle=shade(.52);ctx.stroke()
  ctx.lineWidth=1.1;ctx.strokeStyle=pale(.95);ctx.stroke()
  // Cube dust packed around the rim.
  for(let k=0;k<floor(60+q.sev*80);k++){
    const a=rng.range(0,TAU),d=holeR*rng.range(1.1,4.1)
    const x=px+cos(a)*d*v.sx,y=py-sin(a)*d*v.sy
    const s=rng.range(.7,2.2)
    ctx.fillStyle=pale(rng.range(.2,.8)*(1-smooth(holeR*3.4,holeR*4.4,d)))
    ctx.fillRect(x-s*.5,y-s*.5,s,s)
  }
  fleck(ctx,px,py,1.1,.5)
}

/**
 * The crown of teeth left in the rubber when a tempered sheet lets go. Its inner edge
 * is the same curve the vertex cut follows, drawn as a sharp dark/bright ridge with
 * loose cube-tipped spurs sticking out of it.
 */
function shatteredRim(v:View,sheet:Sheet,goneSeed:number,rng:Random){
  const {ctx}=v
  const W=sheet.width,H=sheet.height
  const pts:{x:number;y:number}[]=[]
  const add=(u:number,vv:number,inwardX:number,inwardY:number)=>{
    const e=toothEdge(u,vv,W,H,goneSeed)*.92
    // `inward` is in uv-metre space, pointing from the frame into the pane.
    const x=(u*W+inwardX*e)*v.sx
    const y=v.ch-(vv*H+inwardY*e)*v.sy
    pts.push({x,y})
  }
  const N=Math.max(18,Math.round(W/.012)),M=Math.max(12,Math.round(H/.012))
  for(let i=0;i<=N;i++)add(i/N,0,0,1)
  for(let j=0;j<=M;j++)add(1,j/M,-1,0)
  for(let i=N;i>=0;i--)add(i/N,1,0,-1)
  for(let j=M;j>=0;j--)add(0,j/M,1,0)
  ctx.lineCap='round';ctx.lineJoin='round'
  ctx.beginPath();ctx.moveTo(pts[0].x,pts[0].y)
  for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i].x,pts[i].y)
  ctx.closePath()
  ctx.lineWidth=2.4;ctx.strokeStyle=shade(.44);ctx.stroke()
  ctx.lineWidth=1.15;ctx.strokeStyle=pale(.94);ctx.stroke()
  // Loose spurs on the inner edge, angled a few degrees into the opening, with
  // little cube tips still hanging off many of them.
  for(let k=0;k<floor((W+H)*42);k++){
    const i=rng.int(0,pts.length-1),p=pts[i]
    const cx=v.cw*.5,cy=v.ch*.5
    const dx=cx-p.x,dy=cy-p.y,dl=hypot(dx,dy)||1
    const a=atan2(dy,dx)+rng.range(-.8,.8)
    const len=rng.range(3,13)
    const path=[{x:p.x,y:p.y},{x:p.x+cos(a)*len*.55+rng.range(-1.2,1.2),y:p.y+sin(a)*len*.55+rng.range(-1.2,1.2)},
      {x:p.x+cos(a)*len,y:p.y+sin(a)*len}]
    strokeLine(v,path,rng.range(.6,.95),rng.range(.5,.92))
    if(rng.chance(.55)){
      const s=rng.range(2.1,4.8),f=rng.range(.25,.9)
      const x2=p.x+cos(a)*len*f,y2=p.y+sin(a)*len*f
      ctx.save();ctx.translate(x2,y2);ctx.rotate(rng.range(-.7,.7))
      ctx.fillStyle=shade(.34);ctx.fillRect(-s*.5+.6,-s*.5+.8,s,s)
      ctx.fillStyle=pale(rng.range(.55,.92));ctx.fillRect(-s*.5,-s*.5,s,s)
      ctx.restore()
    }
  }
}

function paint(sheet:Sheet,pane:Pane,range:PaneRange,shots:Puncture[],cleared:boolean,detail:number,cell:number){
  const canvas=document.createElement('canvas')
  const ppm=detail===2?600:380
  const cw=clamp(Math.round(sheet.width*ppm),160,1024)
  const ch=clamp(Math.round(sheet.height*ppm),112,768)
  canvas.width=cw;canvas.height=ch
  const ctx=canvas.getContext('2d')!
  ctx.clearRect(0,0,cw,ch)
  // A white whisper of alpha keeps mipmaps from pulling transparent texels toward black.
  ctx.fillStyle='rgba(238,247,255,.004)';ctx.fillRect(0,0,cw,ch)
  const v:View={ctx,cw,ch,sx:cw/sheet.width,sy:ch/sheet.height,px:(cw/sheet.width+ch/sheet.height)*.5}
  const goneSeed=shots.length?shots[0].seed:Math.round(sheet.width*1000+pane.id)
  const rng=new Random((goneSeed^0x2f6e2b1)+pane.id*977+17)
  if(!pane.tempered){
    for(const q of shots)laminatedShot(v,sheet,cell,q)
  }else{
    drawDice(v,sheet,shots,cleared,goneSeed,rng)
    if(cleared){
      shatteredRim(v,sheet,goneSeed,rng)
    }else{
      for(const q of shots)if(q.r>0||q.sev>.2)temperedHit(v,cell,q)
    }
  }
  const tex=new T.CanvasTexture(canvas)
  tex.colorSpace=T.SRGBColorSpace
  tex.anisotropy=8
  tex.needsUpdate=true
  return tex
}

/** A light mesh draped over the pane geometry, carrying the painted break. */
function overlay(sheet:Sheet,detail:number,tex:T.Texture){
  const cols=detail===2?18:9,rows=detail===2?10:5
  const g=new T.BufferGeometry()
  const pos:number[]=[],uv:number[]=[],idx:number[]=[]
  const p=new T.Vector3()
  const lift=.0036
  for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
    const u=i/cols,vv=j/rows
    sheet.at(u,vv,p)
    pos.push(p.x+sheet.n.x*lift,p.y+sheet.n.y*lift,p.z+sheet.n.z*lift)
    uv.push(u,vv)
  }
  const wide=cols+1
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const a=j*wide+i,b=a+1,c=a+wide+1,dd=a+wide
    idx.push(a,b,c,a,c,dd)
  }
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setIndex(idx)
  g.computeBoundingSphere()
  const mat=new T.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false,side:T.DoubleSide,
    opacity:1,toneMapped:true})
  mat.userData.own=true
  const m=new T.Mesh(g,mat)
  m.name='Fractures'
  m.renderOrder=3
  m.castShadow=false
  m.receiveShadow=false
  return m
}

/**
 * Rebuild every damaged sheet of one car. Only ever called when that car's glass or
 * dent record changes and never once a frame, because all of it is canvas painting
 * and string building.
 */
export function buildFractures(c:Vehicle,glazing:Glazing,
  parts:{mesh:T.Mesh,source:T.BufferGeometry}[],detail:number){
  const made:T.Mesh[]=[]
  for(const pane of glazing.panes){
    const range=glazing.ranges[pane.id]
    const part=parts.find(q=>q.mesh.name===pane.mesh)
    if(!part||!range)continue
    const mesh=fractureSheet(part,c,pane,range,detail)
    if(mesh){part.mesh.add(mesh);made.push(mesh)}
  }
  return made
}

/**
 * Rebuild one sheet. The hole is carved with vertex alpha on the sheet's own finer
 * grid, so you see clean through to the far side of the car, and the painted break
 * is hung off the glass, so it moves with the door it was fitted to.
 */
function fractureSheet(part:{mesh:T.Mesh,source:T.BufferGeometry},c:Vehicle,pane:Pane,range:PaneRange,detail:number){
  const geo=part.mesh.geometry as T.BufferGeometry
  const sheet=new Sheet(geo,range,pane)
  const whole=c.glass[pane.id]
  const shots:Puncture[]=[]
  for(const q of c.punctures)if(q.pane===pane.id)shots.push(q)
  if(!shots.length&&whole>.995)return null
  const cleared=pane.tempered&&whole<=.045
  const pos=geo.getAttribute('position'),src=part.source.getAttribute('color')
  // A template stores three floats per vertex. A hole needs a fourth, because three.js
  // only reads vertex alpha when the colour attribute has item size four, so the damaged
  // copy belonging to this car is what gets upgraded and never the shared template.
  let g=geo.getAttribute('color') as T.BufferAttribute
  if(g.itemSize!==4){
    g=new T.Float32BufferAttribute(new Float32Array(4*pos.count),4)
    geo.setAttribute('color',g)
  }
  const tinted=src.itemSize===4
  const {cols,rows,start}=range,wide=cols+1
  const cell=max(sheet.width/cols,sheet.height/rows)
  const cone=pane.tempered?.46:.52
  const goneSeed=shots.length?shots[0].seed:Math.round(sheet.width*1000+pane.id)
  // Carve first, because the painted overlay is sampled off the deformed sheet.
  for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
    const k=start+j*wide+i
    const fu=i/cols,fv=j/rows
    let hole=1,sag=0
    if(cleared){
      // The frame keeps a jagged crown of teeth; the middle of the sheet is gone.
      const rim=min(min(fu,1-fu)*sheet.width,min(fv,1-fv)*sheet.height)
      const edge=toothEdge(fu,fv,sheet.width,sheet.height,goneSeed)
      const feather=min(.007,cell*.2)
      hole=smooth(edge+feather,edge-feather,rim)
    }else{
      for(const q of shots){
        if(q.r<=0)continue
        const du=(fu-q.u)*sheet.width,dv=(fv-q.v)*sheet.height
        const dd=hypot(du,dv),ang=atan2(dv,du)
        const wob=1+.32*sin(ang*4.7+q.seed*.019)+.18*sin(ang*11.3+q.seed*.0043)+.1*sin(ang*23.1+q.seed*.009)
        // Laminated glass keeps its plug small; a tempered entry hole is smaller still
        // while the dicing sheet is still hanging in the frame.
        const e=max(q.r*cone*wob*(pane.tempered?1:.82+.34*(1-whole)),cell*.52)
        hole=min(hole,smooth(e,e*1.32,dd))
        sag=min(sag,-(1-smooth(q.r*1.3,q.r*5.6,dd))*q.sev*.014)
      }
    }
    if(sag)pos.setXYZ(k,pos.getX(k)+sheet.n.x*sag,pos.getY(k)+sheet.n.y*sag,pos.getZ(k)+sheet.n.z*sag)
    g.setXYZW(k,src.getX(k),src.getY(k),src.getZ(k),(tinted?src.getW(k):1)*hole)
  }
  pos.needsUpdate=true
  g.needsUpdate=true
  if(detail<1||!shots.length)return null
  const tex=paint(sheet,pane,range,shots,cleared,detail,cell)
  return overlay(sheet,detail,tex)
}
