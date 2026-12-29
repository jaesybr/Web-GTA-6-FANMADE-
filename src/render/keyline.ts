import { abs, cos, mix, PI, sin, smooth, TAU } from '../core/math'
import { shade } from './mesh'
import type { Batch, XYZ } from './mesh'
import { accent, bezel, optic, roofPlan, surface } from './vehicle-shape'
import type { Sections, Shape } from './vehicle-shape'

type Face=Pick<Sections,'body'|'trim'|'metal'|'lights'|'tail'>
const tyre=0x18191c,iron=0x303437,edge=0x515855,steel=0x606669
const ochre=0xffae27,amber=0xff7823,ruby=0xd61b29,opal=0xebfbff

// The spare and the rolling wheels share the same six elongated cutouts.
// Work in units of one tyre radius with the front of the rim facing +Z.
export function keylineRim(b:Batch,dark:Batch,x:number,y:number,z:number,r:number,cheap:boolean){
  const n=cheap?12:24
  optic(b,x,y,z,.504*r,0xc7c4b4,n)
  if(!cheap)optic(b,x,y,z+.012*r,.485*r,edge,n,.436*r,.008*r)
  for(let i=0;i<6;i++){
    const a=i*TAU/6
    const p=(u:number,v:number):XYZ=>[x+r*(u*cos(a)-v*sin(a)),y+r*(u*sin(a)+v*cos(a)),z+.018*r]
    dark.quad(p(.28,-.071),p(.423,-.11),p(.423,.11),p(.28,.071),tyre)
    if(!cheap){
      const t=a+PI/6
      optic(b,x+.468*r*cos(t),y+.468*r*sin(t),z+.018*r,.022*r,steel,6)
    }
  }
}

function spare(q:Face,s:Shape,tier:number){
  const {trim,metal}=q
  const y=s.tail+.49,r=s.radius,n=tier===2?10:tier?16:32
  // Carrier is bolted to the hatch. The rubber clears both the plate
  // and the narrow high-level brake light, including at traffic distance.
  if(!tier){
    bezel(trim,0,s.H,.033,.584,.21,.021,iron,.067)
    for(const d of [-1,1])trim.tube([.233*d,s.H,.018],[0,y,.098],.036,iron,8)
  }
  trim.tube([0,y,.025],[0,y,.208],r,tyre,n,r,false)
  trim.tube([0,y,.208],[0,y,.253],r,iron,n,r*.863,false)
  optic(trim,0,y,.253,r*.868,tyre,n)
  trim.frame(0,y,s.L+.025,PI)
  optic(trim,0,0,0,r,tyre,n)
  trim.frame(0,0,s.L)
  if(tier===2){
    optic(metal,0,y,.259,.193,steel,8)
    return
  }
  if(!tier){
    // Stagger the shoulder blocks. Keep the ridges in silhouette on
    // both edges, even when the player looks back along the flank.
    for(let i=0;i<n;i++){
      const a=i*TAU/n
      const point=(t:number,r:number,z:number):XYZ=>[cos(a+t)*r,y+sin(a+t)*r,z]
      const p=point(-.076,r+.007,.034),v=point(.069,r+.007,.034)
      const u=point(.105,r+.007,.203),w=point(-.04,r+.007,.203)
      trim.quad(p,v,u,w,0x292a2c)
      trim.quad(w,u,point(.113,r-.033,.249),point(-.031,r-.033,.249),0x353639)
    }
    optic(trim,0,y,.257,.308,edge,32,.299)
    optic(trim,0,y,.258,.281,iron,32,.275)
  }
  optic(metal,0,y,.26,r*.552,steel,n)
  keylineRim(metal,trim,0,y,.265,r,!!tier)
  optic(trim,0,y,.277,.092,iron,n)
  if(!tier)for(let j=0;j<6;j++){
    const a=(j+.5)*TAU/6
    optic(metal,.064*cos(a),y+.064*sin(a),.282,.012,steel,6)
  }
  optic(metal,0,y,.284,.037,ochre,10)
  accent(trim,0,y,.285,.053,.008,iron)
}

