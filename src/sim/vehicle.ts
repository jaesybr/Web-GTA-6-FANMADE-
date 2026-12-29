import { abs, angle, approach, clamp, cos, damp, distSq, hypot, max, min, mix, PI, sign, sin, smooth, sq, translate } from '../core/math'
import type { Point, Pose } from '../core/math'
import {intact,recordStrike} from './damage'
import {carSpecs} from './car-specs'
import type {Puncture} from './glass'
import {intactGlass} from './glass'
import {intactLids,intactLimits} from './lids'
import {intactHang,intactParts} from './parts'
import {rainPenalty,stock,stopping} from './tuning'
import type {Tuning} from './tuning'
import type {Panels} from './damage'
import type {Dent} from './damage'
import type { City } from '../world/city'
import { circleVsSolid } from '../world/spatial'
import { seabedHeight, waterHeight } from '../world/tides'
import type { Solid, Hit } from '../world/spatial'

export type CarKind = 'cabrio' | 'coupe' | 'sedan' | 'suv' | 'truck' | 'patrol' | 'limo' | 'hatch' | 'muscle' | 'trail' | 'crossover' | 'hardtop' | 'lander' | 'compact' |
  'evsedan' | 'evsuv' | 'evcompact' | 'turbohatch' | 'evtruck' | 'luxsuv' | 'supercar' | 'gtcoupe' | 'wagon' | 'van' | 'bus' | 'ambulance'
