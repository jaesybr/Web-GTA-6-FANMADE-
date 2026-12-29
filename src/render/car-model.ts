import * as T from 'three'
import { trafficGeometry } from './vehicle-traffic'
import { registerGlazing } from '../sim/glass'
import type { Glazing } from '../sim/glass'
import { accessLayout } from '../sim/access'
import { models } from '../sim/vehicle'
import type { CarKind } from '../sim/vehicle'
import { bodyHeight, columnPosition, station, vehicleShape } from './vehicle-shape'
import type { Door, Sections, Shape } from './vehicle-shape'
import { coachwork } from './coachwork'
import { cabin, pedals, pedalFrame, seatControls } from './vehicle-cabin'
import type { SeatParts } from './vehicle-cabin'
import { shifterMount } from './shifter'
import { controlParts, controls } from './driver-pose'
import type { ControlId } from './driver-pose'
import { entrances, shear } from './vehicle-doors'
import { fittings } from './vehicle-faces'
import { vehicleWheel } from './vehicle-wheels'
import { vehiclePaint } from './vehicle-finish'
import { plateAtlas } from './registration'
import { Batch } from './mesh'
import type { XYZ } from './mesh'
import { trimName } from './parts'
import type { Materials } from './materials'

export { bodyHeight }

const zero=new T.Vector3()

// Pick targets rather than scenery: a lever a few centimetres long is impossible
// to aim at from an eye ten centimetres away, so each one carries an invisible
// box the cockpit raycast tests instead.
const leverHit=new T.BoxGeometry(.115,.1,.115)
const pickMaterial=new T.MeshBasicMaterial()

/** The pieces that move on their own, collected from a built interior. */
export interface Cockpit{
  anchor:T.Group;back:T.Group;
  levers:Record<ControlId,T.Object3D>;picks:T.Mesh[];
  shifter:T.Object3D|null;brake:T.Object3D|null;gas:T.Object3D|null;
}

export function seatRig(root:T.Group):Cockpit|null{
  const anchor=root.getObjectByName('Driver seat'),back=root.getObjectByName('Seat back')
  if(!anchor||!back)return null
  const levers={} as Record<ControlId,T.Object3D>
  const picks:T.Mesh[]=[]
  for(const id of controls){
    const hit=root.getObjectByName('seat-'+id)?.children[0] as T.Mesh|undefined
    const mesh=hit?.parent as T.Mesh|undefined
    if(!hit||!mesh)continue
    // A private material so the hover glow on the car being driven cannot bleed
    // into every other copy of the same model.
    mesh.material=(mesh.material as T.Material).clone()
    levers[id]=mesh
    picks.push(hit)
  }
  return {
    anchor:anchor as T.Group,back:back as T.Group,levers,picks,
    shifter:root.getObjectByName('Shifter')??null,
    brake:root.getObjectByName('Brake pedal')??null,
    gas:root.getObjectByName('Gas pedal')??null,
  }
}

/** Car glazing is much darker than the aircraft canopy that shares its base
 * material. At the shared 38% opacity a near-black tint still leaves the cabin
 * showing through, so the beltline never reads as the single continuous dark
 * band every current crossover, saloon and full-size SUV has. */
const glazed=new WeakMap<Materials,T.MeshPhongMaterial>()
function carGlass(m:Materials){
  let mat=glazed.get(m)
  if(!mat){
    mat=m.windshield.clone()
    mat.opacity=.56
    glazed.set(m,mat)
  }
  return mat
}

function sections(m:Materials,inside=false):Sections {
  return {
    body:new Batch(m.paint),trim:new Batch(m.detail),glass:new Batch(m.glass),wind:new Batch(carGlass(m)),
    metal:new Batch(inside?m.metal:m.satin),chrome:new Batch(inside?m.chrome:m.brightwork),cabin:new Batch(inside?m.cockpit:m.interior),lights:new Batch(m.matte),tail:new Batch(m.matte),
    hood:new Batch(m.paint),boot:new Batch(m.paint)
  }
}

