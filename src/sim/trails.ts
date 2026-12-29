import {abs,clamp,cos,distSq,hypot,max,sin,smooth,sq} from '../core/math'
import type {Point} from '../core/math'
import type {Vehicle} from './vehicle'
import type {Bike} from './motorcycles'
import type {City} from '../world/city'

export const trackLife=56
export const trackLimit=1792
export const cloudLimit=768
export interface Strip extends Point {
  y:number
  ax:number;az:number;leftX:number;leftZ:number;rightX:number;rightZ:number
  start:number;end:number;ageAt:number
  textureAt:number;length:number
}
export type Medium='rubber'|'burn'|'mist'|'grass'|'sand'|'surf'
export interface Kickup extends Point {
  medium:Medium
  y:number;vx:number;vz:number;power:number;at:number;seed:number
}

class Ring<T> {
  private pool:T[]=[]
  head=0
  length=0
  constructor(readonly limit:number){}
  add(item:T) {
    this.pool[(this.head+this.length)%this.limit]=item
    if(this.length===this.limit)this.head=(this.head+1)%this.limit
    else this.length++
  }
  shift() {
    if(this.length){
      this.length--
      this.head=(this.head+1)%this.limit
    }
  }
  get(i:number){return this.pool[(this.head+i)%this.limit]}
  clear(){this.head=this.length=0}
}

interface Patch extends Point {
  y:number;nx:number;nz:number;power:number;at:number;along:number
}
type Print=[Patch?,Patch?,Patch?,Patch?]

/** Sample contact patches after the solver, independently of display rate.
 * Rubber persists in simulation time. Water advances the wear clock so marks
 * washed away by a shower cannot reappear when the road dries. */
