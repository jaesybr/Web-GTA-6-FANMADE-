import { lumera } from './lumera'
import { bravura } from './bravura'
import { torren } from './torren'
import { senda } from './senda'
import { moderna } from './moderna'
import type { CarKind } from '../sim/vehicle'
import { keyline } from './keyline'
import { riptide } from './riptide'
import { mimo } from './mimo'
import { aureline } from './aureline'
import { cos, PI, sin, TAU } from '../core/math'
import type { Batch, Tint } from './mesh'
import { accent, bezel, bumperLine, roofSkin, station, surface } from './vehicle-shape'
import type { Shape, Sections } from './vehicle-shape'

// Each of these builders shares its lens positions and trim across all
// three distances. Other models use the saloon, pickup or open body fittings.
export const modelFaces:Partial<Record<CarKind,typeof mimo>>={
  compact:senda,
  lander:torren,
  hardtop:bravura,
  crossover:lumera,
  limo:aureline,hatch:mimo,muscle:riptide,trail:keyline,
  // The 2020s boards all share the modern signature-bar face, grouped by class.
  // The volume saloons, coupe and large SUV use the same shared face builder so
  // they stop carrying the old chrome-bar grille and twin rectangular lamps.
  sedan:moderna,coupe:moderna,suv:moderna,
  evsedan:moderna,evsuv:moderna,evcompact:moderna,turbohatch:moderna,evtruck:moderna,
  luxsuv:moderna,supercar:moderna,gtcoupe:moderna,wagon:moderna,van:moderna,
}

const white=0xffffff,black=0x101116,steel=0x5d646d,silver=0x8e959d,iron=0x292a2f
const amber=0xff972a,ruby=0xbe111c,wine=0x490b16,opal=0xf3efe1

// Open backs for fittings pressed against another surface.
function disc(b:Batch,x:number,y:number,z:number,r:number,color:Tint,n=16,centre:Tint=color){
  const first=b.vertex(x,y,z,0,0,1,centre)
  for(let j=0;j<n;j++){
    const a=TAU*j/n
    b.vertex(x+cos(a)*r,y+sin(a)*r,z,0,0,1,color)
    b.idx.push(first,first+1+j,first+1+(j+1)%n)
  }
}

