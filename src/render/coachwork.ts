import { beachBadge, canvasTop } from './keyline'
import { torrenTrim } from './torren'
import { hardtopTrim } from './bravura'
import { fastback } from './riptide'
import { abs, clamp, cos, max, min, mix, PI, sin, smooth, sqrt, sq, TAU } from '../core/math'
import { type Batch, shade } from './mesh'
import type { XYZ } from './mesh'
import { accent, bezel, roofPlan, roofSkin, station, surface } from './vehicle-shape'
import type { Door, Sections, Shape } from './vehicle-shape'

const paint=0xffffff,iron=0x222429,silver=0x8b9298,black=0x111218,guard=0x33383f
// A modern flank is lit almost evenly: paint reads as one colour from sill to
// belt, with only a soft falloff into the rocker shadow and a gentle lift at the
// shoulder crease. The old .2-to-1 ramp painted the door in horizontal bands and
// was the strongest cartoon tell in every side view. Index 10 is the crease,
// matching the widest row of wing().
const flankFactors=[.58,.64,.70,.76,.82,.88,.93,.97,.99,1,1,.96,.93,.90,.88,.86,.84,.83,.82]
export const flankBase=flankFactors.map(k=>shade(paint,k))
// Tones for the subdivided shoulder roll (see mouldings): midpoint tones
// inserted from the crease (index 9) up, matching the inserted profile rows.
export const flankTones=flankFactors.flatMap((k,i,a)=>i>=9&&i<a.length-1?[shade(paint,k),shade(paint,(k+a[i+1])*.5)]:[shade(paint,k)])

// Leave a short return for the rolled edge of each end panel.
const rolledEnd=(s:Shape,z:number)=>abs(z)===s.L?z-Math.sign(z)*.014:z

function stations(s:Shape){
  const {L,A,l,arch,roof,nose}=s
  const marks=[-L,-L+.027,-L+.105,-L+.24,-L+.41,nose,l.front,-.58,-.18,.13,l.back,
    l.back+.161,roof.end,L-.41,L-.24,L-.105,L-.027,L]
  if(s.kind==='limo')marks.push(-1.841,-1.43,-1.16,.524,.662,.968,1.399,1.823,2.038)
  if(s.kind==='truck')marks.push(L-.145)
  if(s.kind==='crossover'||s.kind==='lander')marks.push(1.083)
  if(s.kind==='compact')marks.push(.971)
  if(s.kind==='suv')marks.push(1.21,1.78)
  if(s.sport)marks.push(L-.145,L-.075)
  for(const centre of [-A,A]){
    marks.push(centre-arch-.016,centre+arch+.016)
    for(let i=0;i<=24;i++)marks.push(centre-cos(PI*i/24)*arch)
  }
  // A dense station grid keeps the silhouette curved between the axles instead
  // of running straight from door cut to door cut. Critical marks (ends, cuts,
  // arch tangencies) always win over the regular grid.
  for(let z=-L;z<=L+.001;z+=.11)marks.push(z)
  const sorted=[...new Set(marks)].sort((a,b)=>a-b)
  const critical=new Set([-L,L,nose,l.front,l.back,roof.end])
  const out:number[]=[]
  for(const z of sorted){
    if(out.length&&z-out[out.length-1]<.045){
      if(critical.has(z))out[out.length-1]=z
      continue
    }
    out.push(z)
  }
  return out
}

// The lower flanks follow the wheel cut. Keep the belt crease continuous
// above each opening, even where there are only a few cm of painted metal.
// Nineteen rows trace a convex barrel into a tucked rocker and roll the
// shoulder over into the roof deck.
export function wing(s:Shape,z:number,d:number):XYZ[]{
  const {top,w,floor,waist,flare}=station(s,z)
  const distance=abs(abs(z)-s.A)
  const cut=distance<=s.arch+.00001
  const bottom=cut?s.radius+sqrt(max(0,sq(s.arch)-sq(distance))):floor
  const span=top-bottom
  const shoulderRise=(s.big?.006:.016)*smooth(-.35,s.A+.35,z)
  const shoulder=top-min(span*.51,(s.big?.133:.096)+min(.028,span*.044))+shoulderRise
  const tuck=(s.sport?.036:.017)*waist
  // The door between the openings is dished: the lower flank tucks in by up to
  // 16 mm mid-door and returns to the fender line at the arches, instead of
  // running as one straight slab from wheel to wheel. The shoulder line also
  // sweeps up very slightly toward the rear, as pressed flanks do.
  const between=smooth(-s.A+s.arch+.02,-s.A+s.arch+.34,z)*(1-smooth(s.A-s.arch-.34,s.A-s.arch-.02,z))
  const pocket=between*(s.sport?.010:s.big?.006:.016)
  const arch=cut?.017:0
  const turn=min(1,span/.24)
  const kick=smooth(s.arch,s.arch+.14,distance)
  const sh=shoulder-bottom
  const rows:[number,number][] =[
    [w-(cut?.005:.036+.037*kick),bottom],
    [w-(cut?.003:.028+.027*kick)+arch*.12,bottom+sh*.06],
    [w-(cut?.002:.02+.018*kick)+arch*.3,bottom+sh*.13],
    [w-(.018+tuck*.96+pocket)*turn+arch*.36,bottom+sh*.22],
    [w-(.015+tuck+pocket*.92)*turn+arch*.4,bottom+sh*.33],
    [w-(.013+tuck+pocket*.78)*turn+arch*.36,bottom+sh*.45],
    [w-(.011+tuck*.86+pocket*.58)*turn+arch*.28,bottom+sh*.57],
    [w-(.008+tuck*.6+pocket*.32)*turn+arch*.2,bottom+sh*.69],
    [w-.006*turn+arch*.14,bottom+sh*.8],
    [w-.0028*turn+arch*.08,bottom+sh*.9],
    [w,shoulder],
  ]
  const lift=top-shoulder
  // The upper facet rolls over the shoulder with a real radius: it stays near
  // full width just past the crease and then tucks inboard toward the deck.
  // The old near-linear inset made the whole upper flank a chamfered frustum.
  for(const g of [.14,.28,.42,.56,.7,.84,.94,1]){
    const inset=.112*Math.pow(g,1.5)*(.92+.08*g)
    rows.push([w-inset+flare*.004*(g>.9?1:0),shoulder+lift*g])
  }
  return rows.map(([x,y])=>[d*x,y,rolledEnd(s,z)])
}

// Height-sampled flank position, for parts that sit on the outer skin.
function wingX(s:Shape,z:number,y:number){
  const row=wing(s,z,1)
  if(y<=row[0][1])return row[0][0]
  for(let i=1;i<row.length;i++){
    if(y<=row[i][1]){
      const t=(y-row[i-1][1])/(row[i][1]-row[i-1][1]||1)
      return mix(row[i-1][0],row[i][0],t)
    }
  }
  return row[row.length-1][0]
}

