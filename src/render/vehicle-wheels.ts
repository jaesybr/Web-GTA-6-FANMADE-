import { keylineRim } from './keyline'
import { Group, Mesh } from 'three'
import { cos, PI, sin, TAU } from '../core/math'
import { models } from '../sim/vehicle'
import type { CarKind } from '../sim/vehicle'
import { Batch, shade } from './mesh'
import type { Tint, XYZ } from './mesh'
import type { Materials } from './materials'

const bright=0xdfe4e8,alloy=0xa8adb4,steel=0x6b7178,slate=0x45464b
const black=0x101114,graphite=0x272b31
// Rim radius / tyre radius, lug count and accent for each vehicle. Everything
// runs a large diameter on a shallow sidewall, which is what carries the load
// on a modern car; the off-road bodies keep enough rubber to look like tyres
// meant for gravel rather than a kerb.
const designs={
  cabrio:{rim:.781,lugs:5,badge:0xa71f23},
  coupe:{rim:.826,lugs:5,badge:0xf7af2d},
  sedan:{rim:.798,lugs:5,badge:0x163957},
  suv:{rim:.702,lugs:6,badge:0xd78128},
  truck:{rim:.612,lugs:6,badge:0x173845},
  limo:{rim:.744,lugs:6,badge:0xb7844a},
  hatch:{rim:.762,lugs:4,badge:0x28be99},
  muscle:{rim:.712,lugs:5,badge:0xc5421a},
  trail:{rim:.596,lugs:6,badge:0xf7b42d},
  crossover:{rim:.804,lugs:5,badge:0x00b9cd},
  hardtop:{rim:.786,lugs:5,badge:0xd0362a},
  lander:{rim:.634,lugs:6,badge:0xffc754},
  compact:{rim:.771,lugs:5,badge:0x234ea1},
  patrol:{rim:.768,lugs:5,badge:0xb0a798},
  evsedan:{rim:.84,lugs:5,badge:0x1f6f6b},
  evsuv:{rim:.8,lugs:5,badge:0x2e6f8e},
  evcompact:{rim:.73,lugs:4,badge:0x2fc4a2},
  turbohatch:{rim:.82,lugs:5,badge:0xd92b2b},
  evtruck:{rim:.68,lugs:6,badge:0x2f6f4f},
  luxsuv:{rim:.85,lugs:5,badge:0xb99a6b},
  supercar:{rim:.87,lugs:5,badge:0xffb300},
  gtcoupe:{rim:.83,lugs:5,badge:0x0d6e5f},
  wagon:{rim:.78,lugs:5,badge:0x5c7042},
  van:{rim:.72,lugs:6,badge:0x30465f},
  bus:{rim:.62,lugs:8,badge:0x1a7a6e},
  ambulance:{rim:.7,lugs:6,badge:0xc22a2a},
}

export const rimRatio=(kind:CarKind)=>designs[kind].rim

// Coordinates below are fractions of the rolling radius. The wheel's local
// +X axis points outwards at either end of the axle. A profile advances from
// the inboard edge of the tread around the shoulder to the outer bead.
type Profile=[x:number,r:number,tint:Tint]
function turn(b:Batch,n:number,rows:Profile[]){
  const start=b.count
  for(let j=0;j<rows.length;j++){
    const [x,r,c]=rows[j]
    const [a,h]=rows[j-1]??rows[j],[u,v]=rows[j+1]??rows[j]
    const k=1/Math.hypot(u-a,h-v)
    for(let i=0;i<n;i++){
      const y=cos(TAU*i/n),z=sin(TAU*i/n)
      b.vertex(x,y*r,z*r,(h-v)*k,(u-a)*y*k,(u-a)*z*k,c)
      if(!j)continue
      const p=start+j*n+i,q=start+j*n+(i+1)%n
      b.idx.push(p-n,q-n,q,p-n,q,p)
    }
  }
}

function disc(b:Batch,n:number,x:number,r:number,c:Tint,angle=0,y=0,z=0,normal=1){
  const k=b.count
  for(let i=0;i<n;i++){
    const a=angle+normal*TAU*i/n
    b.vertex(x,y+r*cos(a),z+r*sin(a),normal,0,0,c)
    if(i>=2)b.idx.push(k,k+i-1,k+i)
  }
}

