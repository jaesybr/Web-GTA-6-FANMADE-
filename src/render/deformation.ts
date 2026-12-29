import * as T from 'three'
import {buildFractures} from './cracks'
import type {Glazing} from '../sim/glass'
import type {Dent,Panels} from '../sim/damage'
import type {Model,Vehicle} from '../sim/vehicle'
import {abs,clamp,max,mix,sign,sin,smooth,sq,sqrt} from '../core/math'
const exp=Math.exp

interface Mould {
  mesh:T.Mesh<T.BufferGeometry>
  source:T.BufferGeometry
  deformed:T.BufferGeometry
  cx:number;cy:number;cz:number;radius:number
}
const sample=new T.Vector3(),base=new T.Vector3(),normal=new T.Vector3()

/** All vehicle meshes use the same original local coordinates including the
 * removable door leaf and number plate. Fold these panels around a protected
 * passenger compartment. Never feed a previously bent vertex into this map.
 * End strikes stay affine across thin parts; the irregular buckling belongs to
 * the localised craters in press(), not to this whole-end map. */
export function deformPoint(out:T.Vector3,x:number,y:number,z:number,model:Model,panels:Panels){
  const w=x*2/model.width,l=z*2/model.length
  const a=l<0?0:4
  const along=abs(l),left=panels[a],right=panels[a+1]
  const end=mix(left,right,clamp(.5+w*.5))
  const side=mix(panels[2],panels[3],smooth(-.69,.69,w))
  const height=1-smooth(.708,.989,y/model.height)
  const fold=smooth(.47,.951,along)*height
  const sideBand=smooth(.41,1,abs(w))*(1-smooth(.33,.79,along))
  const amount=end*fold
  const crush=side*sideBand*height
  const ripple=1-smooth(.822,.94,along)
  const pinch=(.031*w*(left+right)+.019*(right-left))*fold
  out.x=x-pinch-sign(x)*crush*.183
  out.z=z-sign(z)*amount*.358
  out.y=y+amount*(.062+ripple*.116)+crush*.02*(1-abs(w))
  return amount+crush
}

/** Press shallow craters around recorded strikes: an inward bowl with a raised
 * lip where it exits, so sheet metal behaves like metal instead of clay. */
function press(out:T.Vector3,list:Dent[],x:number,y:number,z:number){
  let deep=0
  for(const q of list){
    const dx=x-q.x,dy=y-q.y,dz=z-q.z
    const t2=(dx*dx+dy*dy+dz*dz)/sq(q.r)
    if(t2>1.42)continue
    const inner=1-t2
    const bowl=inner>0?inner*inner:0
    const rim=exp(-sq(sqrt(t2)-.97)*9.6)
    // A real dent is never a perfect circle: bias the depth along the surface.
    const k=1+.17*sin(x*23.7+z*19.3+q.d*133)
    const d=q.d*(.26*rim-.92*bowl*k)
    out.x+=q.nx*d;out.y+=q.ny*d;out.z+=q.nz*d
    if(bowl>deep)deep=bowl*(q.d>.03?1:.5)
  }
  return deep
}

/** Displacement a set of localised dents adds at a body point. Exposed for the
 * damage probes and for tests that need to separate a dent from the panel fold. */
export function dentDisplacement(list:Dent[],x:number,y:number,z:number){
  const out=new T.Vector3()
  press(out,list,x,y,z)
  return out
}

