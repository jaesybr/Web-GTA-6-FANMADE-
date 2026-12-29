import { cos, PI, sin, TAU } from '../core/math'
import type { Glazing, Pane, PaneRange, Vec3 } from '../sim/glass'
import type { Batch, XYZ } from './mesh'
import { roofPanel, roofPosts } from './coachwork'
import { accent, bezel, mirrorMount, roofSkin, station, surface } from './vehicle-shape'
import type { Door, Sections, Shape } from './vehicle-shape'

const black=0x15161b,seal=0x25252a,steel=0x585f68,bright=0x2c3138,paint=0xffffff,wire=0x8d949c

// Upholstery is shared by the cards, instruments and seat panels.
const palettes={
  // outer leather, insert, piping, dash, dash trim
  cabrio:[0x915337,0xe1b683,0xffdfa1,0x49312b,0x8f4a29],
  coupe:[0x322b30,0xab3028,0xea5337,0x22232a,0x4c4a4b],
  sedan:[0x60473a,0xb99678,0xe9c9a1,0x3d3230,0x88462c],
  suv:[0x413e3b,0xb1a894,0xe2ab62,0x353130,0x746056],
  truck:[0x352b28,0x805739,0xc9965e,0x2d2b2e,0x474343],
  limo:[0x633f34,0xe7d0ae,0xffdfa0,0x241d29,0x8b4c32],
  hatch:[0x273440,0x3aaf99,0xffd76a,0x252f38,0x53c6a9],
  muscle:[0x291916,0x9b3d24,0xffbd65,0x261b18,0x85452b],
  trail:[0x15404c,0xdfc298,0xffb832,0x142934,0x276176],
  crossover:[0x222838,0xb3a699,0x58e1ed,0x152637,0x24475a],
  hardtop:[0x201e23,0x972335,0xff6246,0x222026,0x4d3c44],
  lander:[0x2a3027,0xa58555,0xfcc373,0x25282b,0x645439],
  compact:[0x354053,0x929ba6,0x83b4fa,0x26303c,0x717f91],
  patrol:[0x1c2128,0x38414b,0x8493a1,0x222932,0x444a53],
  evsedan:[0x2b3138,0x8ea1b0,0xdfe6ea,0x1d2228,0x39424c],
  evsuv:[0x30353c,0x9aa68e,0xd8d2bd,0x20242a,0x3d444d],
  evcompact:[0x272c33,0x2fae8f,0x9de4cf,0x1b2026,0x333b44],
  turbohatch:[0x241a1a,0xd23b32,0xffb3a7,0x181518,0x2e262c],
  evtruck:[0x2c2f2a,0x8b8571,0xd3c6a4,0x1f211e,0x3c403a],
  luxsuv:[0x26222a,0xc7a06a,0xf0dcbd,0x181519,0x332e36],
  supercar:[0x191a1e,0xff7a1a,0xffc48f,0x121216,0x26282e],
  gtcoupe:[0x20262c,0x3f7f74,0xa8d8cf,0x161a20,0x2b343a],
  wagon:[0x33363b,0x8f8c84,0xcfc9ba,0x232629,0x40454b],
  van:[0x3a3e42,0xa9b0b6,0xe4e8ea,0x26292c,0x4a5056],
  bus:[0x2c3436,0x9db8b2,0xd8e2da,0x20262a,0x39464c],
  ambulance:[0x3a3e42,0xb8bcc0,0xeef0ee,0x26292c,0x4a5056],
}
export function upholstery(s:Shape){
  const [outer,insert,piping,dash,fascia]=palettes[s.kind]
  return {outer,insert,piping,dash,fascia}
}

/** Where the stalk leaves the bodywork. A sheared mirror swings on this point. */
export function stalk(s:Shape,d:number){
  const {big,W,H}=s
  return {x:d*(W-.105),y:H+.017,z:mirrorMount(s,d).z}
}

/**
 * The break line of a mirror stalk.
 *
 * `tip` is the end of the arm, which stays bolted to the car when the head is knocked
 * loose; `rope` is where the head's own hinge sits once the wiring has given, outboard
 * and below the arm so the housing can hang clear of it.
 */
export function shear(s:Shape,d:number){
  const {x,y,z,u}=mirrorMount(s,d)
  return {tip:{x:x-d*u*.42,y:y-.01,z:z+.022},rope:{x:d*u*.2,y:.018,z:-.008}}
}