export class TyreTrails {
  readonly strips=new Ring<Strip>(trackLimit)
  readonly clouds=new Ring<Kickup>(cloudLimit)
  private previous=new WeakMap<Vehicle|Bike,Print>()
  wear=0
  private tick=0
  clear(){
    this.strips.clear()
    this.clouds.clear()
    this.previous=new WeakMap()
  }
  private mark(prints:Print,index:number,x:number,y:number,z:number,at:number,power:number,width:number){
    const old=prints[index]
    if(!old||at-old.at>.14||at<old.at||abs(old.y-y)>.05||sq(x-old.x)+sq(z-old.z)>sq(2.4)){
      prints[index]={x,y,z,nx:0,nz:0,power:0,at,along:0}
      return
    }
    const dx=x-old.x,dz=z-old.z
    const length=hypot(dx,dz)
    if(length<.241)return
    let nx=-dz/length*width,nz=dx/length*width
    if(nx*old.nx+nz*old.nz<0){nx=-nx;nz=-nz}
    const start=old.nx||old.nz
    this.strips.add({ax:old.x,az:old.z,x,y,z,leftX:start?old.nx:nx,leftZ:start?old.nz:nz,rightX:nx,rightZ:nz,
      start:old.power,end:power,ageAt:this.wear,textureAt:old.along,length})
    old.x=x;old.y=y;old.z=z;old.nx=nx;old.nz=nz
    old.power=power;old.at=at;old.along+=length
  }
  private sample(c:Vehicle|Bike,city:City,at:number,wet:number,player:boolean){
    const speed=hypot(c.vx,c.vz)
    const gripLoss=max(c.slip,clamp((abs(c.sideSpeed)-1.2)*.17))
    // A burnout scrubs the road at wheel speed rather than car speed, so the driven
    // axle earns smoke from a standstill and keeps earning it through a donut. It only
    // counts short of a rolling pace; once the car is driving away, ground speed and
    // the rubber it lays take the job over.
    const burning='burn' in c?c.burn:0
    const spun=max(gripLoss,burning*.98)*(1-smooth(4.6,12,speed))
    if(speed<2.1&&spun<.12){this.previous.delete(c);return}
    const moving=smooth(2.1,7.7,speed)
    const braking=c.brake&&c.role!=='traffic'?smooth(9,22,abs(c.speed)):0
    const rear=max(moving,spun)*max(smooth(.18,.94,gripLoss),braking*.54,burning*.95)
    const front=moving*max(smooth(.57,1,gripLoss)*.34,braking*.71)
    const dry=1-smooth(.04,.81,wet)
    const deposit=rear*dry>.015||front*dry>.015
    const bike='spot' in c
    const id=bike?c.kind==='sport'?-3:-2:c.id
    // A held burnout boils a column of smoke, so the player's rear axle reports in
    // every frame instead of every other. Everyone else stays on the cheap rate.
    const cadence=player?spun>.42?1:3:5
    const emit=(this.tick+id)%cadence===0
    if(!deposit&&this.previous.has(c))this.previous.delete(c)
    if(!deposit&&!emit)return
    let prints=this.previous.get(c)
    if(!prints&&deposit){prints=[];this.previous.set(c,prints)}
    const s=sin(c.h),b=cos(c.h)
    const {width,radius,wheelbase}=c.model
    const halfTrack=width*.5-radius*.322
    const point={x:0,z:0}
    for(let i=0;i<4;i++){
      // Cars list their wheels front-left, rear-left, front-right, rear-right, which
      // is the order `wheelGround` and the tyre pivots use. A bike carries two, in
      // the first pair, read as the rear tyre then the nose.
      if(bike&&i>1)continue
      const aft=bike?!i:(i&1)===1
      const amount=(aft?rear:front)*dry
      if(!aft&&amount<=.015)continue
      const side=i<2?-1:1
      // A car pinned on the pedal works the same arm's width of road over and over.
      // The strip builder needs real distance between samples before it prints, so the
      // contact point is walked side to side — without that a standstill burnout lays
      // nothing, and with it the tyre scuffs a dark patch the way one really does.
      const scuff=spun>.5&&speed<1.3&&aft?sin(this.tick*1.9+id+side*.7)*.19:0
      const lateral=(bike?(aft?c.model.radius:c.model.nose)*.12*sin(c.lean):side*halfTrack)+scuff
      const forward=(aft?-.5:.5)*wheelbase
      const x=point.x=c.x+b*lateral+s*forward
      const z=point.z=c.z+s*lateral-b*forward
      const ground=city.ground(point)
      const surface=city.surface(point)
      if(abs(c.y-ground)>.26&&surface!=='water'){
        if(prints)prints[i]=undefined
        continue
      }
      const hard=surface==='asphalt'||surface==='concrete'
      if(hard&&amount>.015&&prints)this.mark(prints,i,x,ground,z,at,amount,bike?(aft?.079:.053):radius*.378)
      else if(prints)prints[i]=undefined
      if(!emit||!aft)continue
      let medium:Medium,power:number
      if(surface==='sand'||surface==='grass'){
        medium=surface
        power=moving*(.48+rear*.52)*(1-.72*wet)
      }else if(surface==='water'){
        medium='surf'
        power=moving
      }else if(wet>.12){
        medium='mist'
        power=smooth(.12,.88,wet)*smooth(3,18,speed)*(.75+.25*gripLoss)
      }else if(spun>.42&&speed<9){
        // Boiling the rears on purpose gets the thick, long-lived cloud rather than
        // the thin wisp that follows a tyre which merely lost grip for a moment.
        medium='burn'
        power=rear*dry
      }else{
        medium='rubber'
        power=rear*dry
      }
      if(power<.047)continue
      const seed=this.tick*17+id*145+side*43
      const fan=(bike?sin(seed*17)*.6:side)*(medium==='surf'?3.4:medium==='mist'?1.65:medium==='burn'?1.32:.57)
      const drag=medium==='mist'?.34:.18
      this.clouds.add({x,z,y:ground+.097,medium,power,at,seed,vx:c.vx*drag+b*fan,vz:c.vz*drag+s*fan})
    }
  }
  update(city:City,cars:readonly Vehicle[],target:Point,ride:Vehicle|Bike|null,at:number,dt:number,wet:number){
    this.wear+=dt*(1+wet*9)
    this.tick++
    while(this.strips.length&&this.wear-this.strips.get(0).ageAt>trackLife)this.strips.shift()
    // Burnout smoke is deliberately long-lived, so the retained window has to cover it.
    while(this.clouds.length&&at-this.clouds.get(0).at>3.45)this.clouds.shift()
    // Reserve the newest slots for the player's wheels in heavy rain.
    for(const c of cars){
      if(c===ride||c.role==='parked'||distSq(c,target)>sq(59))continue
      if(c.role==='traffic'&&(wet<=.12||(this.tick+c.id)%5!==0))continue
      this.sample(c,city,at,wet,false)
    }
    if(ride)this.sample(ride,city,at,wet,true)
  }
}