// Both ends are drawn looking straight at the car. On the nose local +Z
// points towards the road ahead, on the boot it points towards the viewer.
export function bumper(q:Sections,s:Shape,rear:boolean){
  const {W,bumper:y,big,sport,open,kind}=s
  // Polished bumper caps stay on the pickup and the muscle car, where a bright
  // bar is part of the design. The roadster now carries the same body-coloured
  // face as the rest of the fleet instead of a chrome over-ride.
  const bright=kind==='truck'||kind==='muscle'
  const stack=(b:Batch,heights:number[][],tint:Tint)=>{
    const start=b.count
    const rows=heights.map(([h,r])=>bumperLine(s,h,r,9))
    surface(b,rows,[tint])
    for(let i=start;i<b.count;i++){
      const k=Math.floor((i-start)/rows[0].length)
      const factor=heights[k][2]??1
      for(let j=0;j<3;j++)b.col[i*3+j]*=factor
    }
  }
  const height=big?.128:sport?.075:.112
  stack(q.body,[[-height,-.078,.42],[-height+.016,-.044,.58],[-height+.042,-.016,.76],
    [-height*.5,-.004,.9],[-.004,0,.98],[height*.32,0,1],[height-.024,-.006,1],
    [height-.004,-.04,.9],[height,-.12,.74]],white)
  const lower=sport?[[-.142,-.036],[-.128,.018],[-.082,.021],[-.069,-.024]]
    :[[-.178,-.051],[-.16,-.03],[-.142,-.014],[-.118,-.006],[-.101,-.058]]
  stack(q.trim,lower,black)
  if(bright||big){
    stack(bright?q.chrome:q.trim,[[-.066,-.026],[-.056,-.002],[-.036,.011],[.036,.012],
      [.054,.004],[.064,-.022]],bright?silver:iron)
    stack(q.trim,[[-.034,.012],[.012,.014],[.022,.004]],black)
  }else if(kind==='limo')stack(q.chrome,[[.047,.004],[.065,.004]],0x3a4048)
  if(big&&kind!=='crossover'){
    // Satin skid plate and round fog lamps set into the dark valance.
    bezel(q.trim,0,y-.141,.064,.89,.086,.028,black,.05)
    bezel(q.metal,0,y-.141,.07,.59,.068,.022,0x8b8e8c,.03)
    for(const d of [-1,1]){
      bezel(q.trim,d*.392,y-.14,.066,.116,.092,.042,iron,.038)
      bezel(q.metal,d*.392,y-.14,.073,.09,.072,.032,steel,.014)
      bezel(q.lights,d*.392,y-.14,.076,.076,.058,.026,opal,.012,0,undefined,.014)
    }
  }
  if(!rear&&!sport&&kind!=='compact'){
    bezel(q.trim,0,y+(big?.014:open?-.129:-.028),.104,big?.818:open?.84:.915,big?.089:open?.058:.092,.026,black,.063)
    for(const dy of [-.014,.014])accent(q.metal,0,y+(big?.014:open?-.129:-.028)+dy,.105,.747,.006,0x656568)
  }
  if(kind==='patrol'){
    for(const d of [-1,1]){
      const x=d*(W-.266)
      if(rear){
        bezel(q.trim,x,y-.026,.087,.233,.048,.019,iron)
        accent(q.tail,x,y-.026,.089,.196,.023,0x81121b)
      }else{
        bezel(q.trim,x,y,.087,.226,.074,.024,0x14161b,.026)
        accent(q.lights,x,y-.004,.095,.148,.016,0xdfe6ec)
      }
    }
  }
  if(sport){
    bezel(q.trim,0,y-.048,.094,1.284,.127,.055,black,.053)
    if(rear)for(const i of [-2,-1,0,1,2])q.trim.box(i*.161,y-.118,.058,.019,.091,.146,iron)
  }
  for(const d of [-1,1]){
    if(open){
      bezel(q.chrome,d*.697,y-.003,.127,.067,.189,.022,silver,.069)
      accent(q.trim,d*.697,y-.003,.129,.042,.134,black)
    }
    if(!rear){
      if((big||sport||kind==='patrol')&&!modelFaces[kind]){
        bezel(q.trim,d*(W-.322),y+.006,.106,.21,.072,.032,black,.046)
        accent(q.lights,d*(W-.322),y+.009,.108,.142,.034,opal)
      }
      continue
    }
    if(s.ev)continue
    if(kind==='lander'||kind==='hardtop'||kind==='crossover'||(big||kind==='hatch'||kind==='compact')&&d===-1)continue
    const x=d*(sport?.581:big?.694:.529)
    const h=y-(sport?.084:kind==='muscle'?.109:big?.15:.139)
    if(modelFaces[kind]){
      // Modern cars hide the exhaust behind a dark valance cut-out with only a
      // satin lip showing; bright round pipes are kept for the period machines.
      bezel(q.trim,x,h+.004,.062,.176,.062,.022,black,.058)
      accent(q.metal,x,h+.004,.098,.142,.01,0x454b52)
    }else if(kind==='supercar'){
      // A single wide flat outlet set into the valance, not a chrome cannon.
      q.trim.box(x,h+.004,.078,.204,.056,.05,0x0b0c10)
      q.metal.box(x,h+.004,.104,.176,.036,.012,0x454b52)
    }else if(sport||kind==='limo'){
      bezel(q.chrome,x,h,.112,.194,.079,.031,steel,.093)
      bezel(q.trim,x,h,.115,.162,.054,.021,black,.016)
    }else if(kind==='compact'){
      // A single small outlet tucked just below the valance.
      q.metal.tube([x,h+.012,-.224],[x,h,.087],.032,steel,12,.04,false)
      disc(q.trim,x,h,.088,.034,0x222124,12,0x050609)
    }else if(kind==='turbohatch'||kind==='wagon'||kind==='van'||kind==='luxsuv'){
      // Flush outlets: a shallow dark recess with a satin lip, the current
      // way a combustion car hides its exhaust without a bright pipe.
      q.trim.box(x,h+.006,.062,.158,.052,.055,0x0c0d11)
      q.metal.box(x,h+.006,.094,.132,.03,.01,0x3d4249)
    }else{
      q.metal.tube([x,h,-.224],[x,h,.12],.057,steel,14,.062,false)
      q.chrome.tube([x,h,.119],[x,h,.134],.062,silver,14,.056,false)
      disc(q.trim,x,h,.135,.055,0x222124,14,0x050609)
    }
  }
}