export interface Model {
  name: string
  length: number
  width: number
  height: number
  wheelbase: number
  radius: number
  mass: number
  maxSpeed: number
  power: number
  grip: number
  steering?: {input:number;lock:number;response:number}
  /** Steering wheel turns from centre to lock. Drives the rim's travel, not the
   * tyres: cornering authority still comes from `steering.lock`. */
  turns?: number
  colors: readonly number[]
}
export const models: Record<CarKind, Model> = {
  cabrio: {name:'Solstice S8',length:4.88,width:1.94,height:1.34,wheelbase:2.91,radius:.34,mass:1.65,maxSpeed:54,power:10.4,grip:1,turns:2.7,colors:[0xc92f31,0xef784c,0x1a999f,0xfcf1dc,0xe3bf88,0x354567]},
  coupe: {name:'Vela GT',length:4.38,width:1.91,height:1.21,wheelbase:2.57,radius:.338,mass:1.38,maxSpeed:67,power:13.2,grip:1.18,turns:2.4,colors:[0xe1b124,0xf0eeec,0xc12b30,0x213449,0x276ed9,0x20272f]},
  sedan: {name:'Regent LX',length:4.69,width:1.84,height:1.47,wheelbase:2.75,radius:.337,mass:1.6,maxSpeed:48,power:8.8,grip:1,turns:2.9,colors:[0x222933,0xeee9dd,0xabb4bb,0x877974,0x553338,0x324564,0x182527,0x2c5d69]},
  suv: {name:'Mesa Trail',length:4.74,width:2,height:1.88,wheelbase:2.8,radius:.395,mass:2.3,maxSpeed:43,power:8.2,grip:.98,turns:3.1,colors:[0xe5e5e1,0x222124,0x36383c,0x414c50,0x4b5942,0x1f2838,0xebe8dd]},
  truck: {name:'Foreman V8',length:5.31,width:2.06,height:1.83,wheelbase:3.24,radius:.406,mass:2.22,maxSpeed:45,power:9,grip:.9,turns:3.5,colors:[0xc2c6c9,0x8f3223,0xeee9e2,0x242527,0x35435b,0x173f3c]},
  patrol: {name:'City Interceptor',length:4.84,width:1.93,height:1.51,wheelbase:2.86,radius:.356,mass:1.84,maxSpeed:58,power:11,grip:1.1,turns:2.5,colors:[0x15202e]},
  limo: {name:'Aureline L8',length:7.48,width:1.98,height:1.56,wheelbase:5.23,radius:.36,mass:2.78,maxSpeed:46,power:7.35,grip:1.03,steering:{input:.76,lock:.604,response:6.7},turns:3.4,colors:[0x263556,0x201e26,0xf2ecdf,0x421e33,0x172f35]},
  hatch: {name:'Mimo 3',length:3.56,width:1.72,height:1.49,wheelbase:2.36,radius:.303,mass:1.054,maxSpeed:41,power:8.37,grip:1.048,steering:{input:1.23,lock:1.24,response:10.8},turns:2.4,colors:[0x23c7a1,0xf95a55,0xffbd27,0x40a9ec,0x6c63be,0x20313b,0xdbddce]},
  muscle: {name:'Riptide 440',length:5.06,width:1.99,height:1.38,wheelbase:2.956,radius:.364,mass:1.826,maxSpeed:55.5,power:14.86,grip:.964,steering:{input:.947,lock:.914,response:7.28},turns:2.6,colors:[0xd75d1b,0x924019,0x247987,0xd9d4ae,0xd52e38,0x292539,0x8aa539]},
  trail: {name:'Keyline 4×4',length:3.88,width:1.85,height:1.873,wheelbase:2.34,radius:.392,mass:1.587,maxSpeed:42.5,power:9.08,grip:1.019,steering:{input:1.092,lock:1.115,response:8.26},turns:2.7,colors:[0xffb522,0x2788ad,0x487963,0xbc3927,0x264451,0xf5e8c7,0x8bcacc]},
  crossover: {name:'Lumera VX',length:4.868,width:1.988,height:1.704,wheelbase:2.926,radius:.381,mass:2.086,maxSpeed:61.7,power:13.51,grip:1.131,steering:{input:1.07,lock:.954,response:10.68},turns:2.9,colors:[0x097e92,0xe3e2d8,0x923e49,0x353147,0x315463,0xbfc7d2,0xc89b57]},
  hardtop: {name:'Bravura 6S',length:5.04,width:2.012,height:1.456,wheelbase:2.972,radius:.36,mass:1.928,maxSpeed:59.2,power:15.46,grip:.982,steering:{input:.92,lock:.932,response:7.64},turns:2.8,colors:[0xc12f41,0xdfbe26,0x593d78,0x251d2c,0xf3ebe1,0x2a695e,0xec7145]},
  lander: {name:'Torren K4',length:4.752,width:1.964,height:1.996,wheelbase:2.854,radius:.411,mass:2.553,maxSpeed:45.9,power:10.44,grip:1.056,steering:{input:.84,lock:.868,response:6.18},turns:3.3,colors:[0x729252,0xd8c196,0x41444d,0xfaf9ee,0x763929,0x438890,0xef9a23]},
  compact: {name:'Senda 1.8',length:4.416,width:1.783,height:1.472,wheelbase:2.648,radius:.318,mass:1.247,maxSpeed:46.5,power:8.04,grip:1.067,steering:{input:1.157,lock:1.133,response:10.06},turns:2.6,colors:[0x548cd6,0xd4dae2,0xfaf9f1,0x262c3e,0x882839,0x298e7d,0xccb582]},
  evsedan: {name:'Corrent EV',length:4.97,width:1.93,height:1.44,wheelbase:3.0,radius:.35,mass:2.1,maxSpeed:63,power:14,grip:1.12,steering:{input:1.04,lock:1.06,response:9.4},turns:2.5,colors:[0xe8ebe6,0x1b2430,0x1f6f6b,0x8b949c,0xa32638,0x40567c]},
  evsuv: {name:'Duna Volt',length:4.9,width:2.02,height:1.66,wheelbase:3.03,radius:.4,mass:2.5,maxSpeed:54,power:13,grip:1.06,steering:{input:.92,lock:.94,response:7.6},turns:2.9,colors:[0xdfe4e0,0x232a33,0x2e6f8e,0x6f7d5e,0x9aa4ac,0x5c1f28]},
  evcompact: {name:'Gota EV',length:4.03,width:1.8,height:1.57,wheelbase:2.6,radius:.32,mass:1.6,maxSpeed:45,power:8.6,grip:1.08,steering:{input:1.2,lock:1.18,response:10.4},turns:2.5,colors:[0x2fc4a2,0xf2f0e4,0xffc94a,0x3b5bd6,0xd8455f,0x7d848b]},
  turbohatch: {name:'Fiera T',length:4.2,width:1.86,height:1.45,wheelbase:2.65,radius:.33,mass:1.35,maxSpeed:58,power:12.4,grip:1.2,steering:{input:1.26,lock:1.27,response:11.2},turns:2.2,colors:[0xd92b2b,0xf6f3ea,0x1c2129,0x3d7dd8,0xc8cfd6,0xf0a51c]},
  evtruck: {name:'Cargador EL',length:5.45,width:2.07,height:1.8,wheelbase:3.4,radius:.42,mass:2.9,maxSpeed:47,power:13.8,grip:.98,steering:{input:.82,lock:.86,response:6.2},turns:3.2,colors:[0x2f6f4f,0xcfd4d2,0x1d2531,0xb8552e,0x556677,0xe6e2d4]},
  luxsuv: {name:'Monarca S',length:4.92,width:2.05,height:1.72,wheelbase:2.99,radius:.41,mass:2.6,maxSpeed:60,power:14.2,grip:1.05,steering:{input:.95,lock:.92,response:8.1},turns:2.8,colors:[0x0f1622,0xe9e6dc,0x3d4a5c,0x67131c,0x1f4740,0x8d7a52]},
  supercar: {name:'Halcyon X',length:4.57,width:1.97,height:1.2,wheelbase:2.63,radius:.345,mass:1.45,maxSpeed:82,power:20,grip:1.3,steering:{input:1.42,lock:1.32,response:12.4},turns:2.1,colors:[0xffb300,0xc01f2f,0x1049a8,0xf2efe6,0x23272e,0x6f2b8c]},
  gtcoupe: {name:'Corsair 450T',length:4.85,width:1.96,height:1.3,wheelbase:2.8,radius:.35,mass:1.75,maxSpeed:72,power:16,grip:1.22,steering:{input:1.3,lock:1.2,response:11},turns:2.3,colors:[0x0d6e5f,0xe4e7e3,0x1a1e26,0x9d2235,0x39558f,0xb9a26b]},
  wagon: {name:'Alameda SW',length:4.9,width:1.93,height:1.55,wheelbase:2.95,radius:.355,mass:1.95,maxSpeed:55,power:11,grip:1.06,steering:{input:1.06,lock:1.02,response:8.8},turns:2.8,colors:[0x5c7042,0xd9d4c5,0x2b3442,0x8c4a2f,0x4f5d6b,0x1d4652]},
  van: {name:'Bahia MPV',length:5.05,width:1.95,height:1.78,wheelbase:3.1,radius:.36,mass:2.2,maxSpeed:44,power:8.5,grip:1,steering:{input:.88,lock:.9,response:6.6},turns:3.3,colors:[0xe8e6df,0x30465f,0x7a3038,0x5e6b5a,0x9aa0a6,0x23262b]},
  bus: {name:'Vesper Line Coach',length:11.2,width:2.55,height:3.05,wheelbase:6.1,radius:.46,mass:5.2,maxSpeed:36,power:11,grip:.92,steering:{input:.8,lock:.9,response:5.4},turns:3.8,colors:[0xe8e6da,0x1a7a6e,0x2a5a8a]},
  ambulance: {name:'St Lume EMS Van',length:5.9,width:2.0,height:2.65,wheelbase:3.5,radius:.36,mass:2.9,maxSpeed:50,power:10.5,grip:1,steering:{input:.9,lock:.95,response:7},turns:3.3,colors:[0xf2f0ea]},
}
// Geometry comes from the shared real-vehicle table; handling numbers above stay put.
for(const kind of Object.keys(models) as CarKind[]){
  const spec=carSpecs[kind],model=models[kind]
  model.length=spec.length;model.width=spec.width;model.height=spec.height
  model.wheelbase=spec.wheelbase;model.radius=spec.wheelRadius
}
export type CarRole = 'player' | 'parked' | 'traffic' | 'police' | 'rival' | 'loose'
export interface Vehicle extends Pose {
  id: number
  role: CarRole
  service?:'military'|'tank'
  ignition?:number
  wreckedAt?:number
  driver: number|null
  kind: CarKind
  color: number
  model: Model
  y: number
  vx: number
  vz: number
  speed: number
  sideSpeed: number
  yawRate: number
  spin:number
  steer: number
  /** Rim angle in radians, accumulated the way a driver winds it rather than
   * snapped from the tyre demand. Read by the wheel mesh and the hand rig. */
  helm: number
  roll: number
  pitch: number
  /** Spring velocities for the underdamped body motion below. */
  rollVel: number
  pitchVel: number
  slip: number
  wheel: number
  rearSpin: number
  /** Burnout wheelspin, 0..1. Builds against a held brake, fades on release,
   * and a loaded spin launches the car harder for a beat. */
  burn: number
  /** Cabin flood state 0..1 while in water: buoyancy dies and the engine
   * drowns as it fills (GTA-style slow sink instead of an instant tow). */
  flood: number
  throttle: number
  rpm: number
  gear: number
  shift: number
  brake: boolean
  brakePressure: number
  tune:Tuning
  health: number
  hot: boolean
  owner: boolean
  /** Peer id when this body is owned by a remote player (see src/net). */
  remote?: string
  impact: number
  cosmeticImpact?:boolean
  lastHit: number
  panels:Panels
  strikeFront:number
  strikeSide:number
  dentTimer:number
  /** Localised bodywork strikes accumulated by damage.dent(), oldest first. */
  dents:Dent[]
  /** Bumped whenever the dent list changes so renderers can diff cheaply. */
  dentRev:number
  /** Remaining wholeness of each glazing sheet, indexed by sim/glass pane id. */
  glass:Float32Array
  /** Where rounds and crushing have landed on the glass, oldest first. */
  punctures:Puncture[]
  /** Bumped whenever a sheet is struck so the fracture renderer can diff cheaply. */
  glassRev:number
  /** What is still bolted on: one of sim/parts ON / HANGING / GONE per slot. */
  parts:Uint8Array
  /** Bumped whenever a fitting lets go, so the renderer diffs instead of polls. */
  partRev:number
  /** Hinged bodywork, one of sim/lids [door left, door right, bonnet, boot]: how far
   * each panel is off its stop, 0 shut to 1 against it, and where it is heading. */
  lids:Float32Array
  lidWant:Float32Array
  /** Radians each panel reaches at its stop, trimmed when a door swings against something. */
  lidLimit:Float32Array
  /** Bumped whenever a panel is asked to move, so audio and the prompt diff it. */
  lidRev:number
  /** Cooldown on the trim verdict, so one crash resolves once and not every frame. */
  partTimer:number
  /** Droop angle and swing rate of each mirror still hanging by its harness. */
  hang:Float32Array
  hangVel:Float32Array
  hangSpeed:number
  bounce: number
  /** Tyre contact offsets against the sprung body, written by settleWheels()
   * in CarObject's wheel order: front-left, rear-left, front-right, rear-right. */
  wheelY:number[]
  /** Last terrain roll/pitch sampled under the tyres, for the kerb-trip impulse. */
  kerbRoll:number
  kerbPitch:number
  onRoad: boolean
}
/** Position, velocity and contact state used by both cars and bikes.
 * A bike has no car ID, paint panels, driver record or garage account. */
