import { abs, angle, approach, bearing, clamp, cos, damp, dist, distSq, max, min, mix, sign, sin, smooth, sq, translate } from '../core/math'
import type { Point } from '../core/math'
import { LANE, pathPoint, remainingRoute, signal } from '../world/roads'
import type { Junction } from '../world/roads'
import type { City } from '../world/city'
import { rackTravel, resolveWorld, setSpeed, settleWheels, updateMotor, wheelGround } from './vehicle'
import type { BreakPost, Vehicle } from './vehicle'

// Path points are copied junction coordinates, so an exact key recovers the
// street node — and with it the signal head — behind any turn a route makes.
let spots:Map<string,Junction>|null=null
function junctionAt(city:City,p:Point){
  if(!spots){
    spots=new Map()
    for(const n of city.roads.nodes)spots.set(n.x+','+n.z,n)
  }
  return spots.get(p.x+','+p.z)
}

/** A navigation controller for cars that can leave the prescribed traffic lanes.
 * Pursuits and races share tracking, steering, corner braking and a short stuck recovery. */
export class Pilot {
  path:Point[]=[]
  private destination:Point={x:0,z:0}
  private replan=0
  private jam=0
  private reverse=0
  private reverseSign=1
  private moved:Point
  private check=0
  stalled=0
  /** Seconds spent holding at a red light. While it runs the jam recovery
   * sleeps — a lawful stop is not a car that cannot find its way out. */
  private hold=0
  target:Point
  speedLimit=0
  constructor(readonly c:Vehicle) {
    this.moved={x:c.x,z:c.z}
    this.target=c
  }
  private route(city:City,goal:Point,dt:number,direct:boolean) {
    const c=this.c
    const len=dist(c,goal)
    this.replan-=dt
    if(direct) {
      this.path.length=0
      this.replan=0
      return goal
    }
    if(this.replan<=0||distSq(goal,this.destination)>sq(19)||!this.path.length) {
      this.path=city.roads.path(c,goal)
      this.replan=.57+(c.id%11)*.021
      this.destination={x:goal.x,z:goal.z}
    }
    const remaining=remainingRoute(this.path,c)
    this.path=remaining.points
    if(!this.path.length)return goal
    const look=clamp(7+abs(c.speed)*.56,7,24)
    const a=pathPoint(this.path,look)
    const b=pathPoint(this.path,look+3.5)
    if(distSq(a,b)<.06 || len<9)return a
    const heading=bearing(a,b)
    const offset=clamp(len/21)*LANE*.74
    return translate(a,heading,0,offset)
  }
  drive(city:City,autos:Vehicle[],goal:Point,maxSpeed:number,dt:number,opts:{breakPost?:BreakPost;direct?:boolean;arrive?:number;targetCar?:Vehicle|null;pressure?:boolean;urgent?:boolean;clock?:number}={}) {
    const c=this.c
    const previous=abs(c.speed)
    this.hold=max(0,this.hold-dt)
    const aim=this.target=this.route(city,goal,dt,!!opts.direct)
    const error=angle(bearing(c,aim)-c.h)
    const turn=abs(error)
    let target=maxSpeed
    if(this.path.length>1) {
      const look=clamp(9+previous*.82,8,37)
      const a=pathPoint(this.path,look*.58),b=pathPoint(this.path,look+7)
      const corner=distSq(a,b)>.25?abs(angle(bearing(a,b)-c.h)):0
      target=min(target,mix(maxSpeed,9.6,smooth(.14,1.32,corner)))
    }
    target=min(target,mix(maxSpeed,5.3,smooth(.22,1.39,turn)))
    // Red means stop, the same as any other driver. Only a car that is on the
    // suspect gets the junctions blown through; a cruiser answering a call
    // still owns the public, and a running patrol that flattens a minivan has
    // made the call worse, not better.
    if(!opts.urgent&&opts.clock!==undefined&&this.path.length>1&&!opts.direct) {
      let along=dist(c,this.path[0])
      for(let i=1;i<this.path.length;i++){
        along+=dist(this.path[i-1],this.path[i])
        if(along>13+previous*2.15)break
        const j=junctionAt(city,this.path[i])
        if(!j)continue
        if(!j.signal){continue}
        const dz=this.path[i].z-this.path[i-1].z,dx=this.path[i].x-this.path[i-1].x
        if(signal(j,abs(dz)>abs(dx),opts.clock)==='green')continue
        const gap=along-4.1
        if(gap>max(2.4,previous*.62)){
          target=min(target,max(0,min(Math.sqrt(26*gap),gap*2.1)))
          if(previous<1.1)this.hold=.7
        }
        break
      }
    }
    const distance=dist(c,goal)
    if(opts.arrive) {
      const gap=max(0,distance-opts.arrive)
      target=min(target,Math.sqrt(21*gap),gap*2.25)
    }
    if(opts.pressure && distance<12)target=min(target,7.8+distance*1.15)
    // Nobody saws at the wheel at speed. The lock eases off as the road comes
    // in, so a lane change is a shoulder roll of the rim, not a full spin —
    // full lock stays available for the parking lot and the desperate.
    let steer=clamp(error*(1.94-.66*smooth(6.5,17,previous)),-1,1)
    const horizon=clamp(4+previous*.54,6,22)
    let company=0
    for(const b of autos){
      if(c===b||b===opts.targetCar||distSq(c,b)>sq(horizon+3))continue
      if(b.role!=='police')company++
      const dx=b.x-c.x,dz=b.z-c.z
      const along=dx*sin(c.h)-dz*cos(c.h)
      const across=dx*cos(c.h)+dz*sin(c.h)
      if(along<1.8||along>horizon||abs(across)>2.77)continue
      if(b.role==='police'&&c.role==='police'&&abs(across)<1.92) {
        target=min(target,max(0,b.speed+along-7))
      }
      const avoidance=across<-.02?1:-1
      steer+=avoidance*smooth(horizon,1.3,along)*smooth(2.76,.02,abs(across))*1.44
      if(abs(across)<1.87&&along<9)target=min(target,max(4.8,along+abs(b.speed)))
    }
    // Thick traffic is a reason to slow down on its own. A patrol that threads
    // a jam at twenty is one fender-bender away from a second scene.
    if(company>3&&!opts.urgent)target=min(target,10.6)
    else if(company>3)target=min(target,14.8)
    this.check+=dt
    if(this.check>.48){
      const progress=dist(c,this.moved)
      if(progress<.72&&distance>7&&this.hold<=0) {
        this.stalled+=this.check
        this.jam+=this.check
      }else{
        this.stalled=max(0,this.stalled-this.check)
        this.jam=this.hold>0?0:this.jam
      }
      this.moved={x:c.x,z:c.z}
      this.check=0
      if(this.jam>.84&&!this.reverse) {
        this.reverse=.95
        this.reverseSign=(sign(error)||1)
        this.jam=0
        this.replan=0
      }
    }
    if(this.reverse>0){
      this.reverse=max(0,this.reverse-dt)
      target=-5.9
      steer=-this.reverseSign
    }
    c.steer=damp(c.steer,clamp(steer,-1,1),7.6,dt)
    // A piloted car never runs through drive(), so its own rim has to be wound
    // here: a wheel that stays straight while the car turns reads as unmanned.
    // An autonomous driver trims the wheel far less than a person does.
    c.helm=approach(c.helm,-c.steer*rackTravel(c.model)*.44,7.4*dt)
    c.throttle=damp(c.throttle,target>c.speed?1:0,7,dt)
    c.brake=target<c.speed-2
    const speed=approach(c.speed,target,(c.brake?19.2:10.65)*dt)
    const yaw=c.steer*sign(speed)*smooth(.13,4.2,abs(speed))*2.12/(1+.00119*sq(speed))
    c.yawRate=damp(c.yawRate,yaw,10.6,dt)
    c.h=angle(c.h+(c.yawRate+c.spin)*dt)
    c.spin=damp(c.spin,0,4.64,dt)
    const terrain=wheelGround(c,city)
    c.roll=damp(c.roll,clamp(c.yawRate*speed*.0044,-.106,.106)+clamp(terrain.roll,-.34,.34),9,dt)
    c.pitch=damp(c.pitch,(c.brake?.052:-.017*c.throttle)+clamp(terrain.pitch,-.3,.34),9,dt)
    c.slip=clamp((abs(c.yawRate*speed)-16)*.062)
    setSpeed(c,speed,damp(c.sideSpeed,-c.yawRate*speed*.056,8,dt))
    c.x+=c.vx*dt;c.z+=c.vz*dt
    c.y=damp(c.y,terrain.ride,12,dt)
    c.wheel+=c.speed*dt/c.model.radius
    resolveWorld(c,city,opts.breakPost)
    settleWheels(c,.07,dt)
    updateMotor(c,dt)
    this.speedLimit=target
  }
}