// Black wraparound guards and contrasting recovery points are visible
// above the skid plate on both ends of the short body.
export function keyline(q:Face,s:Shape,rear:boolean,tier=0){
  const {trim,metal,lights,tail}=q
  const {W,H}=s
  if(tier!==2)for(const d of [-1,1]){
    const x=d*.478
    if(!tier){
      bezel(trim,x,s.bumper,.128,.139,.195,.018,iron,.081)
      metal.ring(x,s.bumper-.038,.156,.045,.012,amber,[0,0,0],10)
      accent(metal,x,s.bumper+.046,.133,.09,.023,edge)
    }else metal.panel(x,s.bumper-.038,.139,.089,.061,amber)
  }
  if(rear){
    spare(q,s,tier)
    if(tier){
      trim.panel(0,s.tail-.067,.035,.505,.247,iron)
      metal.panel(0,s.tail-.067,.052,.412,.199,0xffefcf)
    }else{
      for(const d of [-1,1]){
        const x=d*.552
        accent(trim,x,H-.23,.006,.01,.281,iron)
        for(const y of [H-.143,H-.298])bezel(metal,x,y,.031,.127,.052,.009,edge,.043)
      }
      accent(trim,0,s.tail-.213,.006,1.09,.01,iron)
    }
    for(const d of [-1,1]){
      const x=d*(W-.236),y=s.tail+.061
      if(tier){
        trim.panel(x,y,.031,.192,.301,tyre)
        tail.panel(x,y+.037,.059,.156,.185,ruby)
        metal.panel(x,y-.091,.059,.142,.04,opal)
      }else{
        bezel(trim,x,y,.036,.222,.331,.035,tyre,.095)
        bezel(tail,x,y+.041,.058,.172,.191,.024,ruby,.024)
        for(const t of [-1,0,1])accent(tail,x,y+.041+t*.052,.061,.142,.023,0xff4a35)
        bezel(metal,x,y-.091,.057,.169,.061,.013,opal,.022)
        for(const e of [-1,1])accent(metal,x+e*.091,y,.064,.009,.261,edge)
      }
    }
    return
  }

  const y=H-.222
  if(tier)trim.panel(0,y-.035,.034,.817,.354,tyre)
  else{
    bezel(trim,0,y-.041,.026,.847,.38,.055,iron,.046)
    bezel(trim,0,y-.041,.035,.789,.333,.039,tyre)
    for(let j=-3;j<=3;j++){
      const v=y-.041+j*.042
      for(const d of [-1,1])accent(metal,d*.196,v,.049,.317,.013,edge,d*.101)
    }
    optic(metal,0,y-.044,.064,.083,steel,12)
    optic(trim,0,y-.044,.068,.066,iron,12)
    for(const d of [-1,1])accent(metal,d*.023,y-.04,.069,.055,.017,ochre,-d*.69)
  }
  for(const d of [-1,1]){
    const x=d*(W-.333)
    if(tier){
      trim.panel(x,y,.036,.298,.279,tyre)
      lights.panel(x,y,.061,.224,.183,opal)
      lights.panel(x,y-.173,.058,.192,.045,amber)
    }else{
      bezel(trim,x,y,.032,.312,.277,.056,tyre,.057)
      bezel(metal,x,y,.045,.274,.236,.049,steel,.023)
      bezel(lights,x,y,.06,.247,.212,.05,0xa1bfd1,.029)
      optic(lights,x,y,.064,.092,opal,16)
      optic(lights,x,y,.067,.068,0x9cb2c3,16,.047)
      accent(lights,x,y+.001,.071,.202,.021,opal)
      for(const t of [-1,1])trim.tube([x-.138,y+t*.061,.079],[x+.138,y+t*.061,.079],.008,iron,6)
      bezel(trim,x,y-.179,.041,.238,.087,.027,tyre,.052)
      accent(lights,x,y-.179,.059,.192,.048,amber)
    }
  }
}