function wheelWell(q:Sections,s:Shape,d:number,c:number){
  const {arch,radius,W,big}=s
  // Every kind now gets moulded dark cladding around the wheel. Body-coloured
  // round arches were one of the strongest period cues on the fleet; a matte
  // flared lip is what a 2020s crossover, saloon and full-size SUV all share.
  const lip=q.trim
  const rows:XYZ[][]=[]
  const shadeRows:XYZ[][]=[]
  const exposed=s.kind==='trail'||s.kind==='lander'
  const arc=exposed?.092:big?.049:.03
  for(let i=-1;i<=17;i++){
    const a=PI*min(16,max(0,i))/16
    const z=c-arch*cos(a)
    const {w,floor}=station(s,z)
    const edge=i<0||i>16
    const y=edge?floor:radius+sin(a)*arch
    const x=w-(edge?.042:0)
    const point=(width:number,k:number):XYZ=>[d*width,y+k*sin(a),z-k*cos(a)]
    rows.push([point(x+.001,0),point(x+(exposed?.078:big?.024:.019),arc*.29),
      point(x+(exposed?.072:big?.019:.015),arc*.74),point(x-.014,arc)])
    if(exposed&&!edge&&i%3===2){
      q.metal.tube(point(x+.065,arc*.54),point(x+.084,arc*.54),.01,0xa49271,6)
    }
    shadeRows.push([point(W-.284,0),point(x+.001,0)])
  }
  surface(lip,rows,[black,0x33373d,0x2c3036,iron],d<0)
  surface(q.trim,shadeRows,[black,iron],d<0)
  // Rolled arch lip and fender blister pressed out of the flank around the opening.
  const blister=q.trim
  const peak=exposed?.036:big?.014:.009
  const reach=exposed?.13:big?.072:.054
  const steps=[0,.2,.42,.66,.86,1],lift=[.24,.8,1,.74,.34,.03]
  const shY=wing(s,c,1)[10][1]
  const flare:XYZ[][]=[]
  for(let i=0;i<=16;i++){
    const a=PI*i/16,sa=sin(a),ca=cos(a)
    const room=shY-(radius+arch*sa)-.008
    const squeeze=sa>.12?max(.03,min(1,room/(sa*reach))):1
    const fade=smooth(0,.42,sa)
    const pts:XYZ[]=[]
    for(let k=0;k<steps.length;k++){
      const dr=reach*squeeze*steps[k]
      const zz=c-(arch+dr)*ca
      const yy=min(shY-.003,radius+(arch+dr)*sa)
      pts.push([d*(wingX(s,zz,yy)+peak*lift[k]*fade),yy,zz])
    }
    flare.push(pts)
  }
  surface(blister,flare,exposed?[0x1b1c1f,0x2c2e32,0x3b3d42,0x34363a,0x282a2d,iron]
    :[0x181a1e,0x24272c,0x2d3137,0x262a2f,0x1e2126,0x17191e],d<0)
  // Darken the space behind the tyre without filling the wheel opening.
  q.trim.frame(d*(W-.283),0,c,d*PI/2)
  const centre=q.trim.vertex(0,radius,0,0,0,1,black)
  for(let i=0;i<=18;i++){
    const angle=-.293+i*(PI+.586)/18
    q.trim.vertex((arch+.013)*cos(angle),radius+(arch+.013)*sin(angle),0,0,0,1,black)
    if(i)q.trim.idx.push(centre,centre+i,centre+i+1)
  }
  q.trim.frame()
}

// Variable crown with pressed-in character lines. The seam follows the
// actual bonnet instead of a straight line suspended above the paint.
function deck(q:Sections,s:Shape,marks:number[],front:boolean){
  const {L,sport,big,kind}=s
  const values=front?[1,.985,.955,.925,.862,.79,.70,.595,.463,.331,.20,.09,0]:[1,.965,.911,.84,.76,.654,.472,.36,.22,.08,0]
  // Midpoint-subdivided cross profile: the crown/crease functions below are
  // analytic in t, so denser samples cost triangles only where curvature is.
  const dense=values.flatMap((v,i,a)=>i<a.length-1?[v,(v+a[i+1])*.5]:[v])
  const samples=[...dense,...dense.slice(0,-1).reverse().map(v=>-v)]
  const rows=marks.map(z=>{
    const {top,w}=station(s,z)
    const extent=w-.112
    const roll=smooth(0,.32,L-abs(z))
    const bulge=front?(big?.034:sport?.026:.008):.006
    const seam=front?.862:.911
    const spoiler=sport&&!front?.05*smooth(L-.28,L-.075,z):0
    return samples.map((t):XYZ=>{
      const u=abs(t)
      // Shallow central valley between raised fender shoulders; sports and
      // utility bodies keep a power dome instead. The old positive crown
      // arched the centre above the shoulders and flattened the whole nose.
      const crown=-.022*(1-t*t)+bulge*(1-smooth(.47,.7,u))
      const crease=.014*(1-smooth(0,.085,abs(u-seam)))
      const trailing=spoiler*(1-smooth(.73,1,u))
      return [t*extent,top+(crown-crease)*roll+trailing,rolledEnd(s,z)]
    })
  })
  // The skin belongs to the panel, not the shell: drawing it into the body batch is
  // what would leave a painted membrane sitting over an open engine bay.
  const lid=front?q.hood:q.boot
  surface(lid,rows,[paint])
  const inner=lidSkin(lid,rows,front?.024:.034)
  if(front)bonnetBack(lid,s)
  else bootBack(lid,s)
  if(!front&&kind==='compact'){
    // A body-coloured return over the short deck.
    const at=L-.091
    lid.loft([[s.H-.018,.658,.079,0,at],[s.H+.049,.694,.079,0,at],
      [s.H+.066,.63,.037,0,at+.016]],paint,14,.16)
  }
  if(front&&kind==='hardtop')hardtopTrim(q.trim,s)
  if(kind==='muscle')fastback(lid,s,rows,front,0,q.body)
  if(front&&kind==='trail'){
    for(const d of [-1,1]){
      const x=d*(s.W-.211),z=-L+.337
      const y=station(s,z).top+.017
      lid.box(x,y,z,.07,.036,.144,iron)
      lid.box(x,y+.021,z,.031,.014,.093,silver)
    }
  }
  const seamVal=front?.862:.911
  const seamIdx=dense.reduce((best:number,v:number,i:number)=>Math.abs(v-seamVal)<Math.abs(dense[best]-seamVal)?i:best,0)
  for(const i of [seamIdx,rows[0].length-1-seamIdx]){
    const line:XYZ[][]=[]
    for(const row of rows){
      const [x,y,z]=row[i]
      if(L-abs(z)<.041)continue
      line.push([[x+.003,y+.0018,z],[x-.003,y+.0018,z]])
    }
    if(line.length>1)surface(lid,line,[0x282123])
  }
  if(front&&(sport||kind==='patrol')){
    // Set the louvres into the slanted panel between two bonnet ribs.
    // Follow its longitudinal samples as the bonnet rises over the axle.
    const point=(z:number,i:number,f:number,offset:number):XYZ=>{
      const j=rows.findIndex(row=>row[0][2]>=z)
      const a=rows[j-1],b=rows[j]
      const t=(z-a[0][2])/(b[0][2]-a[0][2])
      const at=(k:number)=>mix(mix(a[i][k],a[i+1][k],f),mix(b[i][k],b[i+1][k],f),t)
      return [at(0),at(1)+offset,z]
    }
    for(const i of [4,samples.length-6]){
      for(let j=0;j<5;j++){
        const z=(sport?-1.46:-1.59)+.051*j
        const f=.02+j*.025
        const strip=(at:number,h:number)=>[point(at,i,f,h),point(at,i,1-f,h)]
        surface(lid,[strip(z-.017,.002),strip(z+.01,.006),strip(z+.018,.002)],[iron,black])
      }
    }
  }
  return front?rows[0]:rows[rows.length-1]
}