// Local coordinates along a spoke and across it.
function at(a:number,x:number,r:number,d=0):XYZ{
  return [x,r*cos(a)-d*sin(a),r*sin(a)+d*cos(a)]
}

function tyre(b:Batch,kind:CarKind,r:number,cheap:boolean){
  const allTerrain=kind==='suv'||kind==='truck'||kind==='trail'||kind==='lander'
  const width=allTerrain?.251:kind==='coupe'||kind==='muscle'||kind==='hardtop'||kind==='crossover'?.233:.201
  const n=cheap?16:48
  // Two continuous contact bands span the grooves. Neither the painted
  // sidewall nor the off-road shoulder blocks exceed the rolling radius.
  const tread:Profile[]=cheap?[[-.294,.866,black],[-width,1,black],[width,1,black],
      [.31,.937,0x202024],[.344,r,0x242327]]:
    [[-.313,.78,black],[-.296,.911,0x1d1c20],[-width,1,graphite],
      [-.128,1,0x28272a],[-.103,.981,black],[-.08,1,0x252429],
      [.08,1,0x252429],[.103,.981,black],[.128,1,0x28272a],
      [width,1,0x222225],[.297,.947,0x28272b],[.325,.904,0x211f23],
      [.342,.856,0x28272a],[.35,r+.045,0x212025],[.352,r-.016,black]]
  turn(b,n,tread)
  disc(b,n,tread[0][0],tread[0][1],black,0,0,0,-1)
  if(kind==='muscle')turn(b,n,[[.352,.79,0xdecdae],[.357,.768,0xfff2da]])
  if(cheap)return
  // Narrow raised ribs and a moulded sidewall line. The roadster's whitewall is
  // gone: a low-profile carcass with a raised size stamp reads current, and the
  // rim now sits where the paint stripe used to be.
  turn(b,n,[[.337,.893,black],[.35,.874,0x393839],[.345,.862,graphite]])
  turn(b,n,[[.349,r+.062,0x2c2d31],[.356,r+.052,0x3d3f44],[.363,r+.02,0x2a2b30]])
  if(allTerrain){
    for(let i=0;i<n;i++){
      const a=i*TAU/n
      const row=(x:number,r:number,shift:number)=>[at(a,x,r,-.054+shift),at(a,x,r,.054+shift)]
      const p=row(.225,.992,0),q=row(.28,.986,.019),u=row(.333,.92,.042)
      b.quad(p[0],p[1],q[1],q[0],0x333236)
      b.quad(q[0],q[1],u[1],u[0],0x27282c)
      for(const j of [0,1]){
        const v=at(a,.289,.943,j?.078:-.039)
        if(j===0)b.quad(p[j],q[j],u[j],v,black)
        else b.quad(v,u[j],q[j],p[j],black)
      }
    }
  }
}

function hub(b:Batch,r:number,colour:Tint,badge:Tint,lugs:number,cheap:boolean){
  if(cheap){
    disc(b,12,.38,r,slate)
    disc(b,12,.385,r-.031,shade(colour,.65))
    disc(b,8,.389,.093,badge)
    return
  }
  turn(b,20,[[.26,r-.012,steel],[.348,r,colour],[.383,r-.028,colour],[.389,r-.051,steel]])
  disc(b,20,.389,r-.048,colour)
  const radius=r-.081
  for(let j=0;j<lugs;j++){
    const a=(j+.5)*TAU/lugs,y=cos(a)*radius,z=sin(a)*radius
    disc(b,8,.392,.036,graphite,a,y,z)
    disc(b,6,.397,.023,bright,a,y,z)
  }
  turn(b,16,[[.39,.101,slate],[.405,.091,bright],[.411,.079,alloy]])
  disc(b,16,.412,.08,badge)
  // The split horizon repeats the badge on the boot.
  b.quad([.414,-.018,-.055],[.414,.001,-.055],[.414,.001,.055],[.414,-.018,.055],bright)
  disc(b,8,.415,.023,bright,0,.028,0)
}

