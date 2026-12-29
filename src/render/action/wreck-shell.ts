import * as T from 'three'
import {abs,cos,max,Random,sin,smooth} from '../../core/math'
import type {Model} from '../../sim/vehicle'
import type {Glazing,PaneRange} from '../../sim/glass'

// Build a single close-range wreck from the unmodified stock parts. No
// additional materials, door rigs, registration numbers or live lamp masks.
export function wreckShell(body:T.Group,wheel:T.Group,model:Model){
  const xyz:number[]=[],col:number[]=[],tri:number[]=[]
  const rng=new Random(46844)
  const {width,length,wheelbase,radius}=model
  const a=new T.Vector3(),b=new T.Vector3(),v=new T.Vector3(),middle=new T.Vector3()
  function metal(x:number,y:number,z:number,light:number){
    const fold=smooth(.34,model.height,y),side=x/width,along=z/length
    const bend=sin(side*10.1+along*8.3)+.59*cos(along*17.4-y*2.3)
    const buckle=fold*(.064*bend-.057)
    // The chassis sags onto the rims. Collapse the roof and kick the
    // bonnet upward. The same mapping meets across the trim and doors.
    const hood=smooth(.18,.54,-along)*smooth(.37,.71,y)
    const lifted=hood*(.141+.067*sin(17*x+4.9*z))*(1-smooth(.59,1.02,2*abs(side)))
    xyz.push(x+.086*fold*bend,max(.013,y*(.97-.217*fold)-.046+buckle+lifted),
      z+.083*fold*sin(x*3.7+along*13.2))
    col.push(light*1.18,light,light*.87)
  }
  // Leave a jagged strip around each broken window. Every sheet is a grid, so the
  // teeth are cut along the outer ring of vertices and drooped toward the centre of the
  // pane, instead of being read four corners at a time as when the glass was one quad.
  let p2:T.BufferAttribute|T.InterleavedBufferAttribute
  function tooth(i:number,j:number){
    const index=xyz.length/3
    metal(v.fromBufferAttribute(p2,i).x,v.y,v.z,.024)
    metal(v.fromBufferAttribute(p2,j).x,v.y,v.z,.055)
    a.fromBufferAttribute(p2,i)
    b.fromBufferAttribute(p2,j)
    v.lerpVectors(a,b,rng.next()).lerp(middle,.025+.23*rng.next()**2)
    metal(v.x,v.y,v.z,rng.range(.103,.27))
    for(let offset=index*3;offset<index*3+9;offset++){
      xyz.push(xyz[offset]);col.push(col[offset])
    }
    tri.push(index,index+1,index+2,index+5,index+4,index+3)
  }
  function glazing(p:T.BufferAttribute|T.InterleavedBufferAttribute,ranges:PaneRange[]){
    p2=p
    for(const r of ranges){
      const wide=r.cols+1,at=(i:number,j:number)=>r.start+j*wide+i
      middle.set(0,0,0)
      for(const [i,j] of [[0,0],[r.cols,0],[r.cols,r.rows],[0,r.rows]])
        middle.add(v.fromBufferAttribute(p,at(i,j)).clone())
      middle.multiplyScalar(.25)
      for(let i=0;i<r.cols;i++)tooth(at(i,0),at(i+1,0))
      for(let j=0;j<r.rows;j++)tooth(at(r.cols,j),at(r.cols,j+1))
      for(let i=r.cols;i>0;i--)tooth(at(i,r.rows),at(i-1,r.rows))
      for(let j=r.rows;j>0;j--)tooth(at(0,j),at(0,j-1))
    }
  }

  function append(part:T.Mesh,side=0,end=0){
    const geo=part.geometry as T.BufferGeometry
    const {position:p,color:c}=geo.attributes
    if(part.name==='wind')return glazing(p,ranges)
    const first=xyz.length/3
    for(let j=0;j<p.count;j++){
      const x=p.getX(j),y=p.getY(j),z=p.getZ(j),value=c.getX(j)
      if(side){
        // Flatten the lower sidewall against the street without pushing
        // the circular hub below the surface.
        const hub=radius*.84
        const angle=.05*sin(end*3.7+side*1.87)
        xyz.push(side*(width*.5-radius*.322+x+y*angle),max(.008,hub+y-x*angle),end*wheelbase*.5+z*side)
        const light=.009+.24*value
        col.push(light*1.09,light,light*.91)
      }else{
        const paint=part.name==='body',chrome=part.name==='metal'||part.name==='chrome'
        const ash=.82+.21*sin(3*z-2*y+6.3*x)+.14*cos(6*y-13.9*z)
        const tone=paint?.064:chrome?.065+.098*value:part.name==='cabin'?.021+.057*value:.017+.039*value
        metal(x,y,z,ash*tone)
      }
    }
    const index=geo.index!
    for(let j=0;j<index.count;j++)tri.push(first+index.getX(j))
  }
  const fit=body.userData.glazing as Glazing|undefined
  const ranges=fit?fit.panes.filter(p=>p.mesh==='wind').map(p=>fit.ranges[p.id]):[]
  for(const part of body.children)if(part instanceof T.Mesh)append(part)
  // The bonnet and the boot lid turn on pivots of their own, but a wreck is drawn shut,
  // so their geometry — which is kept in car coordinates — is read straight off them.
  for(const name of ['Hood','Boot'])for(const part of body.getObjectByName(name)?.children??[])
    if(part instanceof T.Mesh)append(part)
  for(const side of [-1,1])for(const end of [-1,1]){
    for(const part of wheel.children)if(part instanceof T.Mesh)append(part,side,end)
  }
  const result=new T.BufferGeometry()
  result.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  result.setAttribute('color',new T.Float32BufferAttribute(col,3))
  result.setIndex(tri)
  result.computeVertexNormals()
  return result
}