/**
 * The pressed back of an opening panel, and the turn of edge that gives it thickness.
 *
 * A bonnet is not a painted membrane. Seen from below it is a shallow dish with a
 * rolled lip and a couple of cross ribs, and a boot lid is a deeper moulding with the
 * trim pressed into its middle. Without this the first thing an opened panel shows is
 * the engine through its own skin.
 */
function lidSkin(lid:Batch,rows:XYZ[][],thickness:number){
  const inner=rows.map(row=>row.map(([x,y,z]):XYZ=>[x-(x>0?.021:-.021),y-thickness,z]))
  surface(lid,inner,[shade(paint,.3)],true)
  // Every edge is drawn twice, wound both ways. The skirt faces out of the bay when the
  // panel is shut and into the light when it is up, and a one-sided face would simply
  // disappear from one of the two.
  const edge=shade(paint,.55)
  const m=rows[0].length
  for(const j of [0,rows.length-1]){
    const tone=[...Array(m)].map(()=>edge)
    for(const both of [false,true])surface(lid,[rows[j],inner[j]],tone,both)
  }
  for(const i of [0,m-1]){
    const pair:XYZ[][]=rows.map((row,j)=>[row[i],inner[j][i]])
    for(const both of [false,true])surface(lid,pair,[edge,edge],both)
  }
  return inner
}

/** Stamping, deadening and the catch on the inside of a bonnet. */
function bonnetBack(lid:Batch,s:Shape){
  const {L,nose}=s
  const {top,w}=station(s,nose-.04)
  // The underside sits 3-6 cm below the inner skin so the cross ribs and the
  // deadening pad can never print through a shallow valley pressed into the
  // outer bonnet. The old heights were placed for a positively crowned hood.
  const y=top-.088
  for(const z of [-L+.36,-L+.86,nose-.24]){
    const at=station(s,z)
    const bar=at.top-.062
    const height=.026
    lid.box(0,bar+height*.5,z,(at.w-.11)*2,height,.05,shade(paint,.55))
  }
  // A pad of bituminous deadening stuck to the middle of the panel. Its top
  // sits at least 2 cm under the lowest pressed valley of the skin.
  const padY=y-.012,padH=.016
  lid.box(0,padY,(nose-L)*.5,(w-.3)*1.5,padH,(L+nose)*.52,0x2e3238)
  // The catch the striker drops into, and the cable release that trips it.
  // Both follow the bonnet's local slope instead of the cowl's height.
  const catchZ=-L+.1,catchTop=station(s,catchZ).top
  lid.box(0,catchTop-.052,catchZ,.11,.05,.075,iron)
  const tube=(z:number)=>station(s,z).top-.068
  lid.tube([.20,tube(-L+.14),-L+.14],[-.16,tube(nose-.16),nose-.16],.008,black,5)
}

/** The pressing, the lock and the rubbers inside a boot lid. */
function bootBack(lid:Batch,s:Shape){
  const {L,roof,kind,style}=s
  const {top,w}=station(s,roof.end+.03)
  const end=L-.1
  // Trim-grey pressing rather than a deep body tint: the underside of a raised
  // lid is the one surface seen in full shade, and a .36 tint read as a hole.
  // Tailgates carry a fabric trim panel instead of painted metal.
  const tg=style==='hatch'||style==='suv'||style==='crossover'||style==='wagon'||style==='van'||style==='offroader'||kind==='evsedan'
  lid.box(0,top-.02,(roof.end+end)*.5,(w-.24)*1.6,.02,end-roof.end-.16,tg?0x3e3a34:shade(paint,.58))
  for(const fx of [-.28,0,.28])lid.box(fx*(w-.3),top-.038,(roof.end+end)*.5,.028,.014,end-roof.end-.3,shade(paint,.46))
  lid.box(0,top-.055,end,.105,.05,.07,iron)
  for(const d of [-1,1])lid.box(d*(w-.19),top-.045,end-.02,.05,.026,.05,0x101215)
}

/**
 * What a lifted bonnet shows.
 *
 * A modern bay is not the tangle of a sixties car: it is a tray of pressed steel painted
 * the car's own colour, a plastic engine cover hiding most of the block, an airbox over
 * one wheel arch and a battery over the other, with everything else tucked out of sight.
 * Getting that arrangement right matters more than part count, because it is what people
 * recognise as "the front of a car" the second the panel goes up.
 */