// Sun above a split horizon, cast in a little chrome lozenge.
function marque(q:Sections,y:number,z:number){
  bezel(q.chrome,0,y,z,.131,.059,.026,silver,.015)
  bezel(q.trim,0,y,z+.002,.103,.044,.019,0x1c2d39,.004)
  for(const d of [-1,1]){
    accent(q.chrome,d*.085,y+.005,z,.075,.01,silver,d*.089)
    accent(q.metal,d*.072,y-.009,z,.048,.006,steel,d*.089)
  }
  disc(q.metal,0,y,z+.006,.015,0xffbc53,10)
  accent(q.chrome,0,y-.003,z+.008,.077,.006,silver)
}

export function plate(q:Sections,s:Shape){
  // Registration owns the lettering and is deformed independently. Its
  // background is 52 mm out from the rear panel and the badges only 13 mm.
  const y=s.tail-.067
  bezel(q.trim,0,y,.036,.511,.261,.03,iron,.049)
  bezel(q.metal,0,y,.046,.452,.223,.014,steel,.023)
  accent(q.trim,0,y+.112,.048,.435,.024,black)
  for(const d of [-1,1])accent(q.lights,d*.124,y+.113,.05,.069,.01,opal)
}

export function classicTail(q:Sections,s:Shape){
  const y=s.tail
  const height=station(s,s.L).top
  accent(q.trim,0,height-.037,.005,1.478,.011,0x481719)
  accent(q.chrome,0,height-.052,.007,1.514,.012,0x2e3238)
  marque(q,y+.074,.04)
  for(const d of [-1,1]){
    const x=d*.56
    // One wide lens in a dark recessed housing. The old treatment framed two
    // stacked cells in a bright chrome bezel and hung an amber block outboard,
    // which is what made the roadster read as its decade.
    bezel(q.trim,x,y,.039,.545,.126,.062,0x191b21,.067,d*.032)
    bezel(q.tail,x,y+.004,.051,.508,.098,.038,ruby,.02,d*.032)
    accent(q.tail,x,y+.013,.056,.452,.022,0xe93825)
    accent(q.metal,x+d*.186,y-.026,.056,.152,.01,opal,d*.032)
    bezel(q.metal,d*.363,y-.005,.058,.072,.098,.026,opal)
    for(const j of [-1,0,1])accent(q.trim,d*.363,y-.005+j*.022,.061,.056,.004,0x908374)
  }
}

export function lampStack(q:Sections,s:Shape){
  const {W,H,kind,tail:y}=s
  const pickup=kind==='truck'
  for(const d of [-1,1]){
    const x=d*(W-.236)
    bezel(q.trim,x,y,.035,.216,.423,.047,iron,.056)
    bezel(q.tail,x,y,.05,.179,.384,.036,wine,.021)
    if(pickup){
      for(const k of [-1,1]){
        bezel(q.tail,x,y+k*.114,.062,.149,.119,.024,ruby)
        for(const j of [-1,0,1])accent(q.tail,x,y+.114*k+j*.028,.065,.126,.014,0xe62c1f)
      }
      bezel(q.metal,x,y,.061,.15,.067,.015,opal)
    }else{
      for(const k of [-1,1])bezel(q.tail,x,y+.126*k,.06,.143,.084,.023,0xe02b17)
      accent(q.tail,x+d*.056,y,.063,.031,.256,0xef201a)
      accent(q.metal,x-d*.023,y+.03,.061,.09,.056,opal)
      accent(q.lights,x-d*.023,y-.038,.061,.09,.043,amber)
    }
    accent(q.trim,d*.615,y-.047,.006,.012,.48,iron)
  }
  bezel(q.trim,0,H-.117,.009,1.121,.096,.032,pickup?iron:0x171b21,.02)
  accent(q.metal,0,H-.087,.023,1.065,.011,steel)
  marque(q,H-.121,.039)
  if(pickup){
    bezel(q.trim,0,H-.238,.041,.184,.055,.014,black,.041)
    accent(q.metal,0,H-.229,.043,.127,.018,steel)
  }else{
    accent(q.chrome,0,H-.55,.011,1.176,.018,0x3a4048)
  }
}

