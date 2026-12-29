import * as T from 'three'
import { bearing, cos, damp, sin } from '../core/math'
import type { City } from '../world/city'
import type { Game } from '../sim/game'
import { canvasTexture } from './mesh'
import { paintWanted, posterKey } from './wanted-art'

/** One board per division frontage. The same print goes up the moment dispatch
 * is confident of the suspect's face, and steams off when the file cools. */
export class WantedPosters {
  readonly root=new T.Group()
  private readonly sheet:T.MeshLambertMaterial
  private readonly tex:T.CanvasTexture
  private readonly papers:T.Mesh[]=[]
  private alpha=0
  private key=''
  constructor(city:City){
    this.tex=canvasTexture(512,680,c=>{c.fillStyle='#efe3c6';c.fillRect(0,0,512,680)})
    const sheet=this.sheet=new T.MeshLambertMaterial({map:this.tex,transparent:true,opacity:0})
    const wood=new T.MeshLambertMaterial({color:0x5d4630})
    const board=new T.BoxGeometry(2.5,3.24,.12)
    const post=new T.BoxGeometry(.15,2.6,.15)
    const face=new T.PlaneGeometry(2.16,2.86)
    for(const p of city.precincts){
      // The board stands on the station side of the frontage lane, clear of the
      // kerb reserves, and looks back at the street so passing cruisers read it.
      const rh=bearing(p.road.a,p.road.b)
      const nx=cos(rh),nz=sin(rh)
      const e=p.egress[0]
      const side=(e.x-p.road.a.x)*nx+(e.z-p.road.a.z)*nz>=0?1:-1
      const spot={x:e.x+nx*side*3.1+sin(rh)*p.span*.42,z:e.z+nz*side*3.1-cos(rh)*p.span*.42}
      const grp=new T.Group()
      grp.position.set(spot.x,city.ground(spot),spot.z)
      grp.rotation.y=-bearing(spot,e)
      const back=new T.Mesh(board,wood)
      back.position.y=2.28;back.castShadow=true;back.receiveShadow=true
      const p1=new T.Mesh(post,wood);p1.position.set(-.9,1.3,-.02);p1.castShadow=true
      const p2=new T.Mesh(post,wood);p2.position.set(.9,1.3,-.02);p2.castShadow=true
      const a=new T.Mesh(face,sheet);a.position.set(0,2.28,.075)
      const b=new T.Mesh(face,sheet);b.position.set(0,2.28,-.075);b.rotation.y=Math.PI
      grp.add(back,p1,p2,a,b)
      this.root.add(grp)
      this.papers.push(a,b)
    }
  }
  update(g:Game,dt:number){
    const on=g.heat>=2&&g.law.known>=.5
    const key=on?posterKey(g):''
    if(key!==this.key){
      this.key=key
      if(key){
        paintWanted(this.tex.image.getContext('2d')!,512,680,g)
        this.tex.needsUpdate=true
      }
    }
    this.alpha=damp(this.alpha,on?1:0,3.4,dt)
    this.sheet.opacity=this.alpha
    for(const q of this.papers)q.visible=this.alpha>.03
  }
}