function engineBay(q:Sections,s:Shape){
  const {L,nose}=s
  const fz=-L+.085,bz=nose-.045
  const mid=(fz+bz)*.5,span=bz-fz
  const a=station(s,fz),b=station(s,bz)
  const half=min(a.w,b.w)-.085
  const deck=min(a.top,b.top)-.075
  // The tray: inner wings, a slam panel across the back, sealed floor under it all.
  // Every colour here is lifted a step from showroom black: a bay lives in the
  // shadow of its own lid, and near-black parts simply vanish into one void.
  for(const d of [-1,1]){
    q.body.box(d*(half+.012),deck-.055,mid,.05,.20,span-.02,paint)
    q.body.box(d*(half+.012),deck+.048,mid,.062,.016,span-.02,shade(paint,.82))
    // Inner wheel-arch hump beside the block, over the front tyre.
    q.trim.box(d*(half-.06),deck-.105,-s.A,.17,.13,.52,0x22262c)
  }
  q.body.box(0,deck-.05,bz+.012,half*2+.09,.19,.05,paint)
  q.trim.box(0,deck-.148,mid,half*2-.02,.03,span-.06,0x2f3339,0x3d4249)
  // Radiator across the front: core with slats, tanks top and bottom, a support
  // rail with its latch and sticker, and two fan shrouds behind it.
  q.metal.box(0,deck-.055,fz+.03,half*1.62,.19,.05,0x4a5057,0x596068)
  for(let i=0;i<5;i++)q.metal.box(0,deck-.115+i*.038,fz+.002,half*1.56,.012,.012,0x767e86)
  q.trim.box(0,deck+.045,fz+.03,half*1.62,.03,.07,0x20242a)
  q.trim.box(0,deck-.155,fz+.03,half*1.62,.03,.07,0x20242a)
  q.metal.box(0,deck+.062,fz+.03,half*1.66,.014,.075,0x33383f)
  q.metal.box(0,deck+.075,fz+.055,.08,.02,.025,0x9aa1a7)
  q.metal.box(.22,deck+.07,fz+.03,.13,.006,.05,0xc7a23a)
  q.metal.tube([half*.30,deck+.062,fz+.03],[half*.30,deck+.085,fz+.03],.02,0x9aa1a7,8)
  for(const d of [-1,1]){
    const fx=d*half*.38
    q.trim.ring(fx,deck-.055,fz+.085,.105,.02,0x262b31,[0,0,0],18,6)
    q.metal.tube([fx,deck-.055,fz+.07],[fx,deck-.055,fz+.10],.034,0x3c4147,10)
    for(let i=0;i<3;i++){
      const blade=1.05+i*TAU/3
      q.trim.box(fx+cos(blade)*.055,deck-.055+sin(blade)*.055,fz+.088,.075,.018,.01,0x30353c)
    }
  }
  // Top and bottom radiator hoses, engine side tank to block and gearbox.
  q.trim.tube([-half*.55,deck+.03,fz+.08],[-.20,deck+.01,mid-.16],.023,0x212429,8)
  q.trim.tube([half*.52,deck-.13,fz+.08],[.26,deck-.10,mid+.05],.021,0x212429,8)
  // Transverse block: cast sides, sump below, heat-shielded manifold in front,
  // gearbox and driveshaft down the near side, belt pulleys on the far end.
  q.metal.box(-.02,deck-.085,mid+.02,.68,.17,.40,0x565d64,0x6d747c)
  q.metal.box(-.02,deck-.175,mid+.02,.52,.06,.30,0x33373d)
  q.metal.box(-.02,deck-.07,mid-.20,.50,.11,.03,0x9aa1a7)
  for(let i=0;i<3;i++)q.metal.box(-.02,deck-.105+i*.035,mid-.218,half*.62,.013,.008,0x4a4f55)
  q.metal.box(.36,deck-.09,mid+.16,.20,.15,.30,0x6e757d,0x7d848d)
  q.trim.tube([.44,deck-.10,mid+.10],[half-.04,deck-.10,mid+.10],.034,0x1d2024,8)
  q.trim.tube([.44,deck-.10,mid+.10],[.52,deck-.10,mid+.10],.052,0x14161a,8)
  q.metal.tube([-.38,deck-.07,mid-.06],[-.43,deck-.07,mid-.06],.055,0x767e86,12)
  q.metal.tube([-.38,deck+.01,mid+.10],[-.42,deck+.01,mid+.10],.034,0x767e86,10)
  q.metal.tube([-.38,deck-.015,mid-.02],[-.415,deck-.015,mid-.02],.024,0x3c4147,8)
  q.trim.tube([-.43,deck-.025,mid-.07],[-.42,deck-.005,mid+.07],.011,0x14161a,6)
  q.trim.tube([-.42,deck-.005,mid+.07],[-.43,deck-.045,mid-.03],.011,0x14161a,6)
  // Stepped plastic cover with ribs, plenum and runners behind it, oil cap and
  // badge on top, loom along the back edge and the dipstick in the front face.
  q.trim.box(-.03,deck+.005,mid+.02,.58,.07,.34,0x262b31,0x32383f)
  for(let i=0;i<4;i++)q.trim.box(-.03,deck+.047,mid-.115+i*.09,.54,.016,.028,0x41474f)
  q.trim.box(-.03,deck+.038,mid+.175,.52,.05,.07,0x323840)
  for(let i=0;i<4;i++){
    const x=-.215+i*.14
    q.trim.tube([x,deck+.05,mid+.14],[x,deck-.005,mid+.20],.021,0x3d434b,6)
  }
  q.trim.tube([-.32,deck+.015,mid+.205],[.26,deck+.015,mid+.205],.013,0x14161a,6)
  q.trim.tube([-.20,deck+.055,mid-.10],[-.20,deck+.075,mid-.10],.033,0x14161a,10)
  q.metal.box(-.20,deck+.09,mid-.10,.04,.006,.04,0xc9a227)
  q.metal.box(-.03,deck+.058,mid-.13,.16,.006,.07,0x9aa1a7)
  q.metal.tube([.15,deck+.005,mid-.155],[.185,deck-.045,mid-.195],.009,0xc8a63a,5)
  q.trim.box(.15,deck+.018,mid-.15,.04,.014,.025,0xd8b13a)
  // Brake booster and reservoir against the cowl, the disc every bay is read by.
  q.trim.tube([-.28,deck+.02,bz-.10],[-.28,deck+.02,bz-.015],.105,0x262a30,14)
  q.trim.box(-.28,deck+.095,bz-.06,.09,.06,.12,0xb4bcae,0xc6cec0)
  q.trim.box(-.28,deck+.132,bz-.06,.05,.016,.06,0x1d2024)
  // Airbox over one arch with its duct running to the throttle body.
  q.trim.box(half-.20,deck-.03,bz-.24,.30,.16,.32,0x22252b,0x2c3138)
  q.trim.box(half-.20,deck+.052,bz-.24,.32,.014,.34,0x363c44)
  q.trim.tube([half-.24,deck-.01,bz-.42],[-.08,deck+.05,mid+.14],.048,0x24282e,8)
  // Battery, hold-down bar, terminals and a cable off the red post.
  const bx=-(half-.22),by=bz-.22
  q.trim.box(bx,deck-.06,by,.28,.17,.21,0x1d2126,0x272d34)
  q.metal.box(bx,deck+.032,by,.30,.014,.05,0x767e86)
  q.metal.box(bx-.07,deck+.05,by,.055,.035,.055,0xb9443c)
  q.metal.box(bx+.07,deck+.05,by,.055,.035,.055,0x14171b)
  q.metal.box(bx,deck-.06,by-.108,.13,.08,.008,0x9aa3ab)
  q.trim.tube([bx-.07,deck+.06,by],[bx-.16,deck-.02,by+.06],.014,0x7a2e28,6)
  // Coolant and washer bottles flanking the radiator, caps doing the talking.
  q.metal.box(-(half-.16),deck-.03,fz+.24,.13,.16,.16,0xa7b3aa,0xbcc6bd)
  q.trim.box(-(half-.16),deck+.058,fz+.24,.08,.025,.08,0x1d2024)
  q.trim.box(half-.16,deck-.04,fz+.24,.12,.14,.15,0x8e979e,0xa3adb2)
  q.trim.box(half-.16,deck+.038,fz+.24,.06,.025,.06,0x2456a8)
  // Strut towers at the back corners, raised enough to clear the tray rails,
  // each capped with a top plate, centre nut and three bolts.
  for(const d of [-1,1]){
    const x=d*(half-.13)
    q.metal.tube([x,deck-.07,bz-.13],[x,deck+.045,bz-.13],.075,shade(paint,.85),12)
    q.metal.tube([x,deck+.045,bz-.13],[x,deck+.062,bz-.13],.084,0x3c4147,12)
    q.metal.box(x,deck+.07,bz-.13,.032,.016,.032,silver)
    for(let i=0;i<3;i++){
      const ang=i*TAU/3+.4
      q.metal.box(x+cos(ang)*.052,deck+.068,bz-.13+sin(ang)*.052,.028,.016,.028,silver)
    }
  }
  // A second loom run low across the front of the block.
  q.trim.tube([-.30,deck-.16,mid-.10],[.24,deck-.15,mid-.12],.014,0x191c1f,6)
}

/** The cargo space under a boot lid. Two families share the shell:
 * notchbacks get a deep carpeted well behind the seatback bulkhead with the
 * spare flat on its floor and the parcel shelf over the front of it;
 * tailgate cars (hatch/SUV/wagon/van/off-roader, Model S liftback) get a
 * flat load bay running from the tailgate lip all the way to the rear
 * seatbacks — no fixed shelf blocking the view into it, headrests peeking
 * over the seatback trim panel. Depth is a real-car number (~0.5 m), not the
 * 16 cm tray this replaced. */