export type RoadBody=Pick<Vehicle,keyof Pose|'role'|'model'|'y'|'vx'|'vz'|'speed'|'sideSpeed'|
  'yawRate'|'spin'|'impact'|'cosmeticImpact'|'strikeFront'|'strikeSide'|'bounce'>
export interface DriveInput {
  gas: number
  brake: number
  steer: number
  handbrake: boolean
}
/** Steering wheel travel from centre to lock, radians. */
export const rackTravel=(model:Model)=>(model.turns??2.8)*PI
/** Maximum steering angle at the road wheels, radians. Real road cars all sit
 * around a 5-6 m turning circle; the model's steering.lock trims that a little,
 * and long wheelbases get extra lock so limos and trucks stay usable in town. */
export const steerLock=(model:Model)=>clamp(.47+.04*((model.steering?.lock??1)-1)+(model.wheelbase-2.75)*.035,.42,.56)
export const neutral: DriveInput = {gas:0,brake:0,steer:0,handbrake:false}
export function car(id: number, pose: Pose, kind: CarKind, color: number, role: CarRole): Vehicle {
  return {
    tune:stock(),panels:intact(),strikeFront:0,strikeSide:0,dentTimer:0,
    id, x:pose.x,z:pose.z,h:angle(pose.h),y:0,role,kind,model:models[kind],color,
    driver:role==='traffic'||role==='rival'?(id*17+3)%12:null,
    vx:0,vz:0,speed:0,sideSpeed:0,yawRate:0,spin:0,steer:0,helm:0,roll:0,pitch:0,rollVel:0,pitchVel:0,slip:0,
    wheel:0,rearSpin:0,burn:0,flood:0,throttle:0,gear:1,rpm:805,shift:0,brake:false,brakePressure:0,health:100,hot:false,owner:role==='player',impact:0,lastHit:0,bounce:0,wheelY:[0,0,0,0],kerbRoll:0,kerbPitch:0,dents:[],dentRev:0,onRoad:true,
    glass:intactGlass(),punctures:[],glassRev:0,
    parts:intactParts(),partRev:0,partTimer:0,hang:intactHang(),hangVel:intactHang(),hangSpeed:0,
    lids:intactLids(),lidWant:intactLids(),lidLimit:intactLimits(),lidRev:0,
  }
}
export function localSpeed(c: RoadBody) {
  c.speed = c.vx * sin(c.h) - c.vz * cos(c.h)
  c.sideSpeed = c.vx * cos(c.h) + c.vz * sin(c.h)
}
export function setSpeed(c: RoadBody, speed: number, side = 0) {
  c.speed = speed
  c.sideSpeed = side
  c.vx = sin(c.h)*speed + cos(c.h)*side
  c.vz = -cos(c.h)*speed + sin(c.h)*side
}
export function resetCar(c: Vehicle, pose: Pose) {
  Object.assign(c, {x:pose.x, z:pose.z, h:pose.h, y:0, steer:0, helm:0, yawRate:0,spin:0,rpm:805,gear:1,shift:0,roll:0,pitch:0,rollVel:0,pitchVel:0,slip:0,bounce:0,impact:0,brake:false,brakePressure:0,rearSpin:0,burn:0,kerbRoll:0,kerbPitch:0})
  if(c.kind==='limo'||c.kind==='compact')c.throttle=0
  setSpeed(c,0)
}

const roadRatios=[.228,.363,.526,.693,.86,1.05]
// Shift early in town. At cruising speed the small engine has a tall sixth.
const commuterRatios=[.197,.326,.47,.627,.802,1.13]
export function updateMotor(c:Vehicle,dt:number) {
  c.shift=max(0,c.shift-dt)
  const s=abs(c.speed)
  const fraction=s/c.model.maxSpeed
  const ranges=c.kind==='compact'?commuterRatios:roadRatios
  if(!c.shift) {
    if(c.gear<6 && fraction>ranges[c.gear-1]*(.79+.19*c.throttle)) {c.gear++;c.shift=.16}
    if(c.gear>1 && fraction<ranges[c.gear-2]*.7) {c.gear--;c.shift=.136}
  }
  const ratio=c.speed<-.1?clamp(s/14):clamp(fraction/ranges[c.gear-1])
  // Tyre slip and a held burnout both load the driveline, so the tach climbs
  // while the car stands still instead of sitting at idle on a screaming engine.
  const revs=797+ratio*4740+526*c.throttle+543*c.slip+2450*c.burn
  c.rpm=damp(c.rpm,revs,c.shift?16:9,dt)
}