// The sailcloth drapes over the rear quarter and tucks under a shallow
// eave. Leave the driver door and its glass completely free to swing.
export function canvasTop(q:Pick<Sections,'trim'|'metal'>,s:Shape,tier=0){
  const {trim,metal}=q
  const {front,back,half,y,end,peak,crown}=s.roof
  const cloth=0xe0c89d,hem=0x957850
  const rim=(z:number)=>{
    const {hw,round,cam}=roofPlan(s,z)
    return {x:hw*(1-round),top:peak-crown-.031-cam}
  }
  for(const d of [-1,1]){
    // Side curtain hangs from the rounded roof edge and laps over the glass.
    const side:XYZ[][]=[]
    const count=tier?4:10
    for(let i=0;i<=count;i++){
      const z=front-.028+i*(back-front+.058)/count
      const {x,top}=rim(z)
      side.push([[x-.006,top+.005,z],[x+.003,top-.016,z],[x+.007,top-.048,z],[x+.005,top-.082,z],[x+.001,top-.096,z]])
    }
    surface(trim,side,[cloth,cloth,shade(cloth,.97),hem,shade(hem,.86)],d>0)
    // Sail panel bridging the body shoulder and the curtain at the rear.
    const baseX=d*(s.W-.044),low=s.H+.022
    const a:XYZ=[baseX,low,end-.441],b:XYZ=[baseX,low,end+.011]
    const rf=rim(back-.29),rr=rim(back+.026)
    const e:XYZ=[d*(rf.x-.003),rf.top-.02,back-.29],c:XYZ=[d*(rr.x-.003),rr.top-.02,back+.026]
    const sail:XYZ[][]=[]
    for(const t of [0,.3,.6,.85,1]){
      const bx=mix(a[0],b[0],t),bz=mix(a[2],b[2],t)
      const tx=mix(e[0],c[0],t),tz=mix(e[2],c[2],t),ty=mix(e[1],c[1],t)
      sail.push([0,.25,.5,.75,1].map((f):XYZ=>{
        const bow=sin(PI*f)
        return [mix(bx,tx,f)+d*.03*bow,mix(low,ty,f)+.014*bow,mix(bz,tz,f)]
      }))
    }
    surface(trim,sail,[shade(cloth,.9),shade(cloth,.96),cloth,shade(cloth,.97),shade(cloth,.92)],d<0)
    if(tier===2)continue
    trim.tube(a,e,.017,hem,5,.013,false)
    trim.tube(b,c,.017,hem,5,.013,false)
    trim.tube(a,b,.017,hem,5,.017,false)
    if(!tier){
      // Short leather ties at the rear and metal press studs in the hems.
      for(const z of [end-.381,end-.104]){
        const p:XYZ=[d*(s.W+.005),low-.089,z],v:XYZ=[baseX,low+.083,z-.029]
        trim.tube(p,v,.019,0x563721,6)
        metal.tube(p,[p[0]+d*.021,p[1],z],.018,steel,6)
      }
      for(let i=0;i<8;i++){
        const z=front+.087+i*.287
        const {x,top}=rim(z)
        metal.tube([x+.004,top-.062,z],[x+d*.016,top-.062,z],.009,steel,6)
      }
      // A padded roll hoop inside each rear post.
      trim.tube([d*(s.W-.167),s.H-.073,s.l.back+.091],[d*(half-.058),y-.065,s.l.back+.07],.039,iron,8)
    }
  }
  if(tier===2)return
  // Rolled rear eave following the rounded roof corner.
  let prev:XYZ|undefined
  for(let i=0;i<=10;i++){
    const t=-1+i/5,z=back+.028
    const {hw,round,cam}=roofPlan(s,z)
    const p:XYZ=[t*hw*(1-round*smooth(.5,1,abs(t))),
      peak-crown*t*t-smooth(.86,1,abs(t))*.031-cam-.012,z]
    if(prev)trim.tube(prev,p,.024,cloth,8)
    prev=p
  }
  if(!tier){
    trim.tube([-.758,y-.066,s.l.back+.07],[.758,y-.066,s.l.back+.07],.039,iron,8)
    for(const z of [front+.467,s.l.back+.067,back-.254]){
      // Two stitched cross seams curving over the canvas bows.
      const seam=(t:number):XYZ=>{
        const {hw,round,cam}=roofPlan(s,z)
        const x=t*hw*(1-round*smooth(.5,1,abs(t)))
        return [x,peak-crown*t*t-smooth(.86,1,abs(t))*.031-cam+.004,z]
      }
      for(let i=-4;i<4;i++)trim.tube(seam(i*.25),seam(i*.25+.25),.006,0xb69a70,5,.006,false)
    }
  }
}

// A small enamel sunrise and two swept stripes, entirely on the moving
// door. Keep the badge above the vulnerable lower edge of the rocker.
export function beachBadge(b:Batch,s:Shape,d:number,cheap=false){
  b.frame(d*(s.W-(cheap?.024:.026)),s.H-.413,-.021,d*PI/2)
  const ink=0x163748,sea=0x39b4ac,paper=0xffedc5
  // Both stripes sweep up toward the rear of the car.
  const split=(x:number,y:number,w:number,h:number,tint:number)=>{
    const u=-d*x
    accent(b,u,y,.001,w,h,tint,-d*.11)
  }
  split(.104,-.007,.529,.116,ink)
  split(.104,.031,.529,.021,paper)
  split(.104,-.006,.529,.035,sea)
  optic(b,d*.189,0,.004,.121,ink,cheap?10:24)
  if(!cheap){
    optic(b,d*.189,0,.007,.096,paper,24)
    optic(b,d*.189,.015,.009,.062,0xf28926,20)
    accent(b,d*.189,-.014,.011,.177,.023,ink)
    accent(b,d*.189,-.042,.011,.152,.019,sea)
    accent(b,d*.189,-.069,.011,.103,.012,ink)
  }
  b.frame()
}