const bootSeatZ:Partial<Record<Shape['kind'],number>>={
  cabrio:.952,coupe:.948,suv:1.239,hatch:.94,muscle:1.24,trail:1.191,
  crossover:1.15,hardtop:1.225,lander:1.312,compact:.98,
}
function bootWell(q:Sections,s:Shape){
  const {L,roof,kind,style}=s
  const tg=style==='hatch'||style==='suv'||style==='crossover'||style==='wagon'||style==='van'||style==='offroader'||kind==='evsedan'
  const fz0=roof.end+.05,bz=L-.09
  const fz=tg?Math.min(fz0,(bootSeatZ[kind]??1.006)+.16):fz0
  const mid=(fz+bz)*.5,span=Math.max(.18,bz-fz)
  const a=station(s,fz),b=station(s,bz)
  const half=min(a.w,b.w)-.10,top=min(a.top,b.top)-.06
  const depth=kind==='supercar'?.26:s.open?.34:tg?(s.big?.6:.54):s.sport?.42:.48
  const floorY=Math.max(top-depth,s.low+.14)
  const wallH=Math.max(.12,top-floorY),midY=floorY+wallH*.5
  // Load floor.
  q.cabin.box(0,floorY-.03,mid,half*2-.06,.06,span-.04,0x575046,0x7a7264)
  for(let i=-1;i<=1;i++)q.cabin.box(0,floorY+.004,mid+i*span*.22,half*1.68,.006,.022,0x322e2a)
  // Front bulkhead: the seatback trim you face looking into the space.
  // Tailgate cars stop it below the headrests; notchbacks run it full height
  // under the parcel shelf, with the ski-hatch outline pressed into it.
  const bulkTop=tg?Math.min(top-.04,s.H+.02):top-.02
  const bulkH=Math.max(.1,bulkTop-floorY)
  q.cabin.box(0,floorY+bulkH*.5,fz+.025,half*1.85,bulkH,.05,0x5d554a,0x6b6357)
  if(tg){
    for(const d of [-1,1]){
      q.trim.box(d*half*.33,floorY+bulkH*.5,fz+.055,.014,bulkH-.1,.012,0x2e2a26)
      q.metal.box(d*half*.5,floorY+.17,fz+.055,.05,.03,.012,0x8b9298)
      q.metal.box(d*half*.18,floorY+.17,fz+.055,.05,.03,.012,0x8b9298)
    }
  }else{
    q.trim.box(0,floorY+bulkH*.45,fz+.055,half*.62,bulkH*.62,.012,0x3a352e)
    q.trim.box(0,floorY+bulkH*.45,fz+.058,half*.56,bulkH*.55,.006,0x453f36)
  }
  // Side walls, tail panel trim, pockets.
  for(const d of [-1,1]){
    q.cabin.box(d*(half-.03),midY,mid,.05,wallH,span-.06,0x575046)
    q.cabin.box(d*(half-.062),floorY+wallH*.45,mid+.03,.018,Math.min(.16,wallH*.4),span*.42,0x27231f)
  }
  q.cabin.box(0,midY,bz-.025,half*1.8,wallH,.04,0x3d3831)
  // Scuff plate and latch over the rear lip, rubber seal round the top.
  q.metal.box(0,top-.018,bz-.035,half*1.5,.018,.09,0x565d63)
  q.metal.box(0,top-.012,bz-.02,.07,.02,.045,0x9aa1a7)
  q.trim.box(0,top+.004,fz+.015,half*1.9,.016,.035,0x1d1b1a)
  q.trim.box(0,top+.004,bz-.015,half*1.9,.016,.035,0x1d1b1a)
  for(const d of [-1,1])q.trim.box(d*(half-.015),top+.004,mid,.035,.016,span,0x1d1b1a)
  // Wheel-arch intrusions sit AT the rear axle, not at the bulkhead.
  const az=clamp(s.A,fz+.28,bz-.28),archH=Math.min(.34,wallH*.62)
  for(const d of [-1,1])q.cabin.box(d*(half-.13),floorY+archH*.5,az,.22,archH,.62,0x2e2a26)
  if(!tg){
    // Parcel shelf across the front of the top (notchbacks only): underside
    // speaker grilles and the high-level brake light.
    const shelfD=Math.min(.30,span*.45),shelfZ=fz+shelfD*.5
    q.cabin.box(0,top-.012,shelfZ,half*1.72,.022,shelfD,0x4c463f,0x554f47)
    for(const d of [-1,1])q.cabin.tube([d*half*.45,top-.032,shelfZ],[d*half*.45,top-.02,shelfZ],.085,0x211f1d,12)
    q.trim.box(0,top-.026,shelfZ+shelfD*.5-.025,.24,.012,.04,0x8c2f2a)
    if(span>=.55){
      // Spare flat on the well floor amidships, rim and lugs up.
      const zs=mid,r=Math.min(.28,span*.36)
      q.metal.tube([0,floorY+.02,zs],[0,floorY+.09,zs],r,0x1f2124,18)
      q.metal.tube([0,floorY+.093,zs],[0,floorY+.111,zs],r*.57,0xaeb6bf,14)
      q.metal.tube([0,floorY+.114,zs],[0,floorY+.126,zs],r*.34,0x767e86,12)
      q.metal.tube([0,floorY+.128,zs],[0,floorY+.14,zs],.034,0xc3cad1,8)
      for(let i=0;i<5;i++){
        const ang=i*TAU/5+.3
        q.metal.box(cos(ang)*r*.22,floorY+.143,zs+sin(ang)*r*.22,.02,.008,.02,0x2b2f33)
      }
      // Tool roll strapped along the bulkhead and the case in the front corner.
      q.trim.tube([-.26,floorY+.07,fz+.14],[.26,floorY+.07,fz+.14],.036,0x5e2b24,8)
      q.trim.box(-(half-.19),floorY+.055,fz+.32,.23,.09,.18,0x232830,0x2d333b)
      q.trim.box(-(half-.19),floorY+.103,fz+.32,.24,.012,.19,0x1a1e24)
    }else{
      // Short deck: the load floor carries the flat kit instead.
      q.trim.box(-(half*.42),floorY+.03,mid,.36,.045,Math.min(.20,span*.7),0x232830,0x2d333b)
      q.trim.box(-(half*.42),floorY+.055,mid,.37,.01,Math.min(.21,span*.74),0x1a1e24)
      q.trim.box(half*.40,floorY+.03,bz-.11,.26,.045,.11,0x8c2f2a,0xa83a32)
      q.trim.box(half*.40,floorY+.055,bz-.11,.18,.012,.05,0xd8d3c8)
      q.trim.tube([-.14,floorY+.035,bz-.055],[.14,floorY+.035,bz-.055],.018,0xc9a227,8)
      q.trim.tube([.10,floorY+.035,bz-.055],[.16,floorY+.035,bz-.055],.024,0x1a1c1f,8)
    }
    if(kind==='limo')q.cabin.box(0,floorY+.07,fz+.30,.62,.13,.30,0x55483c)
  }else{
    // Tailgate bay: cover rolled at the seatbacks, D-rings in the floor
    // corners, a courtesy lamp on the left wall, flat kit at the lip.
    q.trim.tube([-half*.8,bulkTop+.035,fz+.1],[half*.8,bulkTop+.035,fz+.1],.035,0x2c2822,8)
    for(const d of [-1,1])for(const zz of [fz+.22,bz-.2])
      q.metal.box(d*half*.78,floorY+.012,zz,.08,.014,.055,0x9aa1a7)
    q.metal.box(-(half-.055),top-.14,fz+.34,.03,.05,.16,0xd8d5c8)
    q.trim.box(half*.40,floorY+.03,bz-.13,.26,.045,.11,0x8c2f2a,0xa83a32)
    q.trim.box(half*.40,floorY+.055,bz-.13,.18,.012,.05,0xd8d3c8)
    q.trim.tube([-.14,floorY+.035,bz-.07],[.14,floorY+.035,bz-.07],.018,0xc9a227,8)
  }
}