/**
 * Where a panel that opens turns.
 *
 * The hinge is on the cowl for a bonnet and at the roof's rear edge for a boot lid, which
 * is what makes the panel rise at the far end and stay put where it is bolted. The pivot
 * is placed there and the mesh offset back by the same amount, so nothing moves until the
 * renderer turns it.
 */
export function lidMounts(shape:Shape){
  const cowl=station(shape,shape.nose)
  const deck=station(shape,shape.roof.end)
  return {
    hood:[0,cowl.top-.013,shape.nose-.018] as XYZ,
    boot:[0,deck.top-.011,shape.roof.end+.016] as XYZ,
  }
}

/**
 * Batches for a fitting that has to leave the car on its own.
 *
 * Three materials instead of nine: nothing this small is missed by a piece that shares
 * one satin batch between its chrome, its glass and its lamps, and it keeps a torn-off
 * bumper to three draws rather than nine on every car in view.
 */
function trimSet(m:Materials,inside=false):Sections {
  const shell=new Batch(m.paint),soft=new Batch(inside?m.cockpit:m.detail),hard=new Batch(inside?m.metal:m.satin)
  // Nothing on a separable fitting carries a panel that opens, so the lid batches alias
  // the shell rather than needing a second set of guards in coachwork.
  return {body:shell,trim:soft,glass:hard,wind:hard,metal:hard,chrome:hard,cabin:soft,lights:hard,tail:hard,hood:shell,boot:shell}
}

/**
 * Collect one separable fitting onto its own pivot.
 *
 * The geometry stays in the car's own coordinates, which is what the dent stamping,
 * the wreck shell and the registration all assume: the pivot sits where the piece is
 * bolted and each mesh carries the matching counter-offset, so nothing moves until the
 * pivot turns. `axis` is the hinge the parent hangs off, zero for the body itself.
 *
 * `rope` is a second, shorter joint measured from the first one. A fitting on nothing but
 * a wiring harness is not rigid: the cable turns where the stalk broke and the housing
 * turns again where the wiring runs out, which is what lets a mirror hang below its own arm
 * rather than swing on it like a wiper blade.
 */
function trimPart(name:string,set:Sections,parent:T.Object3D,mount:T.Vector3,axis:T.Vector3,
  fromTop=false,rope?:T.Vector3){
  const pivot=new T.Group()
  pivot.name=name
  let link=pivot
  if(rope){
    link=new T.Group()
    link.name=name+'-link'
    link.position.copy(rope)
    pivot.add(link)
  }
  const box=new T.Box3()
  const meshes:T.Mesh[]=[]
  // Several keys share one batch here, so each one is collected once, under whichever
  // of its names the wreck shell and the paint swap already know how to look for.
  const seen=new Set<Batch>()
  for(const k of ['body','trim','cabin','chrome','metal','lights','tail','glass','wind'] as (keyof Sections)[]) {
    const b=set[k]
    if(seen.has(b))continue
    seen.add(b)
    const mesh=b.finish(link,{name:k,cast:true,receive:true})
    if(!mesh)continue
    mesh.geometry.computeBoundingBox()
    box.union(mesh.geometry.boundingBox!)
    meshes.push(mesh)
  }
  if(!meshes.length)return
  const centre=box.getCenter(new T.Vector3())
  const half=(box.max.x-box.min.x)*.5
  const rise=(box.max.y-box.min.y)*.5
  // A cover cracked off its lower clips turns on the ones still holding it, which is its
  // top edge; a mirror turns where its stalk leaves the skin.
  const pin=fromTop?new T.Vector3(centre.x,box.max.y,centre.z):mount
  const shift=rope?new T.Vector3(pin.x+rope.x,pin.y+rope.y,pin.z+rope.z):pin
  pivot.position.copy(pin).sub(axis)
  for(const mesh of meshes)mesh.position.set(-shift.x,-shift.y,-shift.z)
  // A loose piece on the road tumbles about its own middle, which is not where it was
  // bolted, and it settles at its own thickness, so all of it travels with the template
  // rather than being recalculated every time a crash throws one.
  pivot.userData={mx:pin.x,my:pin.y,mz:pin.z,cx:centre.x,cy:centre.y,cz:centre.z,
    r:Math.max(half,rise),rope:rope!==undefined}
  parent.add(pivot)
}