function mirror(q:Sections,s:Shape,d:number,inside:boolean,arm?:Sections){
  const {big,open}=s
  const {x,y,z,u,h}=mirrorMount(s,d)
  const root=stalk(s,d),{tip}=shear(s,d)
  const finish=roofSkin(q,s)
  const colour=big?seal:open?bright:finish.colour
  const housing=big?q.trim:open?q.chrome:finish.skin
  // Tapered stalk and a turned-in rear face on each door. The stalk belongs to the body
  // when the head can part from it, so a torn mirror leaves the arm standing.
  ;(arm??q).trim.tube([root.x,root.y,root.z],[tip.x,tip.y,tip.z],big?.049:.036,seal,7,.026,false)
  if(arm){
    // The shoulder the stalk sheared out of, and the wiring that spans the break. Each
    // strand starts at the hinge itself, so it cannot part from the head it carries, and the
    // core is left pale among the dark sheaths or the bundle reads as one black smear.
    ;(arm.trim).box(tip.x-d*.014,tip.y+.004,tip.z,big?.052:.043,big?.044:.036,big?.058:.046,black)
    for(let i=-1;i<2;i++){
      const o=i*(big?.017:.013)
      q.trim.tube([tip.x,tip.y,tip.z],[(tip.x+x)*.52,(tip.y+y)*.52-.024,(tip.z+z)*.52+o],
        i?(big?.0095:.0085):.0115,i?seal:wire,4,0,false)
    }
  }
  housing.frame(x,y,z,-d*.179)
  housing.loft([[-h,u*.71,.047],[-h*.57,u,.073],[h*.51,u,.079],[h,u*.78,.061]],colour,12,open?.63:.34)
  housing.frame()
  q.trim.frame(x,y,z,-d*.179)
  bezel(q.trim,0,0,.084,2*u-.013,2*h-.01,h*.58,black,.034)
  q.trim.frame()
  q.chrome.frame(x,y,z,-d*.179)
  // Only the eight glass vertices in a driver cabin use negative V. The
  // sign of U selects the lane. Damage and door hinges move the same face.
  bezel(q.chrome,0,0,.088,2*u-.032,2*h-.026,h*.44,0xa3b5bc,.008,0,
    inside?(u,v)=>[d+u-.5,v-2]:undefined)
  q.chrome.frame()
  if(big){
    // A slim clear repeater on the outboard edge. The wide amber block read as a
    // marker lamp from an older market spec.
    q.metal.frame(x,y,z,PI-d*.179)
    accent(q.metal,-d*u*.42,.004,.081,u*.62,.009,0xdfe4e8)
    q.metal.frame()
  }
}

function card(q:Sections,s:Shape,d:number,leaf:Sections){
  const {l,W,H,open,big}=s
  const {outer,insert,piping,dash,fascia}=upholstery(s)
  const depth=l.back-l.front,mid=(l.front+l.back)*.5
  const x=d*(W-.146)
  // The sill belongs to the fixed floor and includes a brushed kick plate.
  q.trim.box(d*(W-.155),l.sill-.014,mid,.131,.04,depth+.016,seal)
  q.metal.box(d*(W-.153),l.sill+.009,mid,.089,.012,depth-.134,steel)
  for(const k of [-1,1])q.trim.plane(d*(W-.153+k*.023),l.sill+.016,mid,.008,depth-.221,black)
  for(const end of [-1,1]){
    const z=mid+end*(depth*.5+.023)
    q.cabin.box(x,(H+l.sill)*.5,z,.132,H-l.sill+.009,.047,seal)
    q.metal.box(d*(W-.104),H-.185,z,.053,.074,.049,steel)
    leaf.trim.box(x,(H+l.sill)*.5,z-end*.041,.035,H-l.sill+.009,.038,black)
  }
  for(const part of [leaf.cabin,leaf.trim,leaf.metal,leaf.chrome])part.frame(x,H,mid,-d*PI/2)
  const rise=H-l.sill
  const pull=d*depth*.132
  const arm=big?.299:.26
  leaf.cabin.box(0,-rise*.5,0,depth-.025,rise+.015,.036,outer)
  bezel(leaf.cabin,0,-.146,.032,depth-.132,.209,.045,insert,.017)
  bezel(leaf.cabin,0,-.064,.04,depth-.087,.048,.017,fascia,.016)
  accent(leaf.metal,0,-.086,.042,depth-.136,.008,open?bright:piping)
  // Inner grip and padded armrest track the existing hand targets.
  bezel(leaf.trim,pull,-.175,.042,.252,.093,.028,seal,.019)
  bezel(leaf.metal,pull,-.16,.056,.184,.034,.014,bright,.019,d*.042)
  leaf.cabin.loft([[-arm-.049,depth*.23,.036,d*.076,.037],[-arm-.012,depth*.298,.059,d*.05,.05],
    [-arm+.029,depth*.279,.046,d*.05,.056]],outer,8,.183)
  accent(leaf.cabin,d*.057,-arm+.004,.111,depth*.481,.009,piping)
  const y=-rise+.089
  bezel(leaf.trim,0,y,.049,depth-.14,big?.159:.121,.034,dash,.032)
  accent(leaf.cabin,d*.071,y+.039,.053,depth-.422,.015,outer)
  for(let i=-2;i<=2;i++){
    accent(leaf.trim,-d*(depth*.5-.201),y+.015*i,.054,.124-.005*i*i,.007,0x68666a)
  }
  leaf.cabin.box(0,.009,.004,depth-.006,.054,.118,outer)
  leaf.chrome.box(0,.038,-.037,depth-.006,.014,.029,open?bright:steel)
  for(const part of [leaf.cabin,leaf.trim,leaf.metal,leaf.chrome])part.frame()
}