function cap(b:Batch,s:Shape,d:number,top:XYZ[]){
  const row=wing(s,d*s.L,1)
  const outer=[...row.slice(0,-1),...top,...wing(s,d*s.L,-1).reverse().slice(1)]
  const edge=outer.map(([x,y]):XYZ=>[x*.978,y-.017*smooth(s.H-.27,s.H-.09,y),d*s.L])
  // Nested inset rings instead of one fan to a centre point: a single fan
  // showed every spoke in the specular on the nose and tail. The rings shrink
  // toward the tail height, leaving only a small centre fan behind the lamps
  // and bumper where nobody can catch it in a highlight.
  const cy=s.H-.221
  const ring=(sx:number,sy:number,drop:number)=>outer.map(([x,y]):XYZ=>
    [x*sx,cy+(y-cy)*sy-drop*smooth(s.H-.25,s.H,y),d*s.L])
  const rings=[outer,edge,ring(.982,.9,.004),ring(.945,.72,.01),ring(.885,.5,.016)]
  const start=b.count,width=outer.length
  surface(b,rings,[paint],d<0)
  const factors=[1,.94,.84,.72,.62]
  for(let v=start;v<b.count;v++){
    const f=factors[Math.min(factors.length-1,Math.floor((v-start)/width))]
    for(let j=0;j<3;j++)b.col[v*3+j]*=f
  }
  const first=b.vertex(0,cy,d*s.L,0,0,d,shade(paint,.5))
  for(const [x,y,z] of rings[rings.length-1]){
    b.vertex(x,y,z,0,0,d,shade(paint,.52+.48*smooth(s.low,s.H,y)))
  }
  for(let i=0;i<width;i++){
    const a=first+1+i,c=first+1+(i+1)%width
    if(d===1)b.idx.push(first,a,c)
    else b.idx.push(first,c,a)
  }
}

function doorLine(q:Sections,s:Shape,d:number,z:number){
  const rim=wing(s,z,d)
  for(let i=1;i<rim.length;i++){
    const [x,y,a]=rim[i-1],[u,v,b]=rim[i]
    q.trim.quad([x+d*.0015,y,a-d*.004],[u+d*.0015,v,b-d*.004],
      [u+d*.0015,v,b+d*.004],[x+d*.0015,y,a+d*.004],0x1d1a1c)
  }
}

function mouldings(q:Sections,s:Shape,side:number,zs:number[],rows:XYZ[][],door?:Door){
  const {l,H,W,A,low,arch,big,kind,sport}=s
  const panel=door?.side===side?door.q:q
  const opening=(i:number)=>zs[i]>=l.front&&zs[i+1]<=l.back
  // Subdivide the shoulder roll (profile rows from the crease up) so the
  // flank's highlight rolls instead of stepping facet to facet.
  const smoothRows=rows.map(row=>{
    const out:XYZ[]=[]
    for(let i=0;i<row.length;i++){
      out.push(row[i])
      if(i>=9&&i<row.length-1){const a=row[i],b=row[i+1];out.push([(a[0]+b[0])*.5,(a[1]+b[1])*.5,(a[2]+b[2])*.5])}
    }
    return out
  })
  surface(q.body,smoothRows,flankTones,side<0,i=>opening(i)?panel.body:q.body)
  const length=2*(A-arch)-.055
  // Return the moving skin to the inner card on all four edges. The
  // aperture and its sill remain part of the car when the door swings.
  const inner=side*(W-.146)
  const leaf=rows.slice(zs.indexOf(l.front),zs.indexOf(l.back)+1)
  for(const end of [-1,1]){
    const rim=leaf[end<0?0:leaf.length-1]
    const edge=rim.map(([,y,z]):XYZ=>[inner,y,z-end*.019])
    surface(panel.body,[rim,edge],[0xa6a6a6],side!==end)
  }
  surface(panel.trim,leaf.map(row=>{
    const [x,y,z]=row[0]
    return [[x,y,z],[inner,y+.034,z],[inner,l.sill+.006,z]]
  }),[iron,black,black],side>0)
  surface(panel.body,leaf.map(row=>{
    const [x,y,z]=row[row.length-1]
    return [[x,y,z],[inner,H+.014,z]]
  }),[paint,0x999999],side<0)
  // Recessed sill at the fixed floor.
  q.trim.box(side*(W-.161),l.sill-.062,(l.back+l.front)*.5,.112,.125,l.back-l.front+.149,black)
  q.trim.box(side*(W-(big?.04:sport?.077:.06)),low+.033,0,big?.23:.103,.085,length,iron)
  if(big||s.open||kind==='sedan')q.metal.box(side*(W+(big?.067:-.009)),low+.051,0,.025,big?.034:.017,length-.046,guard)
  // Lower cladding is a sill band, not the bottom third of the door: three
  // rows (~90 mm) of matte plastic under a body-coloured lower door.
  const proud=big?.013:.008
  const band=rows.map(row=>[0,1,2].map(i=>{
    const [x,y,z]=row[i]
    return [x+side*proud*(1-i*.17),y,z] as XYZ
  }))
  surface(q.trim,band,[0x0d0f12,0x14171c,0x1a1e24],side<0)
  for(const z of [l.front,l.back])doorLine(q,s,side,z)
  const detail=rows.map(row=>{
    const [x,y,z]=row[10]
    const w=big?.032:s.open?.019:.011
    return [[x+side*.003,y-w,z],[x+side*.004,y,z],[x,y+.009,z]] as XYZ[]
  })
  if(!sport&&(big||kind==='patrol')){
    // The belt rail is moulded dark cladding, not a bright metal strip. A pale
    // line the whole length of the flank is what made these read as 1980s.
    const colour=kind==='patrol'||big?[iron,0x3a3f46,0x4a5058]:[0x22262c,0x2e343c,0x3a4048]
    surface(q.metal,detail,colour,side<0,i=>opening(i)?panel.metal:q.metal)
  }
  const handle=(part:Sections,z:number)=>{
    const x=station(s,z).w
    const y=H-(big?.202:.168)
    part.trim.frame(side*x,y,z,side*PI/2)
    // A shallow pull cup with the lever sitting almost flush in it. The bright
    // bar standing proud of the skin on both ends is what read as a floating blob.
    bezel(part.trim,0,0,.004,.16,.052,.02,iron,.018)
    bezel(part.trim,0,.008,.011,.132,.024,.01,sport?0x707375:0x5c636c,.008)
    part.trim.frame()
  }
  handle(panel,l.back-.17)
  if(kind==='sedan'||kind==='patrol'||kind==='suv'||kind==='crossover'||kind==='lander'||kind==='compact'){
    handle(q,kind==='compact'?.816:.937)
    const end=kind==='compact'?.971:1.083
    if(kind==='crossover'||kind==='lander'||kind==='compact')doorLine(q,s,side,end)
    else{
      const start=s.radius+sqrt(max(0,sq(arch)-sq(A-end)))
      const width=station(s,end).w
      q.trim.tube([side*width,H-.052,end],[side*width,start+.037,end],.005,black,4,.005,false)
    }
  }
  if(kind==='limo'){
    for(const z of [.662,2.038])doorLine(q,s,side,z)
    handle(q,1.846)
  }
  if(kind==='lander'){
    // The forward hinges must move with the door. The aft pair stay
    // attached to the fixed skin when either front seat is accessed.
    for(const [part,z] of [[panel,l.front+.052],[q,l.back+.067]] as const){
      const x=station(s,z).w
      for(const y of [low+.278,H-.249]){
        part.trim.box(side*x,y,z,.062,.048,.15,iron)
        part.metal.tube([side*(x+.023),y-.04,z-.039],[side*(x+.023),y+.04,z-.039],.018,0x797e78,8)
      }
    }
  }
  if(kind==='hardtop'){
    // Narrow vertical air outlets on the opening leaf behind each wheel.
    const z=l.front+.131
    panel.trim.frame(side*(station(s,z).w-.007),H-.24,z,side*PI/2)
    bezel(panel.trim,0,0,.018,.136,.187,.025,iron,.034)
    for(const i of [-1,0,1])accent(panel.trim,0,i*.047,.021,.108,.015,0x565762,side*.071)
    panel.trim.frame()
  }
  if(kind==='muscle'){
    // Stamped vents between the long door and the rear wheel opening.
    for(const z of [.886,.949,1.012]){
      const x=station(s,z).w
      const p=(t:number,offset:number):XYZ=>[side*(x+offset),.581+t*.146,z-.04+t*.04]
      q.trim.tube(p(0,-.01),p(1,.003),.017,black,6,.021)
      q.chrome.tube(p(.03,.008),p(.999,.023),.004,silver,5,.005,false)
    }
  }
  if(kind==='limo'||kind==='muscle'){
    q.chrome.box(side*(W-.003),low+.059,0,.023,.025,length-.04,silver)
    const line=rows.map(row=>{
      const [x,y,z]=row[11]
      return [[x+side*.004,y,z],[x+side*.005,y+.007,z]] as XYZ[]
    })
    surface(q.metal,line,[0xdfb36c],side<0,i=>opening(i)?panel.metal:q.metal)
  }
  if(kind==='patrol')patrolLivery(q,s,side,rows,zs,door)
  if(kind==='trail'){
    beachBadge(panel.trim,s,side)
    // Two external hinges and a short step. The fixed tube sits below
    // the moving door and the top of the footplate clears the sill.
    const x=side*(W+.056)
    q.trim.tube([x,low+.025,-.627],[x,low+.025,.627],.043,iron,8)
    for(const dz of [-.54,.54])q.metal.tube([x,low+.025,dz],[x-side*.174,low+.025,dz],.031,0x787970,8)
    for(const height of [low+.233,H-.23]){
      panel.trim.box(side*(station(s,l.front).w+.013),height,l.front+.06,.048,.049,.14,iron)
      panel.metal.tube([side*W,height-.041,l.front+.027],[side*W,height+.041,l.front+.027],.021,0x88837b,8)
    }
  }
  if(kind==='truck')doorLine(q,s,side,.7)
}