// A tapered aerofoil in the plane of the rim. Its leading edge catches
// the light as it turns. Use only the face on the single-draw wheel.
function blade(b:Batch,a:number,inner:number,outer:number,base:number,tip:number,offset:number,top:number,colour:Tint,cheap:boolean){
  const recess=colour===graphite?.061:0
  const p=(x:number,r:number,d:number)=>at(a,x-recess,r,d)
  const i=p(.337,inner,offset-base),j=p(.337,inner,offset+base)
  const u=p(.31,outer,top-tip),v=p(.31,outer,top+tip)
  if(cheap){
    b.quad(i,u,v,j,shade(colour,.39),0,0,1,1,shade(colour,.78))
    return
  }
  const backI=p(.209,inner,offset-base),backJ=p(.209,inner,offset+base)
  const backU=p(.227,outer,top-tip),backV=p(.227,outer,top+tip)
  const k=p(.35,inner,offset-.52*base),w=p(.323,outer,top-.52*tip)
  b.quad(i,u,w,k,shade(colour,1.45))
  b.quad(k,w,v,j,shade(colour,.82),0,0,1,1,shade(colour,1.18))
  b.quad(backI,backU,u,i,shade(colour,.55))
  b.quad(j,v,backV,backJ,shade(colour,.32))
  b.quad(j,backJ,backI,i,steel)
}

function alloys(b:Batch,trim:Batch,kind:CarKind,r:number,cheap:boolean){
  const classic=kind==='cabrio',sport=kind==='coupe',touring=kind==='sedan'
  if(kind==='compact'){
    // Eight scalloped wheel-cover vanes with unpainted trailing edges.
    for(let i=0;i<8;i++){
      const a=TAU*i/8
      blade(b,a,.181,r-.036,.058,.088,.014,.091,alloy,cheap)
      if(!cheap)blade(trim,a,.218,r-.088,.019,.041,.033,.116,slate,false)
    }
  }else if(kind==='lander'){
    for(let i=0;i<6;i++){
      const a=TAU*i/6
      blade(b,a,.169,r-.032,.118,.174,0,0,slate,cheap)
      if(!cheap){
        blade(b,a,.239,r-.057,.063,.081,0,0,alloy,false)
        for(const h of [-.133,.133]){
          disc(b,6,.372,.017,bright,0,(r-.042)*cos(a+h),(r-.042)*sin(a+h))
        }
      }
    }
  }else if(kind==='hardtop'){
    for(let i=0;i<5;i++){
      const a=TAU*i/5+PI/5
      blade(b,a,.179,r-.042,.114,.193,0,.01,steel,cheap)
      if(!cheap){
        trim.quad(at(a,.354,.229,-.034),at(a,.329,r-.074,-.061),
          at(a,.329,r-.074,.081),at(a,.354,.229,.034),black)
        blade(b,a,.216,r-.049,.023,.027,0,.018,bright,false)
      }
    }
  }else if(kind==='crossover'){
    // Split Y spokes with a shadowed pocket behind the machined arms.
    for(let i=0;i<5;i++){
      const a=TAU*i/5
      blade(trim,a,.176,r-.061,.084,.193,0,.061,graphite,cheap)
      for(const d of [-1,1])blade(b,a,.183,r-.041,.041,.044,d*.033,d*.166+.062,d>0?bright:alloy,cheap)
    }
  }else if(kind==='trail'){
    b.frame(0,0,0,PI/2)
    trim.frame(0,0,0,PI/2)
    keylineRim(b,trim,0,0,.32,1,cheap)
    b.frame()
    trim.frame()
  }else if(kind==='muscle'){
    // Deep dish with five flared cast spokes and milled faces.
    for(let i=0;i<5;i++){
      const a=i*TAU/5
      blade(b,a,.154,r-.056,.093,.113,0,0,alloy,cheap)
      if(!cheap)trim.quad(at(a,.357,.217,-.069),at(a,.33,r-.102,-.08),
        at(a,.33,r-.102,.08),at(a,.357,.217,.069),graphite)
    }
    if(!cheap)turn(b,30,[[.287,r-.074,steel],[.343,r-.066,bright],[.36,r-.049,bright]])
  }else if(kind==='hatch'){
    // Broad petal spokes with a mint insert and a cream outer lip.
    for(let i=0;i<5;i++){
      const a=i*TAU/5
      blade(b,a,.205,r-.037,.136,.24,.015,.072,0xe4e0ce,cheap)
      if(!cheap)trim.quad(at(a,.354,.292,-.021),at(a,.331,r-.099,-.047),
        at(a,.331,r-.099,.126),at(a,.354,.292,.059),0x284749)
    }
    if(!cheap)turn(b,30,[[.293,r-.082,alloy],[.331,r-.07,bright],[.338,r-.033,0xffecd1]])
  }else if(kind==='limo'){
    // Turbine wheel with a brushed centre and polished leading edges.
    for(let i=0;i<18;i++){
      const a=i*TAU/18
      blade(b,a,.216,r-.028,.05,.083,-.017,.134,i%2?bright:alloy,cheap)
    }
    if(!cheap)turn(b,36,[[.324,.332,alloy],[.354,.295,bright],[.355,.219,alloy]])
  }else if(classic){
    for(let i=0;i<15;i++)blade(b,i*TAU/15,.206,r-.037,.026,.052,-.02,.024,bright,cheap)
  }else if(touring){
    for(let i=0;i<10;i++){
      const a=TAU*i/10
      blade(b,a,.19,r-.029,.03,.042,.014,.105,alloy,cheap)
      if(!cheap)blade(b,a-.135,.256,r-.03,.012,.016,.019,.069,bright,false)
    }
  }else{
    const n=sport?5:6
    for(let i=0;i<n;i++){
      const a=i*TAU/n
      if(!sport)blade(trim,a,.214,r-.065,.074,.104,0,0,graphite,cheap)
      for(const side of [-1,1]){
        const spread=sport?.167:.102
        blade(b,a,.184,r-(sport?.067:.046),sport?.032:.047,sport?.036:.05,
          side*.035,side*spread+(sport?.058:0),side>0?bright:alloy,cheap)
      }
    }
  }
}