const near: Solid[] = []
const offsets = [-1,0,1]
// Keep the overlap between contact discs on the long, straight sills.
const stretched = [-1,-2/3,-1/3,0,1/3,2/3,1]
export const bodySamples = (c:RoadBody) => c.model.length>6?stretched:offsets
export const carDisc = (c: RoadBody) => c.model.width * .49
export const discOffset = (c: RoadBody) => c.model.length * .5 - carDisc(c)
export function carHit(c: RoadBody, point: Point, radius: number): Hit | null {
  const x = point.x - c.x, z = point.z - c.z
  // The furthest point on a rounded bumper is half a car length away.
  // Keep this check here so pedestrians, falls and vaults agree on long cars.
  if(x*x+z*z>=sq(c.model.length*.5+radius))return null
  const r = carDisc(c)+radius
  const s = sin(c.h), f = -cos(c.h)
  const axis = discOffset(c)
  const k = clamp(x * s + z * f, -axis, axis)
  const dx = x - k * s, dz = z - k * f
  if (dx*dx + dz*dz >= r*r) return null
  const d = hypot(dx,dz)
  return {nx:d ? dx/d : -f,nz:d ? dz/d : s,depth:r-d}
}
// Rigid-body helper for a strike at bumper-beam height. The lever arms come
// from the car's own dimensions and published bumper height, so a corner and a
// centre strike, or a high and a low nose, produce different yaw/roll/pitch.
export function impactArm(c:RoadBody){
  const kind=(c as RoadBody & {kind?:string}).kind
  const spec=carSpecs[kind as CarKind] as {bumper?:number;belt?:number}|undefined
  const cg=spec?.belt??c.model.height*.62
  return (spec?.bumper??c.model.height*.28)-cg
}
export function impactInertia(c:RoadBody){
  const {length:L,width:W,height:H}=c.model
  return {yaw:(sq(L)+sq(W))/12,roll:(sq(W)+sq(H))/12,pitch:(sq(L)+sq(H))/12}
}
export function applyImpactImpulse(c: RoadBody,jForward:number,jRight:number){
  // Bikes carry their own lean model and have no sprung roll/pitch channels.
  const v=c as RoadBody & {rollVel?:number;pitchVel?:number}
  if(typeof v.rollVel!=='number'||typeof v.pitchVel!=='number')return
  const {roll,pitch}=impactInertia(c),arm=impactArm(c)
  v.rollVel=clamp(v.rollVel+arm*jRight/roll*.3,-1.6,1.6)
  v.pitchVel=clamp(v.pitchVel+arm*jForward/pitch*.35,-1.2,1.2)
}
function pushSolid(c: RoadBody, hit: Hit, offset: number) {
  const {nx,nz,depth} = hit
  c.x += nx * depth
  c.z += nz * depth
  const speed = -(c.vx*nx + c.vz*nz)
  if (speed <= 0) return
  // Same rule as car against car: a scrape past a bollard rebounds off the trim, a
  // real hit into a wall is absorbed by it. The wall does not move, so all of it goes
  // into the car.
  const e = clamp(.3-speed*.016,.02,.3)
  const impulse = speed * (1+e)
  c.vx += nx * impulse
  c.vz += nz * impulse
  // Riding a rail should scrub off the speed along it, not leave the car sliding
  // frictionlessly down the wall.
  const tx=-nz,tz=nx
  const slide=c.vx*tx+c.vz*tz
  const jt=clamp(slide*.42,-.5*impulse,.5*impulse)
  c.vx -= tx*jt
  c.vz -= tz*jt
  c.bounce=max(c.bounce,min(.26,speed*.011))
  // Contact-point impulse. F=(sin h,-cos h) is forward, R=(cos h,sin h) right.
  const f=sin(c.h),r=cos(c.h)
  const nF=nx*f-nz*r,nR=nx*r+nz*f
  const {yaw}=impactInertia(c)
  const yawKick=offset*nR*impulse/yaw*.22
  c.yawRate = clamp(c.yawRate + yawKick,-1.8,1.8)
  c.spin = clamp(c.spin + yawKick,-2.4,2.4)
  applyImpactImpulse(c,nF*impulse,nR*impulse)
  recordStrike(c,speed,-nx,-nz,offset)
}
export type BreakPost=(solid:Solid,heading:number,speed:number)=>boolean
export function resolveWorld(c: RoadBody, city: City, breakPost?:BreakPost) {
  const r = carDisc(c), off = discOffset(c)
  const solids = city.grid.query(c.x,c.z,c.model.length+.4,c.model.length+.4,near)
  if (solids.length) for (let k = 0; k < 2; k++) {
    let moved = false
    for (const offset of bodySamples(c)) {
      const p = translate(c,c.h,offset*off)
      for (let i=0;i<solids.length;i++) {
        const s=solids[i]
        if (s.top <= c.y+.17 || (s.bottom ?? -1) > c.y+c.model.height) continue
        const hit = circleVsSolid(p,r,s)
        if (hit) {
          // Breakable street/beach props (bollards, lamps, bins, chairs…):
          // the debris system decides whether this contact dents, bends or
          // tears the prop off. Consumed contacts let the car plough on at
          // a cost in speed; refused ones resolve as a solid wall below,
          // with the dent already recorded for the next hit.
          if(breakPost&&(s.type==='bollard'||s.type==='prop')){
            const closing=-(hit.nx*c.vx+hit.nz*c.vz)
            if(closing>1.1&&breakPost(s,Math.atan2(c.vx,-c.vz),closing)){
              // The grid and this step's candidate list must agree. A
              // second bumper sample must not collide with the broken base.
              solids.splice(i--,1)
              recordStrike(c,min(10,1.2+closing*.12),-hit.nx,-hit.nz,offset*off)
              const retained=1-min(.23,(1.16+closing*.031)/hypot(c.vx,c.vz))
              c.vx*=retained;c.vz*=retained
              continue
            }
          }
          pushSolid(c,hit,offset*off)
          p.x += hit.nx * hit.depth
          p.z += hit.nz * hit.depth
          moved = true
        }
      }
    }
    if (!moved) break
  }
  localSpeed(c)
}
export function contacts(a: RoadBody,b: RoadBody): Hit | null {
  if (distSq(a,b)>sq((a.model.length+b.model.length)*.5) || abs(a.y-b.y)>1.3) return null
  let deepest: Hit | null = null
  // Sample both axes for T-bones, including the extended rear compartment.
  for (const dir of a.model.length>6||b.model.length>6?stretched:offsets) {
    const hit = carHit(a,translate(b,b.h,dir*discOffset(b)),carDisc(b))
    if (hit && (!deepest || hit.depth > deepest.depth)) deepest = hit
    const reverse = carHit(b,translate(a,a.h,dir*discOffset(a)),carDisc(a))
    if (reverse && (!deepest || reverse.depth > deepest.depth)) deepest = {nx:-reverse.nx,nz:-reverse.nz,depth:reverse.depth}
  }
  return deepest
}
/** A strike on a nose or rear corner rotates the struck body by the contact
 * moment arm. The same physical coefficient applies to player, police and
 * traffic; tyres scrub part of the spin away through the usual decay. */