// Bed liner descends between the two rear wheel houses. Turn the top of
// the wings inwards into a lip and leave the load floor below the cab glass.
function pickupBed(q:Sections,s:Shape,zs:number[]){
  const {W,H,L,A,roof}=s
  const front=roof.end,back=L-.145,z=(front+back)/2,len=back-front
  const bottom=.694
  for(const d of [-1,1]){
    const rail=zs.filter(z=>z>=front&&z<=back).map(z=>{
      const {w,top}=station(s,z)
      return [[d*(w-.112),top,z],[d*(W-.174),H+.062,z],[d*(W-.203),H+.058,z],
        [d*(W-.203),bottom,z]] as XYZ[]
    })
    surface(q.body,rail,[paint,paint,0xa2a2a2,0x656565],d<0)
    q.trim.box(d*(W-.177),H+.069,z,.107,.034,len+.06,iron)
    q.trim.box(d*(W-.268),.801,A,.245,.277,.86,0x373639)
  }
  q.trim.box(0,bottom-.027,z,2*W-.351,.081,len+.091,0x242529)
  for(let i=-5;i<=5;i++)q.trim.box(i*.119,bottom+.018,z,.065,.011,len-.071,0x454547)
  for(const end of [front,back]){
    q.body.box(0,(H+bottom)*.5,end,2*W-.347,H-bottom+.113,.078,paint)
    q.trim.box(0,H+.067,end,2*W-.253,.022,.102,iron)
  }
  q.trim.box(0,.508,A,2*W-.52,.369,1.373,black)
}

export function coachwork(q:Sections,s:Shape,door?:Door){
  const {L,A,W,low,roof,nose,kind}=s
  if(kind==='lander')torrenTrim(q,s)
  const zs=stations(s)
  for(const d of [-1,1]){
    for(const centre of [-A,A])wheelWell(q,s,d,centre)
    mouldings(q,s,d,zs,zs.map(z=>wing(s,z,d)),door)
  }
  const front=deck(q,s,zs.filter(z=>z<=nose),true)
  const pickup=kind==='truck'
  if(pickup)pickupBed(q,s,zs)
  const back=deck(q,s,zs.filter(z=>z>=(pickup?L-.145:roof.end)),false)
  cap(q.body,s,-1,front)
  cap(q.body,s,1,back)
  if(!pickup)engineBay(q,s)
  if(!pickup)bootWell(q,s)
  // Scuttle panel under the windscreen: satin black plastic bridging the
  // bonnet's leading edge to the glass base and filling the A-pillar roots.
  // With the modern raked screen this is the visible dark band under the wipers.
  const scY=s.H+.039,scTop=station(s,nose).top
  q.trim.box(0,(scY+scTop)*.5+.003,nose-.022,2*(W-.08),scY-scTop+.016,.104,black)
  for(const [x0,x1] of [[-.52,-.08],[-.02,.44]] as const){
    q.trim.tube([x0,scY+.011,nose+.018],[x1,scY+.009,nose-.062],.012,iron,6,.009,false)
    q.trim.tube([x1*.94,scY+.013,nose-.056],[x1*1.06,scY+.013,nose-.064],.015,black,6,.011,false)
  }
  q.trim.box(0,low+.044,0,2*W-.531,.106,2*L-.255,black)
  for(const d of [-1,1]){
    const end=d===1?roof.end:nose
    const {top,w}=station(s,end)
    q.cabin.box(0,top-.121,end,2*w-.218,.246,.067,0x222026)
  }
}

/** Compound camber and rolled edges replace a flat roof slab. The inner
 * headlining has its own curve so the roof stays thin above the seats. */