// Rear privacy film uses vertex alpha on the existing windshield batch.
// Keep the front pane and moving door glass clear for both occupants. Because each
// sheet is now a grid, the tint is written per pane range rather than four vertices
// at a time, and the door leaf's own glass is left alone entirely.
const films=new WeakMap<T.Material,T.Material>()
function privacyFilm(mesh:T.Mesh,glazing:Glazing){
  const g=mesh.geometry,col=g.attributes.color,p=g.attributes.position
  const rgba=new T.Float32BufferAttribute(new Float32Array(4*p.count),4)
  for(let i=0;i<p.count;i++)rgba.setXYZW(i,col.getX(i),col.getY(i),col.getZ(i),.38)
  for(const pane of glazing.panes){
    if(pane.mesh!=='wind')continue
    const r=glazing.ranges[pane.id]
    if(!r)continue
    const alpha=pane.id===1?.69:pane.id>=4?.84:.38
    for(let i=r.start,n=r.start+(r.cols+1)*(r.rows+1);i<n;i++)
      rgba.setXYZW(i,col.getX(i),col.getY(i),col.getZ(i),alpha)
  }
  g.setAttribute('color',rgba)
  const base=mesh.material as T.Material
  let film=films.get(base)
  if(!film){
    film=base.clone()
    film.opacity=1
    film.onBeforeCompile=(shader,renderer)=>{
      base.onBeforeCompile(shader,renderer)
      // Attenuate reflected sky as well as transmitted light on the dark panes.
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
        outgoingLight*=mix(vec3(1.),vec3(.139,.203,.28),smoothstep(.41,.76,diffuseColor.a));
        #include <opaque_fragment>
      `)
    }
    film.customProgramCacheKey=()=> 'Aureline privacy glass'
    films.set(base,film)
  }
  mesh.material=film
}

// The body geometry is independent of the DOM texture atlas.
export const templateKey=(kind:CarKind,side=0,inside=false)=>kind+(inside?'-driver':'')+side
export function vehicleBody(m:Materials,kind:CarKind,side=0,inside=false){
  const q=sections(m,inside)
  const door:Door|undefined=side?{side,q:sections(m,inside)}:undefined
  const shape=vehicleShape(kind)
  // Bumpers and mirrors are pressed out of the bodywork into fittings of their own so
  // a crash can tear them away. Everything else stays welded where it always was.
  const ends=[trimSet(m,inside),trimSet(m,inside)]
  const wings=[trimSet(m,inside),trimSet(m,inside)]
  coachwork(q,shape,door)
  const glazing=entrances(q,shape,door,inside,[wings[0],wings[1]] as [Sections,Sections])
  // Ballistics and the fracture renderer both read this. The record is keyed per
  // template, because a driver's-view or single-door variant puts the same sheet at a
  // different offset inside its own batch.
  registerGlazing(templateKey(kind,side,inside),kind,glazing,!side&&!inside)
  // The driver's own view needs a divided seat, and every seat needs a rim the
  // hands can actually close on. Outside templates used to bake the wheel flat
  // into the dash, so a nearby car showed a stationary rim under moving hands.
  const wheel=new Batch(inside?m.cockpit:m.interior)
  // Only the driver's own seat is divided up: the base and the backrest have to
  // travel on their own pivots and the levers have to be pickable.
  const pedal=(m2:T.Material,r2:T.Material)=>({metal:new Batch(m2),rubber:new Batch(r2)})
  const parts:SeatParts|undefined=inside?{
    base:new Batch(m.cockpit),back:new Batch(m.cockpit),
    // The column adjuster uses the bright brushed-alloy finish rather than
    // mirror chrome: inside a closed cabin chrome reflects only the dark
    // interior and reads as a black blob, while this keeps the ignition-style
    // collar legible from the seat.
    levers:{height:new Batch(m.metal),recline:new Batch(m.metal),slide:new Batch(m.metal),column:new Batch(m.pedalAlloy)},
    shifter:new Batch(m.cockpit),
    pedal:{brake:pedal(m.pedalAlloy,m.pedalRubber),gas:pedal(m.pedalAlloy,m.pedalRubber),dead:pedal(m.pedalAlloy,m.pedalRubber)},
  }:undefined
  cabin(q,shape,wheel,parts)
  if(parts){
    seatControls(parts.levers,shape)
    pedals(parts.pedal,shape)
  }
  fittings(q,shape,{front:ends[0],rear:ends[1]})
  const group=new T.Group()
  // Read back by the deformation renderer, which needs to know where each sheet sits
  // in the batches it just cloned. Carried through clone() as plain data.
  group.userData.glazing=glazing
  for(const [k,b] of Object.entries(q) as [keyof Sections,Batch][]) {
    if(k==='hood'||k==='boot')continue
    const mesh=b.finish(group,{name:k,cast:k!=='wind'&&k!=='lights'&&k!=='tail'&&k!=='chrome'&&k!=='metal'})
    if(mesh&&k==='wind'&&kind==='limo')privacyFilm(mesh,glazing)
  }
  // The bonnet and the boot lid go on pivots of their own. A truck's tail is not a lid,
  // and a pickup's bed is drawn into the body, so those batches come back empty.
  const mounts=lidMounts(shape)
  for(const k of ['hood','boot'] as const){
    const b=q[k],at=mounts[k]
    const pivot=new T.Group()
    pivot.name=k==='hood'?'Hood':'Boot'
    const mesh=b.finish(pivot,{name:k,cast:true,receive:true})
    if(!mesh)continue
    pivot.position.set(at[0],at[1],at[2])
    mesh.position.set(-at[0],-at[1],-at[2])
    group.add(pivot)
  }
  if(wheel){
    const {x,y,z}=columnPosition(kind,shape.l)
    const rim=wheel.finish(group,{name:'Steering wheel'})!
    rim.geometry.translate(-x,-y,-z)
    rim.position.set(x,y,z)
  }
  if(parts){
    const {l}=shape
    const anchor=new T.Group()
    anchor.name='Driver seat'
    anchor.position.set(-l.seatX,l.seatY,l.seatZ)
    parts.base.finish(anchor,{name:'seat-base',cast:false,receive:false})
    const back=new T.Group()
    back.name='Seat back'
    back.position.set(0,-.09,.19)
    const rest=parts.back.finish(back,{name:'seat-backrest',cast:false,receive:false})!
    rest.position.copy(back.position).negate()
    anchor.add(back)
    for(const id of controls){
      const p=controlParts[id]
      // The wheel's lever is bolted to the dash, so it stays put while the
      // column swings on it. The other three ride with the seat.
      const host=id==='column'?group:anchor
      const mesh=parts.levers[id].finish(host,{name:'seat-'+id,cast:false,receive:false})!
      const at=id==='column'?columnPosition(kind,l):{x:0,y:0,z:0}
      mesh.position.set(at.x+p.x,at.y+p.y,at.z+p.z)
      mesh.userData.id='seat-'+id
      const hit=new T.Mesh(leverHit,pickMaterial)
      hit.position.set(p.ox,p.oy,p.oz)
      hit.visible=false
      hit.userData.id='seat-'+id
      hit.userData.control=id
      mesh.add(hit)
    }
    // Gear lever rides its ball pivot.
    const mount=shifterMount(kind)
    const shifter=new T.Group()
    shifter.name='Shifter'
    shifter.position.set(mount.pivotX,mount.pivotY,mount.pivotZ)
    parts.shifter.finish(shifter,{name:'shifter',cast:false,receive:false})
    group.add(shifter)
    // Brake and gas rock on their top hinges; the footrest is fixed.
    for(const which of ['brake','gas'] as const){
      const f=pedalFrame(l,which)
      const pivot=new T.Group()
      pivot.name=which==='brake'?'Brake pedal':'Gas pedal'
      pivot.position.set(f.hinge[0],f.hinge[1],f.hinge[2])
      parts.pedal[which].metal.finish(pivot,{name:which+'-alloy',cast:false,receive:false})
      parts.pedal[which].rubber.finish(pivot,{name:which+'-tread',cast:false,receive:false})
      for(const mesh of pivot.children)if(mesh instanceof T.Mesh)mesh.geometry.translate(-f.hinge[0],-f.hinge[1],-f.hinge[2])
      group.add(pivot)
    }
    const footrest=new T.Group()
    footrest.name='Footrest'
    parts.pedal.dead.metal.finish(footrest,{name:'footrest-alloy',cast:false,receive:false})
    parts.pedal.dead.rubber.finish(footrest,{name:'footrest-tread',cast:false,receive:false})
    group.add(footrest)
    group.add(anchor)
  }
  // Trim that a crash can take off, last so the body's own meshes keep the names the
  // paint, the lamps and the registration are looked up by.
  const axis=new T.Vector3()
  let hinge:T.Group|null=null
  if(door){
    const l=accessLayout(kind)
    hinge=new T.Group()
    hinge.position.set(l.hingeX*side,0,l.front)
    hinge.name='Hinge'
    for(const [name,b] of Object.entries(door.q) as [keyof Sections,Batch][]){
      const mesh=b.finish(hinge,{name:'door-'+name,cast:name!=='wind'&&name!=='chrome'})
      if(mesh)mesh.position.copy(hinge.position).negate()
    }
    group.add(hinge)
    axis.copy(hinge.position)
  }
  const nose=new T.Vector3(0,shape.bumper,-shape.L)
  const boot=new T.Vector3(0,shape.bumper,shape.L)
  trimPart(trimName(0),ends[0],group,nose,zero,true)
  trimPart(trimName(1),ends[1],group,boot,zero,true)
  for(const d of [-1,1]){
    const {tip,rope}=shear(shape,d)
    // A mirror on the door that opens rides the leaf exactly as it did when it was part
    // of it; only its pivot is new. The other one stays bolted to the body. Both break at
    // the end of the stalk, so the arm that is left behind keeps standing on the skin.
    const hinged=door?.side===d?hinge:null
    trimPart(trimName(d<0?2:3),wings[d<0?0:1],hinged??group,
      new T.Vector3(tip.x,tip.y,tip.z),hinged?axis:zero,false,new T.Vector3(rope.x,rope.y,rope.z))
  }
  return group
}

export class CarLibrary {
  plate=new T.MeshLambertMaterial({map:plateAtlas(),alphaTest:.275,alphaToCoverage:true,vertexColors:true})
  detailed=new Map<string,T.Group>()
  wheels=new Map<CarKind,T.Group>()
  simple=new Map<CarKind,T.Group>()
  far=new Map<CarKind,T.BufferGeometry>()
  paints=new Map<number,T.MeshPhysicalMaterial>()
  constructor(public m:Materials) {}
  paint(color:number){
    if(!this.paints.has(color))this.paints.set(color,vehiclePaint(this.m,color))
    return this.paints.get(color)!
  }
  template(kind:CarKind,side=0,inside=false) {
    const key=kind+(inside?'-driver':'')+side
    if(this.detailed.has(key))return this.detailed.get(key)!
    const group = vehicleBody(this.m, kind, side, inside)
    this.detailed.set(key,group)
    if(!this.wheels.has(kind))this.wheels.set(kind,vehicleWheel(this.m,kind))
    if(!this.simple.has(kind))this.simple.set(kind,vehicleWheel(this.m,kind,true))
    return group
  }
  distant(kind:CarKind) {
    if(!this.far.has(kind)) this.far.set(kind, trafficGeometry(kind, false))
    return this.far.get(kind)!
  }
}

export function skylineCar(kind:CarKind){
  return trafficGeometry(kind,true)
}