export function saloonTail(q:Sections,s:Shape){
  const {sport,kind,H,tail:y,W}=s
  const police=kind==='patrol'
  const strip=H-(sport?.068:police?.109:.086)
  const w=W-.134
  bezel(q.trim,0,strip,.013,2*w,sport?.119:.109,.049,police?black:sport?0x221a25:0x4c1921,.021)
  accent(q.tail,0,strip+.017,.022,2*w-.104,sport?.026:.015,0xbb1119)
  for(const d of [-1,1]){
    const x=d*(W-.378)
    if(sport){
      bezel(q.trim,x,y+.058,.031,.533,.137,.05,black,.045,d*.118)
      for(const h of [0,.046]){
        accent(q.tail,x,y+.038+h,.042,.431,.022,0xe62a21,d*.112)
      }
      for(let i=0;i<3;i++)accent(q.tail,d*(.669+i*.044),y+.072,.044,.018,.079,0xe84a2e,d*.13)
      accent(q.metal,d*.38,y+.016,.045,.087,.015,opal,d*.112)
    }else{
      bezel(q.trim,x,y+.016,.029,.495,.126,.039,police?iron:0x1b1d23,.052,d*.041)
      bezel(q.tail,x,y+.016,.044,.466,.099,.029,wine,.022,d*.041)
      if(police){
        for(const i of [-1,1]){
          bezel(q.tail,x+.103*i,y+.026,.053,.176,.11,.024,ruby)
          accent(q.tail,x+.103*i,y+.034,.055,.148,.029,0xf53127)
        }
      }else{
        // One wide, shallow lens per side instead of three stacked boxes, and a
        // dark housing rather than a bright bezel. The segmented cluster with a
        // metal frame around each cell was the clearest date mark on the tail.
        bezel(q.tail,x,y+.022,.047,.452,.079,.021,ruby,.016,d*.041)
        accent(q.tail,x,y+.026,.049,.404,.017,0xf0332b,d*.041)
        accent(q.metal,x-d*.16,y+.026,.049,.113,.014,opal,d*.041)
      }
      accent(q.tail,x,y-.042,.055,.397,.011,0xfe4839,d*.04)
    }
  }
  marque(q,strip+.001,.041)
  // The bright belt across the lid is gone; the full-width bar above carries
  // the signature now, so it runs deeper and unbroken on every saloon.
  if(!sport)accent(q.tail,0,strip+.054,.021,w*1.88,.019,0xa5141d)
}