function angularImpact(c: RoadBody,other: RoadBody,nx:number,nz:number,impulse:number){
  const f=sin(c.h),r=cos(c.h)
  const pivot=clamp((other.x-c.x)*f-(other.z-c.z)*r,-discOffset(c),discOffset(c))
  const nR=nx*r+nz*f
  const {yaw}=impactInertia(c)
  const spin=pivot*nR*impulse/yaw*.42
  c.spin=clamp(c.spin+spin,-2.8,2.8)
  return pivot
}
export function collide(a: RoadBody, b: RoadBody, hit: Hit) {
  const {nx,nz,depth} = hit
  const weight = b.model.mass / (a.model.mass + b.model.mass)
  const impact = (a.vx-b.vx)*nx+(a.vz-b.vz)*nz
  // Metal gives before it bounces. A tap still rebounds off a firm bumper, but the
  // harder the strike the more of the closing speed is spent crumpling instead of being
  // thrown back, which is what makes a ram land as a thud the car has to climb out of
  // rather than a bubble bumping off a wall.
  const e = clamp(.32-impact*.013,.03,.32)
  // The bodies sink as far as the structure absorbs before they shove each other
  // apart, so a heavy hit buries a nose in a flank for a beat instead of the two cars
  // repelling the instant they touch.
  const sink = min(depth*.55, impact*.008, .14)
  const spread = depth-sink
  a.x -= nx*spread*weight; a.z -= nz*spread*weight
  b.x += nx*spread*(1-weight); b.z += nz*spread*(1-weight)
  if (impact<=0) return 0
  const impulse = (1+e) * impact
  const leverA=angularImpact(a,b,nx,nz,-impulse*weight)
  const leverB=angularImpact(b,a,nx,nz,impulse*(1-weight))
  a.vx -= nx*impulse*weight; a.vz -= nz*impulse*weight
  b.vx += nx*impulse*(1-weight); b.vz += nz*impulse*(1-weight)
  // Roll and pitch from the same contact impulse at bumper height. A T-bone
  // rocks the struck body away; a nose-to-tail shove dives the struck nose.
  const fa=sin(a.h),ra=cos(a.h),fb=sin(b.h),rb=cos(b.h)
  const nFa=nx*fa-nz*ra,nRa=nx*ra+nz*fa,nFb=nx*fb-nz*rb,nRb=nx*rb+nz*fb
  applyImpactImpulse(a,-nFa*impulse*weight,-nRa*impulse*weight)
  applyImpactImpulse(b,nFb*impulse*(1-weight),nRb*impulse*(1-weight))
  // Two cars sliding along each other's flank drag, they do not glide. Coulomb's limit
  // keeps a dead-straight hit, which has no slide to remove, from inventing a shove.
  const tx=-nz,tz=nx
  const slide=(a.vx-b.vx)*tx+(a.vz-b.vz)*tz
  const jt=clamp(slide*.5,-.55*impulse,.55*impulse)
  a.vx -= tx*jt*weight; a.vz -= tz*jt*weight
  b.vx += tx*jt*(1-weight); b.vz += tz*jt*(1-weight)
  // The struck body hops in its springs. Without it a 20 m/s ram reads as a shove
  // along the ground, and it is the lurch the player feels as weight.
  a.bounce=max(a.bounce,min(.3,impact*.013))
  b.bounce=max(b.bounce,min(.3,impact*.011))
  recordStrike(a,impact*(a.role==='player'?max(weight,.65):weight),nx,nz,leverA)
  recordStrike(b,impact*(1-weight),-nx,-nz,leverB)
  localSpeed(a); localSpeed(b)
  return impact
}

// Pitch and roll share the spring stroke at each wheel. A fixed travel
// limit keeps steered tyres clear of the body when braking through a bend.
interface Suspension {
  pitch:number; squat:number; dive:number; roll:number; lean:number
  travel:number; pitchRate:number; rollRate:number
}
const suspension:Record<CarKind,Suspension>={
  muscle:   {pitch:.0046, squat:.04, dive:.043,roll:.0056,lean:.064,travel:.064,pitchRate:4.84,rollRate:4.84},
  trail:    {pitch:.0046, squat:.055,dive:.058,roll:.0056,lean:.074,travel:.072,pitchRate:6.13,rollRate:6.13},
  crossover:{pitch:.00235,squat:.026,dive:.031,roll:.0034,lean:.046,travel:.058,pitchRate:8.7, rollRate:9.6},
  hardtop:  {pitch:.0046, squat:.04, dive:.043,roll:.0056,lean:.064,travel:.058,pitchRate:6.75,rollRate:6.75},
  compact:  {pitch:.0034, squat:.03, dive:.034,roll:.0042,lean:.053,travel:.044,pitchRate:7.6, rollRate:8.4},
  lander:   {pitch:.0048, squat:.052,dive:.056,roll:.0068,lean:.084,travel:.081,pitchRate:5.8, rollRate:5.3},
  coupe:    {pitch:.0021, squat:.021,dive:.027,roll:.0029,lean:.042,travel:.05, pitchRate:10.6,rollRate:11.4},
  hatch:    {pitch:.0032, squat:.028,dive:.033,roll:.004, lean:.05, travel:.046,pitchRate:8.9, rollRate:9.4},
  patrol:   {pitch:.0038, squat:.031,dive:.038,roll:.0045,lean:.056,travel:.056,pitchRate:8.2, rollRate:8.6},
  cabrio:   {pitch:.0044, squat:.036,dive:.042,roll:.0052,lean:.06, travel:.06, pitchRate:6.2, rollRate:6.4},
  sedan:    {pitch:.0044, squat:.037,dive:.045,roll:.005, lean:.062,travel:.062,pitchRate:5.6, rollRate:5.9},
  suv:      {pitch:.0058, squat:.054,dive:.062,roll:.0076,lean:.09, travel:.078,pitchRate:4.6, rollRate:4.9},
  truck:    {pitch:.0062, squat:.064,dive:.072,roll:.0082,lean:.096,travel:.086,pitchRate:4.1, rollRate:4.3},
  limo:     {pitch:.0058, squat:.06, dive:.076,roll:.0066,lean:.088,travel:.082,pitchRate:3.9, rollRate:4.2},
  evsedan:  {pitch:.0031, squat:.033,dive:.037,roll:.0041,lean:.052,travel:.056,pitchRate:7.8, rollRate:8.3},
  evsuv:    {pitch:.0049, squat:.048,dive:.055,roll:.0066,lean:.081,travel:.072,pitchRate:5.1, rollRate:5.4},
  evcompact:{pitch:.0036, squat:.031,dive:.036,roll:.0046,lean:.057,travel:.048,pitchRate:7.4, rollRate:8},
  turbohatch:{pitch:.0024,squat:.023,dive:.028,roll:.0032,lean:.044,travel:.047,pitchRate:9.8, rollRate:10.5},
  evtruck:  {pitch:.006, squat:.06, dive:.068,roll:.0078,lean:.092,travel:.084,pitchRate:4.3, rollRate:4.5},
  luxsuv:   {pitch:.0044, squat:.044,dive:.05, roll:.006, lean:.074,travel:.07, pitchRate:5.6, rollRate:6},
  supercar: {pitch:.0016,squat:.016,dive:.021,roll:.0022,lean:.034,travel:.042,pitchRate:12.4,rollRate:13.2},
  gtcoupe:  {pitch:.0019,squat:.019,dive:.024,roll:.0027,lean:.039,travel:.048,pitchRate:11,  rollRate:11.8},
  wagon:    {pitch:.0042, squat:.04, dive:.047,roll:.0052,lean:.066,travel:.064,pitchRate:6,   rollRate:6.4},
  van:      {pitch:.0052, squat:.05, dive:.06, roll:.0072,lean:.086,travel:.078,pitchRate:4.9, rollRate:5},
  bus:      {pitch:.0034, squat:.06, dive:.07, roll:.0042,lean:.07,travel:.085,pitchRate:4.2, rollRate:4.6},
  ambulance:{pitch:.0048, squat:.055,dive:.065,roll:.0068,lean:.084,travel:.08, pitchRate:5,   rollRate:5.4},
}