function post(b:Batch,d:number,p:XYZ,t:XYZ,w:number,h:number,c:number){
  // Rounded rectangular section lofted between the two anchors.
  const ring=(x:number,y:number,z:number):XYZ[]=>{
    const n=10,pts:XYZ[]=[]
    for(let i=0;i<=n;i++){
      const a=i*TAU/n,cs=cos(a),sn=sin(a)
      pts.push([x+d*w*Math.sign(cs)*Math.pow(Math.abs(cs),.62),y,
        z+h*Math.sign(sn)*Math.pow(Math.abs(sn),.62)])
    }
    return pts
  }
  surface(b,[ring(...p),ring(...t)],[c],d>0)
}

// Matte ceramic frit framing a glass sheet. Drawn on the trim batch over the
// pane so the glazing stays a single undamaged quad for cracks and privacy film.
function frit(b:Batch,a:XYZ,bb:XYZ,c:XYZ,e:XYZ,out:XYZ,band=.026,radius=.062){
  const e1:XYZ=[bb[0]-a[0],bb[1]-a[1],bb[2]-a[2]]
  const e2:XYZ=[e[0]-a[0],e[1]-a[1],e[2]-a[2]]
  const w=Math.hypot(...e1),h=Math.hypot(...e2)
  if(w<.08||h<.07)return
  const n:XYZ=[e1[1]*e2[2]-e1[2]*e2[1],e1[2]*e2[0]-e1[0]*e2[2],e1[0]*e2[1]-e1[1]*e2[0]]
  const len=Math.hypot(...n)||1
  n[0]/=len;n[1]/=len;n[2]/=len
  const flip=n[0]*out[0]+n[1]*out[1]+n[2]*out[2]<0
  if(flip){n[0]=-n[0];n[1]=-n[1];n[2]=-n[2]}
  const lift=.005
  const P=(u:number,v:number):XYZ=>{
    const mx=Math.max(u,v),mn=Math.min(u,v),k=Math.abs(u-v),src=u>v?bb:e
    return [a[0]*(1-mx)+c[0]*mn+src[0]*k+n[0]*lift,
      a[1]*(1-mx)+c[1]*mn+src[1]*k+n[1]*lift,
      a[2]*(1-mx)+c[2]*mn+src[2]*k+n[2]*lift]
  }
  const cu=Math.min(.28,band/w),cv=Math.min(.3,band/h)
  const ru=Math.max(.004,Math.min(radius/w,.5-cu)),rv=Math.max(.004,Math.min(radius/h,.5-cv))
  const segs=3,loop:[number,number][]=[]
  for(const [cx,cy,a0] of [[cu+ru,cv+rv,PI],[1-cu-ru,cv+rv,PI*1.5],
    [1-cu-ru,1-cv-rv,0],[cu+ru,1-cv-rv,PI*.5]] as const){
    for(let s=0;s<=segs;s++){
      const ang=a0+s*PI*.5/segs
      loop.push([cx+cos(ang)*ru,cy+sin(ang)*rv])
    }
  }
  const uv=new Map<number,number[]>()
  const add=(u:number,v:number)=>{
    const i=b.vertex(...P(u,v),...n,0x0d0e12)
    uv.set(i,[u,v])
    return i
  }
  const project=(u:number,v:number):[number,number]=>{
    const dx=u-.5,dy=v-.5
    let t=1e9
    if(dx>1e-6)t=Math.min(t,.5/dx);else if(dx<-1e-6)t=Math.min(t,-.5/dx)
    if(dy>1e-6)t=Math.min(t,.5/dy);else if(dy<-1e-6)t=Math.min(t,-.5/dy)
    return [.5+dx*t,.5+dy*t]
  }
  const iO=loop.map(([u,v])=>add(...project(u,v))),iI=loop.map(([u,v])=>add(u,v))
  const tri=(i0:number,i1:number,i2:number)=>{
    const [u0,v0]=uv.get(i0)!, [u1,v1]=uv.get(i1)!, [u2,v2]=uv.get(i2)!
    if(((u1-u0)*(v2-v0)-(v1-v0)*(u2-u0))*(flip?-1:1)>=0)b.idx.push(i0,i1,i2)
    else b.idx.push(i0,i2,i1)
  }
  const N=loop.length
  for(let i=0;i<N;i++){
    const j=(i+1)%N
    tri(iO[i],iO[j],iI[j]);tri(iO[i],iI[j],iI[i])
  }
  for(const [k,u,v] of [[0,0,0],[segs+1,1,0],[2*(segs+1),1,1],[3*(segs+1),0,1]] as const){
    const ic=add(u,v)
    for(let s=0;s<segs;s++)tri(ic,iO[k+s],iO[k+s+1])
  }
}