export function roofPanel(q:Sections,s:Shape){
  const {roof,sport}=s
  if(s.kind==='trail')canvasTop(q,s)
  const {half:u,front,back,peak,crown}=roof
  const lining=sport?.016:.026
  const fractions=[-1,-.975,-.93,-.86,-.76,-.62,-.44,-.23,0,.23,.44,.62,.76,.86,.93,.975,1]
  const sections=[front-.018,front,front+.045,front+.14,front+.34,.5*(front+back),back-.34,back-.14,back-.045,back,back+.03]
  const mid=.5*(front+back),coach=back-front
  const top=sections.map(z=>{
    const {hw,round,cam}=roofPlan(s,z)
    // Gentle longitudinal arch: the roof crowns over the cabin and settles at
    // both headers instead of running as a flat slab from pillar to pillar.
    const t=clamp(abs(z-mid)/(coach*.5+.03),0,1)
    const arch=.034*t*t
    return fractions.map((tt):XYZ=>{
      const k=abs(tt)
      return [tt*hw*(1-round*smooth(.5,1,k)),peak-arch-crown*tt*tt-smooth(.86,1,k)*.031-cam,z]
    })
  })
  const {skin,colour}=roofSkin(q,s)
  // A panoramic or contrast roof is a glass panel set into a painted frame,
  // not a black slab the size of the whole roof. The body-coloured panel stays
  // underneath; the dark inset sits in the middle with a painted border around
  // it, which is how the real roofs are built.
  const mainSkin=s.finish==='soft'?skin:q.body
  const mainColour=s.finish==='soft'?colour:paint
  surface(mainSkin,top,[mainColour],true)
  if(s.finish==='glass'||s.finish==='contrast'){
    const glassRows=(sx:number,yOff:number)=>top.slice(2,-2).map(row=>row.map(([x,y,z]):XYZ=>
      [x*sx,y+yOff,z]))
    surface(q.trim,glassRows(s.finish==='contrast'?.93:.9,.0016),[0x07090d],true)
    surface(q.trim,glassRows(s.finish==='contrast'?.885:.85,.0032),[0x0d1219],true)
  }
  surface(q.cabin,top.map(row=>row.map(([x,y,z]):XYZ=>[x,y-lining,z])),[0x312e2e])
  for(const d of [-1,1]){
    const edge=top.map(row=>row[d===1?row.length-1:0])
    surface(skin,edge.map(([x,y,z])=>[[x,y-.029,z],[x,y,z]]),[0x999999,colour],d<0)
    const end=top[d===1?top.length-1:0]
    surface(skin,[end.map(([x,y,z]):XYZ=>[x,y-.029,z]),end],[colour],d<0)
    // The upper seal follows the arch so its corners cannot pierce the roof.
    const header=top[d===1?9:1]
    const seal=(side:number)=>header.map(([x,y,z]):XYZ[]=>[
      [x*.969,roof.y-.037,z+side*.018],[x*.969,y-.009,z+side*.018]])
    surface(q.trim,seal(-1),[iron],false)
    surface(q.trim,seal(1),[iron],true)
    q.trim.box(0,roof.y-.033,header[0][2],u*1.983,.014,.039,black)
  }
}

// Painted folded pillars share the edge of the glass. In particular the
// fastback rear pillar fans out onto the wing and tucks under the roof.
export function roofPosts(q:Sections,s:Shape,d:number){
  const {roof,W,H,nose}=s
  for(const e of [-1,1]){
    const rear=e>0
    const bottom=rear?roof.end:nose
    const top=rear?roof.back:roof.front
    const depth=rear?(s.kind==='hardtop'?.391:s.kind==='muscle'?.419:s.sport?.295:s.big?.165:.233):.082
    // Both posts were pressed narrow, which left almost the whole flank as
    // glazing. A broad body-coloured C-pillar that blends into the quarter
    // panel is one of the clearest current cues, so the rear post gained most.
    const width=rear?(s.kind==='hardtop'?.161:s.kind==='muscle'?.142:s.sport?.15:.131):.06
    const y0=(rear?station(s,bottom).top:H)-.033
    const outline=[[.004,-1],[.024,-.74],[.035,-.3],[.03,.006],[.012,.027],
      [-.006,.031],[-.022,.024],[-width*.72,.021],[-width+.01,.011],[-width-.002,-.012],
      [-width+.006,-.03],[-.03,-.042],[-.014,-.8],[-.008,-1]]
    const high=roof.y+.008
    const ring=(x:number,y:number,z:number,bow:number,span:number):XYZ[]=>
      [...outline,outline[0]].map(([a,b])=>[d*(x+a+bow),y,z+e*b*span])
    const reach=depth*(rear?.42:.82)
    // Five rings along a bowed path instead of three straight segments: with
    // only the ends and the middle the post shaded as two flat slabs meeting
    // at a visible kink halfway up the glass.
    const rows:XYZ[][]=[]
    for(let i=0;i<=4;i++){
      const t=i/4,ease=t*t*(3-2*t)
      rows.push(ring(mix(W-.087,roof.half,ease)+.006*Math.sin(t*PI),
        mix(y0,high,ease),mix(bottom,top,ease),.014*Math.sin(t*PI),mix(depth,reach,ease)))
    }
    // The rear post is body-coloured structure on almost every current car; the
    // black band is the glass in front of it, not the pillar itself. Painting
    // the C/D post black is what turned the greenhouse into a separate black
    // box dropped on the body. The A-post stays black trim.
    const pillarBatch=rear?q.body:q.trim
    const pillar=rear?paint:0x15171c
    surface(pillarBatch,rows,[pillar],d===e)
    // Fold the short exposed upper edge back under the roof.
    const rim=rows[rows.length-1]
    const k=pillarBatch.vertex(d*roof.half,high,top-e*.01,0,1,0,pillar)
    for(const p of rim)pillarBatch.vertex(...p,0,1,0,pillar)
    for(let i=1;i<rim.length;i++){
      if(d===e)pillarBatch.idx.push(k,k+i+1,k+i)
      else pillarBatch.idx.push(k,k+i,k+i+1)
    }
  }
}

function patrolLivery(q:Sections,s:Shape,d:number,rows:XYZ[][],zs:number[],door?:Door){
  const {l,H,A,arch}=s
  const panel=door?.side===d?door.q:q
  for(const [a,b,part] of [[l.front,l.back,panel],[l.back,A-arch-.016,q]] as const){
    const band:XYZ[][]=[]
    for(let i=0;i<zs.length;i++){
      if(zs[i]<a||zs[i]>b)continue
      const row=rows[i]
      const z=zs[i]+(zs[i]===a?.01:zs[i]===b?-.01:0)
      const at=(j:number,f:number):XYZ=>[mix(row[j][0],row[j+1][0],f)+d*.006,mix(row[j][1],row[j+1][1],f),z]
      band.push([at(1,.4),at(2,0),at(4,0),at(8,.4)])
    }
    surface(part.trim,band,[0x888784,0xe6e2d7,0xf5f0dd,0xddd9d2],d<0)
    surface(part.metal,band.map(([p])=>[[p[0],p[1]-.018,p[2]],p]),[0xddac52],d<0)
  }
  const middle=(l.front+l.back)*.5
  const pos=station(s,middle).w-.018
  panel.trim.frame(d*pos,H-.348,middle,d*PI/2)
  const shield=panel.trim
  for(const [k,col,z] of [[1,0x11223c,.003],[.86,0xe6b95f,.005],[.71,0x192c41,.008]] as const){
    shield.quad([-.085*k,-.056*k,z],[.085*k,-.056*k,z],[.119*k,.119*k,z],[-.119*k,.119*k,z],col)
    shield.quad([-.014*k,-.122*k,z],[.014*k,-.122*k,z],[.085*k,-.056*k,z],[-.085*k,-.056*k,z],col)
  }
  for(const i of [-1,1]){
    accent(shield,.044*i,.006,.012,.084,.02,0xffce6a,i*.28)
    accent(shield,.049*i,.057,.012,.036,.01,0xffce6a)
  }
  accent(shield,0,-.009,.013,.021,.098,0xffce6a)
  shield.frame()
}