const wheelProbe={x:0,z:0}
const wheelHeights=[0,0,0,0]
const surfaceFit={ride:0,pitch:0,roll:0,high:0}
/** Sample the street under each tyre so the car rests on four wheels instead
 * of one centre point: a kerb, speed hump or ramp tilts and lifts the body the
 * way the tyres find it. Indices follow CarObject's wheel order: front-left,
 * rear-left, front-right, rear-right. The scratch is shared, so consume the
 * result (and settleWheels) before sampling another car. */
export function wheelGround(c:Vehicle,city:City){
  const {model}=c
  const hw=model.wheelbase*.5
  const track=model.width*.5-model.radius*.322
  const s=sin(c.h),co=cos(c.h)
  let front=0,rear=0,left=0,right=0
  surfaceFit.ride=surfaceFit.high=0
  for(let i=0;i<4;i++){
    const side=i<2?-1:1,axle=(i&1)?hw:-hw
    wheelProbe.x=c.x+side*track*co-axle*s
    wheelProbe.z=c.z+side*track*s+axle*co
    const g=city.ground(wheelProbe)
    wheelHeights[i]=g
    surfaceFit.ride+=g*.25
    surfaceFit.high=max(surfaceFit.high,g)
    if(i&1)rear+=g;else front+=g
    if(i<2)left+=g;else right+=g
  }
  surfaceFit.pitch=(rear-front)*.5/model.wheelbase
  surfaceFit.roll=(left-right)*.25/track
  return surfaceFit
}
/** Press each tyre onto the sampled street, within the suspension's travel. */
export function settleWheels(c:Vehicle,travel:number,dt:number){
  const jounce=travel+.03,droop=travel+.1
  for(let i=0;i<4;i++)c.wheelY[i]=damp(c.wheelY[i],clamp(wheelHeights[i]-c.y,-droop,jounce),38,dt)
}
/** Snap a stationary car onto the street under its four tyres. Parked and
 * shoved cars never run drive(), so without this their wheels keep whatever
 * height they spawned or were knocked to — visibly sunk or floating. */
export function parkWheels(c:Vehicle,city:City){
  const fit=wheelGround(c,city)
  c.y=fit.ride
  const travel=suspension[c.kind].travel,jounce=travel+.03,droop=travel+.1
  for(let i=0;i<4;i++)c.wheelY[i]=clamp(wheelHeights[i]-c.y,-droop,jounce)
}

/** Bicycle response with a separate lateral velocity: the steered front wheels set a
 * geometric yaw rate, lateral grip caps it in fast corners, and momentum takes a beat
 * to follow direction changes. Releasing the handbrake restores rear grip progressively. */