export function front(q:Sections,s:Shape){
  const {W,H,big,sport,open,kind}=s
  const y=H-.222,pickup=kind==='truck',police=kind==='patrol',regent=kind==='sedan'
  if(sport){
    // Low, divided air intake with a painted centre nose.
    bezel(q.trim,0,y-.109,.039,1.104,.136,.064,black,.05)
    for(const j of [-1,0,1])accent(q.trim,0,y-.103+j*.027,.042,.983,.009,0x4b4b50)
    marque(q,y+.014,.026)
  }else{
    const width=open?.854:big?1.026:regent?.93:.974
    const h=big?.354:open?.205:.214
    // The surround used to be a bright chrome picture frame with a polished slat
    // grid inside it. Current front ends are dominated by one dark aperture, so
    // the frame moves onto the satin batch in a near-black tint and the texture
    // inside shrinks until the mouth reads as a single void.
    bezel(q.metal,0,y-.019,.034,width,h,.047,0x1b1e23,.057)
    bezel(q.trim,0,y-.019,.041,width-.044,h-.032,.03,0x080a0d,.016)
    if(regent){
      // A slim crossbar carrying the badge over an open lower slot.
      for(let i=-9;i<=9;i++)accent(q.trim,i*(width-.16)/18,y-.02,.045,.011,h-.088,0x14161a)
      accent(q.metal,0,y-.062,.047,width-.1,.013,0x2e3238)
    }else if(kind==='suv'){
      // Full-size luxury SUV: a bold vertical bar grid filling the whole mouth.
      for(let i=-8;i<=8;i++)accent(q.metal,i*(width-.12)/16,y-.019,.047,.019,h-.072,0x3d424a)
      accent(q.metal,0,y-.019,.049,width-.09,.017,0x50565f)
    }else{
      const bars=pickup?3:5
      for(let i=0;i<bars;i++){
        const at=y-.019+(i/(bars-1)-.5)*(h-(pickup?.114:.091))
        accent(q.metal,0,at,.046,width-.078,pickup?.037:.012,police?0x57585b:steel)
      }
    }
    marque(q,y-.019,.069)
  }
  for(const side of [-1,1]){
    const x=side*(W-.333)
    if(open){
      bezel(q.trim,x,y,.02,.424,.215,.078,iron,.039)
      // Paired recessed lamps with a reflector, warm centre and cool glint.
      for(const k of [-1,1]){
        const dx=x+k*.101
        q.chrome.tube([dx,y,-.027],[dx,y,.048],.101,silver,20,.096,false)
        disc(q.chrome,dx,y,.048,.096,silver,20)
        disc(q.trim,dx,y,.05,.087,iron,20)
        q.lights.tube([dx,y,.05],[dx,y,.062],.079,0xd8c9a5,20,.073,false)
        disc(q.lights,dx,y,.062,.073,0xe2c9a2,20,0xfffbe9)
        disc(q.lights,dx,y,.064,.053,0xfff6db,16)
        accent(q.lights,dx,y+.039,.066,.096,.013,white)
        for(const j of [-1,0,1])accent(q.metal,dx+j*.029,y-.034,.066,.005,.045,0xb9b293)
      }
      accent(q.lights,x,y-.145,.026,.193,.034,amber)
    }else if(big){
      const h=pickup?.292:.236
      bezel(q.trim,x,y-.007,.034,.326,h,.046,iron,.056)
      if(pickup){
        for(const k of [-1,1]){
          bezel(q.chrome,x,y+k*.064,.046,.272,.111,.018,steel)
          bezel(q.lights,x,y+k*.064,.057,.227,.084,.023,k>0?opal:0xcbc1a6,.023,0,undefined,.018)
        }
      }else{
        // A dark cavity with a cool signature blade across the top and a small
        // projector below. The polished reflector bucket with a warm dome and an
        // amber corner lens was the clearest date mark on the tall bodies.
        bezel(q.metal,x-side*.014,y+.012,.046,.256,h-.05,.04,0x171a1f,.028)
        bezel(q.lights,x-side*.014,y+.058,.055,.23,.038,.016,0xeef3f7,.011,0,undefined,.007)
        bezel(q.lights,x-side*.014,y-.032,.057,.222,h*.4,.026,0xdde5ec,.022,0,undefined,.014)
        disc(q.lights,x-side*.062,y-.036,.06,.035,0xfff9ee,14)
        accent(q.lights,x+side*.112,y-.084,.056,.046,.048,0xb0641e)
      }
    }else{
      const tilt=side*(sport?.16:police?.076:.047),h=sport?.111:.161
      const at=sport?y-.014:y
      bezel(q.trim,x,at,.025,.372,h*.84,.038,0x1b1d23,.041,tilt)
      bezel(q.metal,x,at,.031,.352,h-.048,.021,0x474d56,.019,tilt)
      // One swept projector barrel per corner instead of a paired cell, and no
      // amber corner lens: a single slim housing with a bright inner streak is
      // how a modern headlamp reads at driving distance.
      bezel(q.lights,x,at,.045,.326,h-.082,.022,0xe4e9ee,.017,tilt,undefined,.02)
      disc(q.lights,x-side*.088,at+tilt*side*.088,.049,.041,0xfff9ee,16)
      accent(q.lights,x+side*.086,at+side*tilt*.086,.049,.148,.014,white,tilt)
      // A hairline daytime strip riding the lower lip of the housing.
      accent(q.lights,x,at-(sport?.041:.058),.042,.298,.011,0xf6f9fc,tilt)
    }
  }
}

function highLamp(q:Sections,s:Shape){
  const {H,model,roof,kind}=s
  const rear=station(s,roof.end).top+.012
  const onGlass=(y:number)=>roof.end-(roof.end-roof.back)*(y-rear)/(roof.y-.011-rear)
  if(s.big||kind==='hatch'){
    const hatch=kind==='suv'||kind==='hatch'||kind==='crossover'
    const y=model.height-(kind==='trail'?.042:.062),z=roof.back+(hatch?.18:.086)
    if(hatch){
      // Short overhang, with a recessed lamp and rear screen wiper below.
      const u=roof.half
      const {skin,colour}=roofSkin(q,s)
      skin.loft([[y-.036,u-.036,.129,0,z-.108],[y+.009,u+.01,.14,0,z-.104],
        [y+.047,u-.029,.118,0,z-.117]],colour,16,.226)
      const a=rear+.054,b=rear+.11
      q.trim.tube([0,a,onGlass(a)],[0,a,onGlass(a)+.044],.029,iron,8)
      q.trim.tube([0,a,onGlass(a)+.039],[-.312,b,onGlass(b)+.032],.013,iron,6,.009,false)
      q.trim.box(-.328,b,onGlass(b)+.019,.472,.023,.026,black)
    }
    q.trim.box(0,y-.011,z-.064,.498,.064,.185,black)
    bezel(q.tail,0,y-.012,z+.035,.414,.04,.015,ruby)
    if(!hatch)for(const d of [-1,1])accent(q.lights,d*.18,y-.012,z+.037,.042,.028,opal)
  }else{
    const y=rear+.083,z=onGlass(y+.018)-.006
    q.cabin.loft([[H-.014,.235,.071,0,z-.079],[y-.03,.253,.085,0,z-.081],
      [y+.024,.217,.048,0,z-.047]],iron,8,.15)
    accent(q.tail,0,y,z+.004,.387,.022,ruby)
  }
}