function stamp(part:Mould,c:Vehicle){
  const {source,deformed,mesh}=part
  const p=source.getAttribute('position'),n=source.getAttribute('normal')
  const q=deformed.getAttribute('position'),m=deformed.getAttribute('normal')
  const before=source.getAttribute('color'),after=deformed.getAttribute('color')
  const paint=mesh.name==='body'||mesh.name==='door-body'
  const eps=.003
  // Only craters that can reach this part's bounds are ever tested per vertex.
  const list=[] as Dent[]
  for(const d of c.dents)if(sq(part.radius+d.r*1.2)>sq(d.x-part.cx)+sq(d.y-part.cy)+sq(d.z-part.cz))list.push(d)
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
    const strength=deformPoint(base,x,y,z,c.model,c.panels)
    const depth=list.length?press(base,list,x,y,z):0
    q.setXYZ(i,base.x,base.y,base.z)
    normal.fromBufferAttribute(n,i)
    if(strength>.0001||depth>.0001){
      // First order inverse transpose of the deformation gradient. Highlights
      // follow the crater walls without welding unrelated parts.
      const grad=(sx:number,sy:number,sz:number)=>{
        deformPoint(sample,sx,sy,sz,c.model,c.panels)
        if(list.length)press(sample,list,sx,sy,sz)
        return sample.sub(base).dot(normal)/eps
      }
      const dx=grad(x+eps,y,z)
      const dy=grad(x,y+eps,z)
      const dz=grad(x,y,z+eps)
      normal.set(2*normal.x-dx,2*normal.y-dy,2*normal.z-dz).normalize()
    }
    m.setXYZ(i,normal.x,normal.y,normal.z)
    if(paint){
      const scrape=1-.42*clamp(strength+depth*.9)*(1+.3*sin(y*55+z*29))
      after.setXYZ(i,before.getX(i)*scrape,before.getY(i)*scrape*max(0,1-.18*depth),before.getZ(i)*scrape)
    }
  }
  q.needsUpdate=m.needsUpdate=true
  if(paint)after.needsUpdate=true
  deformed.computeBoundingSphere()
}

/** Only a visibly damaged close car ever allocates a writable copy. The source
 * geometries are shared among the entire fleet and left untouched. */
export class DamageSkin {
  private parts:Mould[]=[]
  private cracks:T.Mesh[]=[]
  private clearGlass(){
    for(const crack of this.cracks){
      crack.removeFromParent()
      crack.geometry.dispose()
      const mat=crack.material as T.MeshBasicMaterial
      if(mat?.userData?.own){
        mat.map?.dispose()
        mat.dispose()
      }
    }
    this.cracks.length=0
  }
  private panels:Panels|null=null
  private template:T.Group|null=null
  private rev=-1
  private glass=-1
  clear(){
    this.clearGlass()
    for(const p of this.parts){
      p.mesh.geometry=p.source
      p.deformed.dispose()
    }
    this.parts.length=0
    this.panels=null
    this.template=null
    this.rev=this.glass=-1
  }
  /**
   * Repaint a damaged car's meshes and rebuild its broken glass.
   *
   * detail is how close the camera is: 2 next to the player, 1 across the street,
   * 0 out of frame. A spider of ribbons at forty metres is a smear either way, and
   * charging every damaged car in sight for geometry nobody can resolve is how a
   * wrecked traffic jam becomes a frame budget.
   */
  sync(c:Vehicle,body:T.Group,plate:T.Mesh,detail=2){
    if(this.panels===c.panels&&this.rev===c.dentRev&&this.glass===c.glassRev&&body===this.template)return
    if(body!==this.template)this.clear()
    if(!c.panels.some(n=>n>0)&&!c.dents.length&&!c.punctures.length){
      if(this.parts.length)this.clear()
      this.template=body
      this.panels=c.panels
      this.rev=c.dentRev
      this.glass=c.glassRev
      return
    }
    if(!this.parts.length){
      const collect=(o:T.Object3D)=>{
        // The moving wheel uses local coordinates around the column pivot.
        if(!(o instanceof T.Mesh)||o.name==='Steering wheel')return
        const src=o.geometry as T.BufferGeometry
        src.computeBoundingSphere()
        const bs=src.boundingSphere??{center:new T.Vector3(),radius:1}
        const deformed=src.clone()
        o.geometry=deformed
        this.parts.push({mesh:o,source:src,deformed,
          cx:bs.center.x,cy:bs.center.y,cz:bs.center.z,radius:bs.radius})
      }
      body.traverse(collect)
      collect(plate)
      this.template=body
    }
    this.clearGlass()
    for(const part of this.parts)stamp(part,c)
    // Glass last, so the fracture is sampled off the sheet the crash has already bowed.
    const glazing=body.userData.glazing as Glazing|undefined
    if(glazing&&detail>0)for(const crack of buildFractures(c,glazing,this.parts,detail))this.cracks.push(crack)
    this.panels=c.panels
    this.rev=c.dentRev
    this.glass=c.glassRev
  }
}