// Wrap the driver's side of the pressed A-pillars in the same upholstery
// as the dash. Follow the door seal up to the narrower roof return.
function pillarLiner(q:Sections,s:Shape,d:number){
  const {outer,dash}=upholstery(s)
  const strip=(x:number,y:number,z:number,lip:number):XYZ[]=>[
    [0,lip],[-.015,lip+.006],[-.03,lip+.003],[-.035,lip-.003],
    [-.037,lip-.002],[-.064,.036],[-.07,.021],[-.069,-.017],[-.057,-.025]
  ].map(([u,v])=>[d*(x+u),y,z+v])
  surface(q.cabin,[strip(s.W-.087,s.H-.033,s.nose,.087),
    strip(s.roof.half,s.roof.y+.008,s.roof.front,.072)],
    [black,seal,dash,black,outer,outer,dash,dash,black],d>0)
}

// Every sheet is drawn as a fine grid and reported back as a pane, so a bullet can
// find the window that is actually on screen and the fracture has real geometry to
// carve a hole in. Six ids: windscreen, rear screen, then the two doors and the two
// quarters, left before right, matching the order the damage model indexes.
function glass(q:Sections,s:Shape,door?:Door,inside=false):Glazing {
  const {H,W,l,roof,nose,model,open,big,kind}=s
  const {front,back,end,half:u}=roof
  const w=W-.087
  const hi=open?model.height:roof.y-.017,lo=H+.039
  const panes:Pane[]=[],ranges:Record<number,PaneRange>={}
  // A separate UV tile identifies the swept pane without splitting the
  // glass draw or changing the vertex indices used for damage.
  const tile=inside?2:0
  // Cell size, not cell count: a limo's coach glass is four times as long as a hatch's
  // quarter light and the same grid would leave holes too coarse for a bullet to fall in.
  // The grid is deliberately finer than a hand span: the vertex-alpha hole and the
  // jagged remnants of a shattered pane are carved on these vertices, and a coarse grid
  // turns every bullet hole into a staircase of huge triangles. About six centimetres
  // keeps the cut edge reading as broken glass while every sheet still follows a dent.
  const span=(a:XYZ,b:XYZ)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])
  const sheet=(b:Batch,mesh:'wind'|'door-wind',id:number,panel:[number,number],tempered:boolean,
    a:XYZ,p:XYZ,c:XYZ,d:XYZ,tint:number,u0=0,v0=0,u1=1,v1=1)=>{
    const cols=Math.max(7,Math.min(44,Math.round(Math.max(span(a,p),span(d,c))/.058)))
    const rows=Math.max(5,Math.min(20,Math.round(Math.max(span(a,d),span(p,c))/.058)))
    panes.push({id,mesh,panel,tempered,corners:[a,p,c,d] as [Vec3,Vec3,Vec3,Vec3]})
    ranges[id]={start:b.count,cols,rows}
    b.grid(a,p,c,d,tint,u0,v0,u1,v1,cols,rows)
  }
  sheet(q.wind,'wind',0,[0,1],false,[-w,lo,nose],[w,lo,nose],[u,hi,front],[-u,hi,front],
    open?0x4a6675:0x46616f,tile,0,tile+1,1)
  frit(q.trim,[-w,lo,nose],[w,lo,nose],[u,hi,front],[-u,hi,front],[0,.35,-1],open?.021:.03,open?.055:.09)
  q.trim.box(0,lo-.019,nose,2*w+.012,.055,.056,seal)
  if(open){
    q.chrome.tube([-u,hi,front],[u,hi,front],.024,bright,10)
    q.trim.box(0,hi-.016,front,2*u-.01,.023,.04,black)
  }else{
    const low=station(s,end).top+.012
    roofPanel(q,s)
    sheet(q.wind,'wind',1,[4,5],true,[-w,low,end],[w,low,end],[u,hi,back],[-u,hi,back],0x314a58,0,0,1,1)
    frit(q.trim,[-w,low,end],[w,low,end],[u,hi,back],[-u,hi,back],[0,.35,1],.028,.085)
    q.trim.box(0,low,end,2*w,.038,.049,black)
  }
  if(!inside){
    // Slim adjustable mirror with dark rim and reflective insert.
    const y=hi-(open?.072:.057),z=front+.09
    q.metal.tube([0,hi,front],[0,y,z],.012,seal,6,.009,false)
    bezel(q.trim,0,y,z,.247,.08,.023,black,.063)
    q.trim.frame(0,y,z-.045,PI)
    bezel(q.trim,0,0,.012,.227,.067,.02,seal,.027)
    q.trim.frame()
    bezel(q.chrome,0,y,z+.004,.217,.06,.013,0x93a3a8,.006)
  }
  for(const d of [-1,1]){
    const foot:XYZ=[d*w,lo,nose],top:XYZ=[d*u,hi,front]
    if(open){
      q.chrome.tube(foot,top,.036,bright,9,.027)
      q.trim.tube([d*(w-.026),lo,nose],[d*(u-.028),hi,front],.019,black,6,.014,false)
      continue
    }
    roofPosts(q,s,d)
    if(inside)pillarLiner(q,s,d)
    const leaf=door?.side===d?door.q:q
    const rear=station(s,end).top+.012
    const a:XYZ=[d*w,H+.029,l.front+.017],b:XYZ=[d*w,H+.029,l.back-.029]
    const c:XYZ=[d*u,hi-.022,l.back-.058],e:XYZ=[d*u,hi-.022,front+.049]
    sheet(leaf.wind,leaf===q?'wind':'door-wind',d<0?2:3,d<0?[2,2]:[3,3],true,
      a,b,c,e,0x38505e,0,0,1,1)
    frit(leaf.trim,a,b,c,e,[d,0,0],.028,.085)
    leaf.trim.tube(a,e,.022,seal,6,.024,false)
    leaf.trim.tube(e,c,.025,black,6,.024,false)
    post(leaf.trim,d,b,c,.023,.027,black)
    if(kind==='sedan')leaf.metal.tube([e[0]+d*.022,e[1],e[2]],[c[0]+d*.022,c[1],c[2]],.009,bright,5,.009,false)
    const join:XYZ=[d*w,H+.016,l.back+.014],lintel:XYZ=[d*u,hi-.009,l.back-.023]
    post(q.trim,d,join,lintel,.037,.039,seal)
    sheet(q.wind,'wind',d<0?4:5,d<0?[2,4]:[3,5],true,join,[d*w,rear,end],[d*u,hi,back],lintel,
      kind==='limo'?0x1d2d3a:0x2e4553,0,0,1,1)
    frit(q.trim,join,[d*w,rear,end],[d*u,hi,back],lintel,[d,0,0],.026,.075)
    q.chrome.tube(join,[d*w,rear,end],.019,big?steel:bright,6,.019,false)
    q.trim.tube(lintel,[d*u,hi-.009,back],.024,seal,6,.024,false)
    if(kind==='limo'){
      // Split the long rear glazing at the start of the coach door.
      for(const z of [.662,2.038]){
        post(q.trim,d,[d*w,H+.019,z],[d*u,hi,z-.018],.036,z<1?.061:.042,black)
        q.chrome.tube([d*(w+.04),H+.032,z],[d*(u+.04),hi-.021,z-.018],.009,bright,6,.009,false)
      }
      q.chrome.tube([d*(u+.025),hi-.004,l.back],[d*(u+.025),hi-.004,back],.013,bright,6,.013,false)
      q.chrome.tube([d*(u+.025),hi-.012,back],[d*(w+.029),rear,end],.013,bright,6,.013,false)
      leaf.chrome.tube([e[0]+d*.028,e[1],e[2]],[c[0]+d*.028,c[1],c[2]],.012,bright,6,.012,false)
    }
    if(kind==='compact'){
      // A fixed quarter-light behind the shorter rear door.
      post(q.trim,d,[d*w,H+.029,1.034],[d*(u+.009),hi,.798],.023,.034,seal)
      leaf.metal.tube([e[0]+d*.024,e[1],e[2]],[c[0]+d*.024,c[1],c[2]],.009,steel,6,.009,false)
    }
    if(kind==='lander'){
      post(q.body,d,[d*w,H+.017,1.31],[d*u,hi,1.27],.056,.079,paint)
      q.trim.tube([d*(w+.033),H+.041,1.342],[d*(w+.033),H+.041,end],.023,seal,6)
    }
    if(kind==='crossover'){
      post(q.trim,d,[d*w,H+.017,1.207],[d*u,hi,1.074],.027,.034,seal)
      q.metal.tube([d*(u+.02),hi-.007,l.back],[d*(u+.02),hi-.007,back],.009,steel,6,.009,false)
    }
    if(kind==='suv'){
      // The D-pillar used to come down the quarter in bare body paint, which cut a
      // bright slab through the middle of the glass band. Blacked out so the side
      // reads as one continuous dark greenhouse.
      post(q.trim,d,[d*w,H,1.338],[d*u,hi,1.31],.041,.061,black)
      // Low integrated rails that sit in the roof edge instead of a basket
      // standing proud of it on four legs.
      const x=d*(u-.092),y=model.height
      const a=front+.19,b=back-.13
      for(const t of [a+.06,(a+b)*.5,b-.07])q.trim.loft([[y-.041,.03,.072,x,t],[y-.014,.023,.06,x,t],[y+.012,.017,.048,x,t]],seal,10,.7)
      q.trim.tube([x,y+.007,a],[x,y+.007,b],.015,seal,9)
      q.metal.tube([x,y+.018,a+.06],[x,y+.018,b-.06],.008,0x757579,6)
    }
  }
  return {belt:lo,panes,ranges}
}

export function entrances(q:Sections,s:Shape,door?:Door,inside=false,mirrors?:[Sections,Sections]){
  const {H,W,l,roof,nose}=s
  const glazing=glass(q,s,door,inside)
  const {outer,dash}=upholstery(s)
  for(const d of [-1,1]){
    const leaf=door?.side===d?door.q:q
    card(q,s,d,leaf)
    // Redirected into a batch of its own, a mirror can be bolted to a pivot and torn
    // off; otherwise it is welded into whatever the door or the body already draws. The
    // arm stays where it was, so only the head and its wiring come away.
    mirror(mirrors?mirrors[d<0?0:1]:leaf,s,d,inside,mirrors?leaf:undefined)
    for(const [a,b] of [[nose,l.front],[l.back,roof.end]]){
      const z=(a+b)*.5
      q.cabin.box(d*(W-.175),H-.197,z,.114,.403,b-a,dash)
      q.cabin.box(d*(W-.136),H+.008,z,.131,.055,b-a,outer)
      if(s.open)q.chrome.box(d*(W-.109),H+.038,z,.033,.014,b-a,bright)
    }
  }
  return glazing
}