function stamped(b:Batch,trim:Batch,r:number,police:boolean,cheap:boolean){
  const colour=police?graphite:steel,n=police?10:8
  // A dished centre and vent holes with a bevel catching light at the edge.
  if(cheap)disc(b,16,.302,r-.034,shade(colour,.67))
  else{
    turn(b,32,[[.267,r-.026,slate],[.304,r-.077,colour],[.337,.278,colour]])
    disc(b,24,.337,.28,colour)
  }
  for(let i=0;i<n;i++){
    const a=i*TAU/n
    const d=(r+.161)*.5,y=cos(a)*d,z=sin(a)*d
    if(!cheap)disc(b,10,.338,.079,police?slate:alloy,a,y,z)
    disc(trim,cheap?6:10,.34,.064,black,a,y,z)
  }
}

export function vehicleWheel(m:Materials,kind:CarKind,cheap=false){
  const group=new Group(),trim=new Batch(m.detail)
  const rubber=cheap?trim:new Batch(m.rubber),metal=cheap?trim:new Batch(m.metal)
  const {rim:r,badge,lugs}=designs[kind]
  const stampedSteel=kind==='patrol'||kind==='truck'
  const dark=kind==='patrol'||kind==='coupe'
  tyre(rubber,kind,r,cheap)
  // Recessed barrel, rotor and polished lip.
  disc(trim,cheap?16:32,.101,r+.019,cheap?0x353438:black)
  if(cheap)turn(metal,16,[[.355,r+.014,dark?steel:alloy],[.309,r-.06,dark?slate:steel]])
  else{
    turn(metal,40,[[.354,r+.017,steel],[.364,r-.008,dark?alloy:bright],
      [.349,r-.044,dark?steel:bright],[.31,r-.067,slate],[.073,r-.067,graphite]])
    if(!stampedSteel){
      disc(metal,36,.149,.46,0x6f7276)
      turn(metal,24,[[.151,.47,0x62656a],[.152,.5,0x7e8185]])
      if(kind==='coupe')for(let i=0;i<24;i++){
        const a=i*PI/12,d=r-.177
        disc(trim,5,.155,.015,0x323235,a,d*cos(a),d*sin(a))
      }
    }
  }
  if(stampedSteel)stamped(metal,trim,r,kind==='patrol',cheap)
  else alloys(metal,trim,kind,r,cheap)
  hub(metal,kind==='cabrio'?.268:kind==='suv'?.251:.229,kind==='suv'?slate:bright,badge,lugs,cheap)
  if(!cheap){
    rubber.finish(group,{name:'Tyre'})
    metal.finish(group,{name:'Wheel rim'})
  }
  trim.finish(group,{name:cheap?'Street wheels':''})
  // Scale the vertices once so the runtime pivot and mirror transforms stay
  // identical for the detailed and simple wheels.
  const radius=models[kind].radius
  group.traverse(o=>{
    if(o instanceof Mesh)o.geometry.scale(radius,radius,radius)
  })
  return group
}