export function drive(c: Vehicle, input: DriveInput, city: City, wet: number, dt: number, breakPost?:BreakPost, now = 0, rain = 0) {
  const {model} = c
  const hardtop=c.kind==='hardtop',compact=c.kind==='compact'
  const limo=c.kind==='limo',muscle=c.kind==='muscle'||hardtop
  const surface = city.surface(c)
  const lander=c.kind==='lander',beach=c.kind==='trail'
  // The Lumera splits torque across both axles. Its road tyres still
  // lose grip in rain and have the normal penalty on loose surfaces.
  const awd=c.kind==='crossover'
  const rainLoss=rainPenalty[c.tune.tyres]*(awd&&surface==='asphalt'?.71:1)
  // A tall, geared SUV ploughs through sand more slowly than the short
  // Keyline. The extra contact patch is most useful on wet grass.
  // Waterline against the rocker panels, from the live wave surface over
  // the real bed — wading the shallows counts long before the centre point
  // crosses into open water, and a floating hull rides the waves.
  const whC=waterHeight(c,now,rain), bedC=seabedHeight(c)
  // Aboard is measured from the wheel-contact datum, not the sill: at the
  // float line the water sits right there, and wave peaks push it over.
  const aboard=clamp((whC-c.y)/.85,0,1)
  const floating=aboard>.05&&c.y>bedC+c.model.radius*.9
  if(aboard>.12)c.flood=clamp(c.flood+dt*(.016+.11*aboard)*(carSpecs[c.kind].ev?.55:1),0,1)
  else c.flood=clamp(c.flood-dt*.012,0,1)
  const engineCut=aboard>.08&&c.flood>(carSpecs[c.kind].ev?.85:.72)
  let grip=surface==='sand'?(beach?.824:lander?.654:.46):
    surface==='grass'?(lander?.906:.67):surface==='water'?.1:1
  let rolling=surface==='sand'?(beach?2.16:lander?3.17:3.9):
    surface==='grass'?(lander?1.53:2.35):surface==='water'?18:1
  if(aboard>.05){ grip=floating?.03:.1; rolling=floating?14:6 }
  const traction=grip*(1-wet*rainLoss*(surface==='asphalt'?1:.4))
  c.onRoad = surface === 'asphalt'
  const s = abs(c.speed)
  // Mass decides how fast the driveline winds up and how lazily the brakes bite.
  const heavy = clamp((model.mass-1.32)/1.45)
  const drift = input.handbrake && s>3
  // Burnout: throttle against a held brake at walking pace. Space or S both
  // qualify. The rear tyres boil against the brakes while the car stands on the
  // spot; steering lets the front tyres walk it around a geometric arc, and a
  // loaded spin carries into a real launch for a beat once the brake lets go.
  const spinning=(input.handbrake||input.brake>.62)&&input.gas>.6&&s<12&&c.speed>=-1&&!drift
  c.burn=clamp(c.burn+(spinning?dt*2.4:-dt*(c.throttle>.35?1.7:3.1)))
  const throttle = input.gas-input.brake
  const braking = throttle*c.speed < -.25
  // The pedals cancel at the driveline but not at the tach: a driver holding the
  // rears spinning has the throttle buried, and the revs, exhaust and shift
  // points all read `c.throttle`.
  c.throttle = damp(c.throttle,braking ? 0 : spinning? input.gas*mix(.42,1,c.burn) : abs(throttle),limo?4.1:compact?8.6:mix(12,6.6,heavy),dt)
  c.brakePressure=damp(c.brakePressure,braking?abs(throttle):0,braking?mix(9.4,5.2,heavy):13,dt)
  c.brake = braking || input.handbrake || input.brake > 0 && c.speed >= 0
  const steerRate = !input.steer || input.steer*c.steer<0 ? 6.4 : mix(3.4,1.5,clamp(s/30))
  // Caster only walks the rack back once the tyres are actually rolling. Held at a
  // standstill or creeping through a bay, the wheels stay wherever the driver left
  // them — so a car parked against the kerb keeps its turned wheels after you get out.
  const trailing = smooth(.18,11,s)
  c.steer = approach(c.steer,input.steer,steerRate*dt*(model.steering?.input??1)*(input.steer?1:trailing))
  // The rim is wound, not mapped. Speed shrinks both how far a driver can get it
  // and how fast, so a tap at 30 m/s stays a correction while a held key at a
  // standstill sweeps to lock over a few seconds — about as long as it takes to
  // turn a lock with your hands, which is the number the arm hops are timed
  // against. Releasing springs it back at speed, but the rim is tied to `c.steer`
  // above, so at rest it simply stays where the driver parked it.
  const rimLock=rackTravel(model)
  const authority=mix(1,.15,smooth(7,30,s))
  const rimTarget=-c.steer*rimLock*authority
  const sweep=mix(2.5,1.25,clamp(s/26))
  const recentre=!input.steer?mix(1.9,5.2,clamp(s/22)):0
  c.helm=approach(c.helm,rimTarget,max(sweep,recentre)*dt)
  // A car turns around its steered front axle, not its centre. The wheelbase and
  // the road-wheel lock set the arc (roughly 5 m for a hatch); lateral grip caps
  // how fast that arc can be taken, so at speed the nose washes wide instead of
  // spinning on the spot. Rear-drive torque spends some of the rear tyres'
  // cornering grip and lets the tail step out on throttle.
  const lock=steerLock(model)
  const torque=muscle&&!braking?smooth(hardtop?.27:.36,1,throttle)*(1-.12*c.tune.tyres):0
  const launch=torque*(1-smooth(2,14,s))
  const slide=torque*(hardtop?.82:1)*smooth(4,16,s)*smooth(.06,.79,abs(c.steer))
  const kinematic=c.speed*Math.tan(c.steer*lock)/model.wheelbase
  const latGrip=9.9*model.grip*traction*(1-slide*(.16+.14*wet))
  const yawGrip=latGrip/max(s,1)
  let yawTarget=kinematic*(1+slide*(.12+.10*wet))
  let wash=0,washSat=0
  if(drift){
    // Handbrake: the rear axle breaks away, so the body swings past what the front
    // wheels alone would ask for while momentum carries the car wide.
    const swing=kinematic*(1.1+.2*wet)+c.steer*sign(c.speed)*(.75+.3*wet)
    const cap=yawGrip*(1.65+.3*wet)+.3
    yawTarget=clamp(swing,-cap,cap)
  }else if(s>2){
    // Past the grip limit the front tyres scrub: more lock cannot tighten the arc.
    const demand=abs(yawTarget)
    if(demand>yawGrip){
      const over=demand/yawGrip-1
      washSat=clamp(over*1.3)
      yawTarget=sign(yawTarget)*yawGrip*(1-.1*clamp(over))
      wash=(demand-yawGrip)*dt*.5
    }
  }
  // A straight burnout shudders on its spinning rear tyres. Steering builds the
  // donut arc geometrically from the road-wheel lock, so the circle stays a real
  // car's size instead of a pivot around the gear lever.
  if(spinning) yawTarget+=sin(c.rearSpin*.75)*.07*c.burn*(1-smooth(.05,.4,abs(c.steer)))
  // Rotation comes in and out like mass, not like a cursor: heavy bodies lag a
  // touch, and grip-starved bodies lag more. On dry asphalt the car still answers
  // the wheel almost directly.
  const pivotRate=(model.steering?.response??9)*mix(1.06,.88,heavy)*(.7+.3*traction)
  c.yawRate = damp(c.yawRate,yawTarget,drift?5.4:pivotRate,dt)
  c.h = angle(c.h+(c.yawRate+c.spin)*dt)
  c.spin=damp(c.spin,0,3.6,dt)
  localSpeed(c)
  const last = c.speed
  // The engine pulls hardest mid-band, fades toward the limiter and lugs below
  // it, and a real gearbox interrupts drive on every shift change.
  const rev=clamp((c.rpm-760)/6150)
  const band=clamp(1.06-1.16*sq(rev-.6),.52,1.04)
  const power = model.power * mix(.58,1,clamp(c.health/55)) * mix(.4,1,traction) * band * (c.shift>0?.32:1) * (1+c.burn*mix(.55,.08,smooth(3,17,s))) * (engineCut?0:1)
  if (braking) {
    const brakes=stopping[c.tune.brakes]*(hardtop?1.02:muscle?.92:awd?1.085:1)
    const press=limo?.32*abs(throttle)+.68*c.brakePressure:mix(abs(throttle),c.brakePressure,.82)
    c.speed = approach(c.speed,0,brakes * max(.62,traction) * press * dt)
  } else if (!spinning) {
    // While the rear tyres are boiling against the brakes the engine is not
    // driving the car along the road; the burnout block below owns the speed.
    const limit = throttle < 0 ? 13 : model.maxSpeed
    const pedal=limo||compact?sign(throttle)*min(c.throttle,abs(throttle)):throttle
    c.speed += power * (1-launch*(.039+.09*wet)) * pedal * (throttle<0?.72:1) * clamp(1-sq(s/limit)) * dt
  }
  const drag = .56 + .009*s + .00128*s*s + (input.handbrake && !spinning ? 4.6 : 0)
  // Off throttle the engine drags the car down, hardest in the low gears. Coasting
  // should read as driveline weight, not an ice skate gliding.
  const eBake=!braking&&input.gas<.06&&c.throttle<.08&&s>1?(1.15+(6-c.gear)*.3)*smooth(.5,7,s):0
  c.speed = approach(c.speed,0,(drag*rolling+eBake)*dt)
  // A brake-stand burnout stays planted: the brakes win the tug of war and the
  // car sits on the spot with its rear tyres screaming. Turning the wheel lets
  // the front tyres roll along their own arc, walking the car around a donut at
  // the speed that matches the circle it is drawing (about 4 m/s at full lock).
  const arc=abs(c.steer)
  if(spinning) {
    const steerArc=smooth(.06,.62,arc)
    c.speed = approach(c.speed,input.gas*4*steerArc,(steerArc>.02?3.4:9.5)*dt)
  }
  // The force the tyres could not spend on turning leaves them sliding with it,
  // but only briefly: the push is small and scrubbing grip recovers within a
  // beat, so an overdriven corner drifts wide with a chirp instead of setting
  // into a lasting slide.
  if(wash) c.sideSpeed -= sign(yawTarget||c.steer)*wash*.4
  // A burning car does not track straight behind itself. The loose axle steps out and
  // the body rides the circle nose-in, so its heading sits well off the road it is
  // actually taking — the angle the smoke, the rubber and the camera all read.
  if(spinning) c.sideSpeed = damp(c.sideSpeed,-sign(c.steer)*min(2.7,s*.78*arc),7,dt)
  const lateralGrip = (drift ? 1.15 : 9.7)*model.grip*traction*(1-slide*(.31+.275*wet))*mix(1,.72,min(1,wash*10))*(1-c.burn*.55)
  c.sideSpeed = c.role==='loose'
    ?approach(c.sideSpeed,0,8.4*traction*dt)
    :damp(c.sideSpeed,0,max(1,lateralGrip),dt)
  if (s < 1.5&&c.role!=='loose') c.sideSpeed = approach(c.sideSpeed,0,2.6*dt)
  // The saturation term lets the tyres complain through a pushed bend even while
  // the body speed is still mostly forward, the way scrubbing tyres scream long
  // before the car actually slides.
  c.slip = clamp((abs(c.sideSpeed)-1.2)*.17 + (drift ? .35 : 0) + washSat*.3)
  const accel=(c.speed-last)/dt
  // A held burnout feeds the smoke, the squeal and the visible rear-wheel
  // rotation; after release the leftover spin still spits the car off the line.
  if(c.burn>.02){
    c.slip=max(c.slip,c.burn*(spinning?.95:.55))
    if(spinning)c.rearSpin+=(14+22*input.gas)*dt
  }
  if(muscle){
    const spin=launch*(2.6+3.4*wet)+slide*(1.5+3*wet)
    c.rearSpin+=spin*dt/model.radius
    c.slip=max(c.slip,clamp(spin*.115))
  }
  // `rearSpin` is an extra angle stacked on top of the rolling rotation, so it has
  // to be bled back down or one burnout leaves the rears spinning forever. A held
  // burnout feeds it faster than the fade drains it, and the visible spin-up
  // unwinds over half a second once the tyres find grip again.
  c.rearSpin=damp(c.rearSpin,0,spinning?.75:muscle?3.1:4.6,dt)
  const spring=suspension[c.kind]
  // The street itself leans and lifts the car, sampled under the tyres.
  const terrain=wheelGround(c,city)
  const tPitch=clamp(terrain.pitch,-.3,.34),tRoll=clamp(terrain.roll,-.34,.34)
  // Grade weight: gravity along the slope the tyres just sampled. Pitch is
  // negative nose-up, so sin(pitch) brakes a climbing car, pulls a
  // descending one forward and rolls a parked car back off its brakes.
  // Held brakes, the handbrake and a brake-stand hold the car instead.
  if(!input.handbrake&&!braking&&!spinning)
    c.speed+=9.81*Math.sin(tPitch)*dt*Math.max(traction,.25)
  // Kerb trip: a sudden step under one side or one axle is an impulse, not a
  // slow tilt. The wheel pair that climbs is dragged sideways/backwards by the
  // kerb face, so the body rolls away, yaws toward the climbed side and sheds
  // speed. Smooth ramps change the sampled heights by less than the gate.
  const stepRoll=terrain.roll-c.kerbRoll,stepPitch=terrain.pitch-c.kerbPitch
  c.kerbRoll=terrain.roll;c.kerbPitch=terrain.pitch
  if(s>2.5&&(abs(stepRoll)>.018||abs(stepPitch)>.018)){
    const gate=clamp(abs(s)/10,.25,1.4)
    if(abs(stepRoll)>.018){
      const kick=clamp(-stepRoll*s*1.1,-1.6,1.6)
      c.spin=clamp(c.spin+kick*.66,-2.4,2.4)
      c.yawRate=clamp(c.yawRate+kick*.3,-1.8,1.8)
      c.rollVel=clamp(c.rollVel+clamp(stepRoll*s*.75,-1.4,1.4),-2.2,2.2)
      c.speed*=1-clamp(abs(stepRoll)*.58*gate,0,.085)
      c.sideSpeed*=1-clamp(abs(stepRoll)*1.6,0,.22)
    }
    if(abs(stepPitch)>.018){
      c.pitchVel=clamp(c.pitchVel+clamp(stepPitch*s*.7,-1.1,1.1),-1.8,1.8)
      c.bounce=max(c.bounce,min(.09,abs(stepPitch)*.55))
      c.speed*=1-clamp(abs(stepPitch)*.42*gate,0,.06)
    }
  }
  const pitchDemand=clamp(-accel*spring.pitch,-spring.squat,spring.dive)
  const rollDemand=clamp(c.yawRate*c.speed*spring.roll,-spring.lean,spring.lean)
  const stroke=(abs(pitchDemand)*model.wheelbase+abs(rollDemand)*model.width)*.5
  const scale=spring.travel/max(spring.travel,stroke)
  // The body rides a spring rather than chasing a filter: it dives, rebounds past
  // level and settles, each car at its own ride frequency. Clamped so a frame-time
  // spike cannot pump the oscillator.
  const st=min(dt,.05)
  let pT=pitchDemand*scale+tPitch,rT=rollDemand*scale+tRoll
  if(aboard>.03){
    // Hull trim follows the wave surface itself; as the cabin floods the
    // nose drops first, exactly like a real car going down by the head.
    const sn=sin(c.h),cs=cos(c.h),wb=model.wheelbase*.5
    const whF=waterHeight({x:c.x+sn*wb,z:c.z-cs*wb},now,rain)
    const whR=waterHeight({x:c.x-sn*wb,z:c.z+cs*wb},now,rain)
    const whL=waterHeight({x:c.x-cs*model.width*.5,z:c.z-sn*model.width*.5},now,rain)
    const whRt=waterHeight({x:c.x+cs*model.width*.5,z:c.z+sn*model.width*.5},now,rain)
    const noseDown=.17*smooth(.55,1,c.flood)
    pT=mix(pT,clamp((whR-whF)/model.wheelbase+noseDown,-.32,.36),aboard*.85)
    rT=mix(rT,clamp((whL-whRt)/model.width,-.36,.36),aboard*.85)
  }
  c.pitchVel+=((pT-c.pitch)*sq(spring.pitchRate)-c.pitchVel*spring.pitchRate*1.15)*st
  c.pitch=clamp(c.pitch+c.pitchVel*st,-.32,.36)
  c.rollVel+=((rT-c.roll)*sq(spring.rollRate)-c.rollVel*spring.rollRate*1.15)*st
  c.roll=clamp(c.roll+c.rollVel*st,-.36,.36)
  setSpeed(c,c.speed,c.sideSpeed)
  c.x += c.vx*dt
  c.z += c.vz*dt
  c.wheel += c.speed*dt/model.radius
  resolveWorld(c,city,breakPost)
  if (terrain.high - c.y > .124 && s>3) c.bounce = .07
  // Tyres that keep breaking and catching shake the whole car. Nothing else moves
  // while the brakes hold it, so the body is what has to show the fight.
  if(spinning) c.bounce = max(c.bounce,c.burn*(.013+.02*sin(c.rearSpin*.3)))
  // Re-sample AFTER integrating the move: settling against the pre-move
  // heights lags a full frame behind kerbs and transitions, which reads as
  // tyres sinking into (or hovering over) the fresh surface at speed.
  const after=wheelGround(c,city)
  if(aboard>.08){
    // Buoyancy curve wins over the wheel settle while afloat: a tight
    // hull floats with its sills awash; as the interior fills the float
    // line deepens until the car rests on the bed.
    const floatY=whC-(.5+.3*c.flood)
    const targetY=mix(floatY,bedC+.05,smooth(.42,1,c.flood))
    c.y=damp(c.y,targetY,floating?2.2:4.5,dt)
  } else c.y = damp(c.y,after.ride,30,dt)
  c.bounce = damp(c.bounce,0,9,dt)
  settleWheels(c,spring.travel,dt)
  updateMotor(c,dt)
}