export function lightBar(q:Sections,top:number){
  for(const d of [-1,1])q.trim.box(.48*d,top+.018,-.09,.084,.104,.202,iron)
  q.trim.loft([[top+.045,.591,.127,0,-.09],[top+.08,.643,.152,0,-.09],
    [top+.113,.634,.144,0,-.09]],black,16,.174)
  for(const d of [-1,1]){
    const x=.328*d,colour=d<0?0xee3427:0x316dff
    q.lights.loft([[top+.081,.285,.14,x,-.09],[top+.158,.294,.147,x,-.09],
      [top+.175,.262,.129,x,-.09]],colour,12,.21)
    for(const e of [-1,1]){
      q.lights.frame(0,top+.119,-.09,e===1?0:PI)
      for(let i=-2;i<=2;i++)accent(q.lights,e*x+i*.096,0,.15,.079,.024,d<0?0xff8372:0x7cbcff)
      q.lights.frame()
    }
  }
  q.metal.box(0,top+.128,-.09,.067,.079,.281,steel)
}

/**
 * The end fittings. `ends` redirects each bumper into its own batch so the renderer can
 * bolt it to a pivot and tear it off; without it they merge into the body like every
 * other fitting.
 */
export function fittings(q:Sections,s:Shape,ends?:{front:Sections;rear:Sections}){
  const {kind,L,H}=s
  const both=()=>ends?[q,ends.front,ends.rear]:[q]
  for(const set of both())for(const b of Object.values(set))b.frame(0,0,-L,PI)
  bumper(ends?ends.front:q,s,false)
  const fit=modelFaces[kind]
  if(fit)fit(q,s,false)
  else front(q,s)
  for(const set of both())for(const b of Object.values(set))b.frame(0,0,L)
  bumper(ends?ends.rear:q,s,true)
  plate(q,s)
  if(fit)fit(q,s,true)
  else if(s.open)classicTail(q,s)
  else if(s.big)lampStack(q,s)
  else saloonTail(q,s)
  for(const set of both())for(const b of Object.values(set))b.frame()
  for(const d of [-1,1]){
    // Corner return reflectors. These were full-width amber and red blocks the
    // size of a hand, which is a US-market detail from the eighties; the same
    // fitting now sits as a narrow chip low on the valance, in a deep tint so it
    // only registers when the sun finds it.
    for(const e of [-1,1]){
      const z=e*(L-.326)
      const x=station(s,z).w
      const part=e===-1?q.lights:q.tail
      part.frame(d*x,H-(s.big?.294:.214),z,d*PI/2)
      bezel(part,0,0,.004,.088,.023,.009,e<0?0x7a4713:0x5a0d14,.034)
      part.frame()
    }
  }
  if(!s.open)highLamp(q,s)
  if(kind==='patrol')lightBar(q,s.model.height)
  if(kind==='ambulance'||kind==='bus'){
    const w=station(s,0).w
    for(const d of [-1,1])
      q.body.box(d*(w+.015),H*(kind==='bus'?.5:.55),0,.03,kind==='bus'?.55:.3,L*1.5,kind==='bus'?0x0e6b66:0xc22a2a)
    if(kind==='ambulance')lightBar(q,s.model.height)
    else{
      // Transit coach: roof air-conditioning pod and amber destination box.
      q.trim.box(0,H+.1,.3,1.3,.2,L*1.0,0x39464e)
      q.lights.box(0,H-.5,-L-.02,1.9,.42,.05,0xffd9a0)
    }
  }
}
