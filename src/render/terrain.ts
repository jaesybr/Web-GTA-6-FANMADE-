import * as T from 'three'
import { abs, cos, floor, min, Random, sin, TAU } from '../core/math'
import { AVES, BRIDGES, CHANNEL_E, CHANNEL_W, crossing, EAST, EAST_SHORE, HALF, NORTH_SHORE, SOUTH_SHORE, STS, terrainHeight } from '../world/roads'
import { DECK_Y, deckRect, eastRamp, piers, westRamp } from '../world/footbridge'
import { BEACHPATH, CURB } from '../world/city'
import {beachXs,sandHeight,SEA} from '../world/sand'
import {shoreBed} from '../world/shore'
import type { City } from '../world/city'
import type { Materials } from './materials'
import {makeCourt} from './court'
import {restSpots} from '../world/rest-spots'
import { Batch } from './mesh'

const W = 0xffffff

/** The Vista footbridge (see world/footbridge.ts for the shared plan):
 * a truss span with timber deck, stone piers on the pavements and stepped
 * ramps turning down both frontages. */
function makeFootbridge(root:T.Group, materials:Materials) {
  const steel=new Batch(materials.metal),timber=new Batch(materials.planks)
  const stone=new Batch(materials.concrete),glow=new Batch(materials.solid)
  const x0=deckRect.x-deckRect.w/2,x1=deckRect.x+deckRect.w/2
  timber.box(deckRect.x,DECK_Y-.14,deckRect.z,deckRect.w,.28,deckRect.d,W)
  for(const dir of [-1,1]){
    steel.box(deckRect.x,DECK_Y-.45,deckRect.z+dir*(deckRect.d/2-.12),deckRect.w,.55,.24,0x33525c)
    const sz=deckRect.z+dir*(deckRect.d/2+.08)
    const panels:number[]=[]
    for(let x=x0+.8;x<x1;x+=2.15)panels.push(x)
    panels.push(x1-.8)
    for(const x of panels)steel.tube([x,DECK_Y,sz],[x,DECK_Y+2.35,sz],.055,0x3b5a63,6)
    steel.tube([x0+.4,DECK_Y+2.35,sz],[x1-.4,DECK_Y+2.35,sz],.07,0x3b5a63,6)
    steel.tube([x0+.4,DECK_Y+1.1,sz],[x1-.4,DECK_Y+1.1,sz],.04,0x46626c,6)
    for(let i=0;i<panels.length-1;i++){
      const a=panels[i],b=panels[i+1]
      if(i%2)steel.tube([a,DECK_Y,sz],[b,DECK_Y+2.35,sz],.045,0x3b5a63,5)
      else steel.tube([a,DECK_Y+2.35,sz],[b,DECK_Y,sz],.045,0x3b5a63,5)
    }
  }
  for(const pier of piers){
    const gy=terrainHeight(pier.x,pier.z)
    stone.box(pier.x,gy+(DECK_Y-.3)/2,pier.z,1.15,DECK_Y-.3,1.15,0x9a958a)
    steel.box(pier.x,DECK_Y-.55,pier.z,1.7,.35,2.6,0x33525c)
  }
  const ramp=(cx:number,zTop:number,zEnd:number)=>{
    const steps=18,tread=Math.abs(zEnd-zTop)/steps
    const gyEnd=terrainHeight(cx,zEnd)+CURB
    for(let k=0;k<steps;k++){
      const zc=zTop+(zEnd-zTop)*(k+.5)/steps
      const topY=DECK_Y-(k+1)*(DECK_Y-gyEnd)/steps
      const gy=terrainHeight(cx,zc)+CURB
      timber.box(cx,gy+(topY-gy)/2,zc,2.6,Math.max(.1,topY-gy),tread+.06,W)
    }
    for(const side of [-1,1]){
      steel.tube([cx+side*1.35,DECK_Y-.15,zTop],[cx+side*1.35,gyEnd+.25,zEnd],.07,0x33525c,6)
      steel.tube([cx+side*1.35,DECK_Y+1.0,zTop],[cx+side*1.35,gyEnd+1.05,zEnd],.045,0x46626c,6)
      for(const f of [0,.33,.66,1]){
        const z=zTop+(zEnd-zTop)*f,y=DECK_Y-(DECK_Y-gyEnd)*f
        steel.tube([cx+side*1.35,y,z],[cx+side*1.35,y+1.0,z],.04,0x3b5a63,5)
      }
    }
  }
  timber.box(284.4,DECK_Y-.14,117.2,3.4,.28,2.6,W)
  timber.box(307.6,DECK_Y-.14,122.8,3.4,.28,2.6,W)
  ramp(284.4,westRamp.zTop,westRamp.zEnd)
  ramp(307.6,eastRamp.zTop,eastRamp.zEnd)
  for(const lx of [285.2,306.8]){
    steel.tube([lx,DECK_Y,deckRect.z],[lx,DECK_Y+3.05,deckRect.z],.05,0x2c454e,6)
    glow.sphere(lx,DECK_Y+3.16,deckRect.z,.15,.15,.15,0xffd9a0,8)
  }
  steel.finish(root,{name:'Footbridge truss'})
  timber.finish(root,{name:'Footbridge deck'})
  stone.finish(root,{name:'Footbridge piers'})
  glow.finish(root,{cast:false,name:'Footbridge lamps'})
}

export function makeTerrain(city:City, materials:Materials, track:T.Texture|null=null) {
  const root=new T.Group()
  const asphalt=new Batch(materials.road)
  const sidewalk=new Batch(materials.pavement)
  const edge=new Batch(materials.concrete)
  const grass=new Batch(materials.grass)
  const sand=new Batch(materials.sand)
  const tiles=new Map<number,{markings:Batch;signs:Batch}>()
  const citySigns=new Batch(materials.solid)
  const weathered=new Batch(materials.metal)
  const planks=new Batch(materials.planks)
  const n=STS[0]-HALF,s=STS.at(-1)!+HALF
  const e=AVES.at(-1)!+HALF
  edge.uvScale=2.4
  // One sampled ground sheet: every cell corner sits on the heightfield, so
  // pavements, park lawns and junction squares bend with the streets instead
  // of slicing through them on a hill.
  const groundCell=(b:Batch,x0:number,z0:number,x1:number,z1:number,off:number,repeat:number,color:number=W)=>{
    b.quad([x0,terrainHeight(x0,z1)+off,z1],[x1,terrainHeight(x1,z1)+off,z1],
      [x1,terrainHeight(x1,z0)+off,z0],[x0,terrainHeight(x0,z0)+off,z0],color,
      x0/repeat,-z1/repeat,x1/repeat,-z0/repeat)
  }
  const groundSheet=(b:Batch,x0:number,z0:number,x1:number,z1:number,off:number,repeat:number,step=16,color:number=W)=>{
    const nx=Math.max(1,Math.ceil((x1-x0)/step)),nz=Math.max(1,Math.ceil((z1-z0)/step))
    for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
      const xa=x0+(x1-x0)*i/nx,xb=x0+(x1-x0)*(i+1)/nx,za=z0+(z1-z0)*j/nz,zb=z0+(z1-z0)*(j+1)/nz
      groundCell(b,xa,za,xb,zb,off,repeat,color)
    }
  }
  // `open` names edges (n/s/e/w) where the slab ends at a shore apron: no
  // kerb face hangs there, the sloped ribbon below carries the ground away.
  const slab=(x0:number,z0:number,x1:number,z1:number,top=CURB,curb=true,open='')=>{
    groundSheet(sidewalk,x0,z0,x1,z1,top,5.4)
    if(!curb)return
    // Kerb face and its pale gutter strip, segmented with the slope.
    const nx=Math.max(1,Math.ceil((x1-x0)/16)),nz=Math.max(1,Math.ceil((z1-z0)/16))
    for(let i=0;i<nx;i++){ // south and north edges (along X)
      const xa=x0+(x1-x0)*i/nx,xb=x0+(x1-x0)*(i+1)/nx
      const tA=terrainHeight(xb,z1)+top,tB=terrainHeight(xa,z1)+top
      if(!open.includes('s'))edge.quad([xb,tA,z1],[xa,tB,z1],[xa,tB-1.8,z1],[xb,tA-1.8,z1],0xada9a2)
      const uA=terrainHeight(xa,z0)+top,uB=terrainHeight(xb,z0)+top
      if(!open.includes('n'))edge.quad([xa,uA,z0],[xb,uB,z0],[xb,uB-1.8,z0],[xa,uA-1.8,z0],0xada9a2)
    }
    for(let j=0;j<nz;j++){ // west and east edges (along Z)
      const za=z0+(z1-z0)*j/nz,zb=z0+(z1-z0)*(j+1)/nz
      const a=terrainHeight(x0,za)+top,b=terrainHeight(x0,zb)+top
      if(!open.includes('w'))edge.quad([x0,b,zb],[x0,a,za],[x0,a-1.8,za],[x0,b-1.8,zb],0xada9a2)
      const c=terrainHeight(x1,za)+top,d=terrainHeight(x1,zb)+top
      if(!open.includes('e'))edge.quad([x1,c,za],[x1,d,zb],[x1,d-1.8,zb],[x1,c-1.8,za],0xada9a2)
    }
    // Pale gutter strips along the kerb line.
    for(let i=0;i<nx;i++){
      const xa=x0+(x1-x0)*i/nx,xb=x0+(x1-x0)*(i+1)/nx
      if(!open.includes('s'))groundCell(edge,xa,z1-.33,xb,z1,top+.004,1.25)
      if(!open.includes('n'))groundCell(edge,xa,z0,xb,z0+.33,top+.004,1.25)
    }
    for(let j=0;j<nz;j++){
      const za=z0+(z1-z0)*j/nz,zb=z0+(z1-z0)*(j+1)/nz
      if(!open.includes('w'))groundCell(edge,x0-.33,za,x0,zb,top+.004,1.25)
      if(!open.includes('e'))groundCell(edge,x1,za,x1+.33,zb,top+.004,1.25)
    }
  }
  // Island-sized triangles crossed the camera's near plane, writing a
  // slanted depth surface through lane paint, contact decals and even tyres
  // on some rasterizers. Use short road sections and shared junction squares.
  for(const node of city.roads.nodes)
    groundSheet(asphalt,node.x-HALF,node.z-HALF,node.x+HALF,node.z+HALF,0,6.5,4)
  // Junctions have no preferred axis. Elsewhere interpolate signed lateral
  // distance and distance to either end of the strip, across mesh sections.
  // Each section's corners sit on the heightfield, so a climbing street is a
  // continuous grade rather than a staircase of flat slabs.
  const strip:number[]=new Array(asphalt.count*3).fill(0)
  for(const road of city.roads.roads){
    const length=road.len-HALF*2
    const pieces=Math.ceil(length/16)
    const span=length/pieces
    const diag=road.a.x!==road.b.x&&road.a.z!==road.b.z
    const fx=sin(road.h),fz=-cos(road.h),rx=cos(road.h),rz=sin(road.h)
    const corner=(lat:number,along:number,off:number):[number,number,number]=>{
      const x=road.x+fx*along+rx*lat,z=road.z+fz*along+rz*lat
      return [x,terrainHeight(x,z)+off,z]
    }
    for(let i=0;i<pieces;i++){
      const a0=-length*.5+i*span,a1=a0+span
      const offset=(a0+a1)*.5
      const cx=road.x+fx*offset,cz=road.z+fz*offset
      // Diagonal boulevards run through park slabs and their grass, so inside
      // a park block the section rides just above both, flush with the paths.
      const inPark=diag&&city.parks.some(b=>abs(cx-b.x)<=b.w*.5&&abs(cz-b.z)<=b.d*.5)
      const off=inPark?CURB+.022:0
      asphalt.quad(corner(-HALF,a0,off),corner(HALF,a0,off),corner(HALF,a1,off),corner(-HALF,a1,off),W,
        -HALF/6.5,a0/6.5,HALF/6.5,a1/6.5)
      for(const [lat,along] of [[-HALF,a0],[HALF,a0],[HALF,a1],[-HALF,a1]] as const)
        strip.push(lat,length*.5+along,length*.5-along)
    }
  }
  for(const b of city.blocks) {
    slab(b.x-b.w/2,b.z-b.d/2,b.x+b.w/2,b.z+b.d/2)
    if(b.park) {
      for(const dx of [-1,1])for(const dz of [-1,1]) {
        const qx=b.x+dx*(b.w/4-1),qz=b.z+dz*(b.d/4-1),qw=b.w*.5-6.5,qd=b.d*.5-6.5
        groundSheet(grass,qx-qw/2,qz-qd/2,qx+qw/2,qz+qd/2,CURB+.012,2.79)
      }
    }
  }
  slab(-13.5,n,-HALF,s)
  const z=(NORTH_SHORE+SOUTH_SHORE)*.5, length=SOUTH_SHORE-NORTH_SHORE
  for(const mid of [(-35-13.5)/2])grass.plane(mid,.131,z,21.5,length,W,4)
  sidewalk.plane(BEACHPATH,CURB,z,3.5,length,0xe9d7c6,4)
  for(let i=1;i<beachXs.length;i++) {
    const x0=beachXs[i-1],x1=beachXs[i]
    const y0=sandHeight(x0),y1=sandHeight(x1)
    // Kilometre-long triangles can win the depth test through shallow
    // foam at grazing angles. Short spans keep the wet band watertight.
    for(let b=NORTH_SHORE;b<SOUTH_SHORE;b+=112){
      const a=min(SOUTH_SHORE,b+112)
      sand.quad([x0,y0,a],[x1,y1,a],[x1,y1,b],[x0,y0,b],W,x0/3.879,-a/3.879,x1/3.879,-b/3.879)
    }
  }
  for(const [left,right] of [[-13.5,CHANNEL_W],[CHANNEL_E,EAST_SHORE]]) {
    const canalSide=right===CHANNEL_W?'e':'w'
    slab(left,NORTH_SHORE,right,n,CURB,true,'n'+canalSide)
    slab(left,s,right,SOUTH_SHORE,CURB,true,'s'+canalSide)
  }
  slab(e,n,EAST_SHORE,s,CURB,true,'e')
  // Shore aprons: concrete ribbons falling from each promenade edge down
  // the shared shore profile, wet-dark below the waterline. The east
  // ribbon runs past both corners so the north-east/south-east quadrants
  // meet the north/south ribbons without a seam.
  const apronY=(x:number,z:number)=>shoreBed({x,z})??terrainHeight(x,z)+CURB
  const seaSteps=[0,1.5,3,5,8,12,18,26,36,50,68,88]
  const canalSteps=[0,1.5,3,5,8,12,18,26,34]
  // One ribbon along an axis-aligned shore line: `across` maps a distance
  // out from the edge to [x,z], `along` walks the other axis.
  const apron=(from:number,to:number,steps:number[],across:(d:number,a:number)=>[number,number])=>{
    for(let a=from;a<to;a+=8){
      const a1=Math.min(to,a+8)
      for(let i=0;i<steps.length-1;i++){
        const [x0,z0]=across(steps[i],a),[x1,z1]=across(steps[i+1],a)
        const [x0b,z0b]=across(steps[i],a1),[x1b,z1b]=across(steps[i+1],a1)
        const y00=apronY(x0,z0),y01=apronY(x0b,z0b),y10=apronY(x1,z1),y11=apronY(x1b,z1b)
        const col=Math.min(y00,y01,y10,y11)<SEA+.22?0x77705f:0xb3aa9c
        // Keep the ribbon's face up whichever way the shore line runs.
        const flip=(z1-z0)*(x0b-x0)-(x1-x0)*(z0b-z0)<0
        if(flip)edge.quad([x0,y00,z0],[x0b,y01,z0b],[x1b,y11,z1b],[x1,y10,z1],col,x0/1.15,-z0/1.15,x1/1.15,-z1/1.15)
        else edge.quad([x0,y00,z0],[x1,y10,z1],[x1b,y11,z1b],[x0b,y01,z0b],col,x0/1.15,-z0/1.15,x1/1.15,-z1/1.15)
      }
    }
  }
  apron(NORTH_SHORE-88,SOUTH_SHORE+88,seaSteps,(d,a)=>[EAST_SHORE+d,a])
  apron(-167,EAST_SHORE,seaSteps,(d,a)=>[a,NORTH_SHORE-d])
  apron(-167,EAST_SHORE,seaSteps,(d,a)=>[a,SOUTH_SHORE+d])
  apron(NORTH_SHORE-40,SOUTH_SHORE+40,canalSteps,(d,a)=>[CHANNEL_W+d,a])
  apron(NORTH_SHORE-40,SOUTH_SHORE+40,canalSteps,(d,a)=>[CHANNEL_E-d,a])
  let last=n
  for(const j of BRIDGES) {
    const z=STS[j]
    const rails=new Batch(materials.solid)
    slab(AVES[EAST-1]+HALF,last,CHANNEL_W,z-HALF,CURB,true,'e')
    slab(CHANNEL_E,last,AVES[EAST]-HALF,z-HALF,CURB,true,'w')
    last=z+HALF
    // Deck and guardrails step with the grade between the two banks.
    for(let sx=CHANNEL_W-3;sx<CHANNEL_E+3;sx+=8){
      const cx=sx+4,dy=terrainHeight(cx,z)
      edge.box(cx,dy-.42,z,8.2,.83,HALF*2+4,0xb8b3a6)
      for(const dir of [-1,1]) {
        const rz=z+dir*(HALF+1.4)
        edge.box(cx,dy,z+dir*(HALF+1),8.2,CURB*2,2,0xece1d7)
        edge.box(cx,dy+.3,rz,8.2,.45,.5,0xece2d6)
        rails.box(cx,dy+.97,rz,8.2,.1,.12,0x45606a)
        rails.box(cx,dy+1.21,rz,8.2,.12,.15,0x3a5255)
      }
    }
    for(const dir of [-1,1]) {
      const rz=z+dir*(HALF+1.4)
      for(let rx=CHANNEL_W-3;rx<CHANNEL_E+3;rx+=3.8)rails.box(rx,terrainHeight(rx,z)+.84,rz,.12,.8,.12,0x374858)
    }
    rails.finish(root,{cast:false,name:'Guardrails'})
  }
  slab(AVES[EAST-1]+HALF,last,CHANNEL_W,s,CURB,true,'e')
  slab(CHANNEL_E,last,AVES[EAST]-HALF,s,CURB,true,'w')
  const rng=new Random(357515)
  const yellow=0xf7bd32,white=0xf4f1e8
  // Markings are slightly above the tarmac, with polygon offset for long
  // sightlines. Every stripe is a short quad whose corners sit on the
  // heightfield, so paint climbs with the street instead of hovering over
  // the downhill end and sinking into the uphill one.
  for(const r of city.roads.roads) {
    const key=floor(r.x/128)*256+floor(r.z/128)
    if(!tiles.has(key))tiles.set(key,{markings:new Batch(materials.lines),signs:new Batch(materials.solid)})
    const {markings,signs}=tiles.get(key)!
    const L=r.len
    const q=L*.5
    const diag=r.a.x!==r.b.x&&r.a.z!==r.b.z
    const fx=sin(r.h),fz=-cos(r.h),rx=cos(r.h),rz=sin(r.h)
    const pt=(lat:number,along:number,yOff:number):[number,number,number]=>{
      const x=r.x+fx*along+rx*lat,z=r.z+fz*along+rz*lat
      const park=diag&&city.parks.some(b=>abs(x-b.x)<=b.w*.5&&abs(z-b.z)<=b.d*.5)
      return [x,terrainHeight(x,z)+(park?CURB+.03:0)+yOff,z]
    }
    const quad=(b:Batch,lat0:number,lat1:number,al0:number,al1:number,yOff:number,color:number,rep=2.7)=>{
      b.quad(pt(lat0,al0,yOff),pt(lat1,al0,yOff),pt(lat1,al1,yOff),pt(lat0,al1,yOff),
        color,lat0/rep,al0/rep,lat1/rep,al1/rep)
    }
    const run=(b:Batch,latC:number,width:number,from:number,to:number,yOff:number,color:number,rep=2.7)=>{
      for(let a=from;a<to-1;a+=16)quad(b,latC-width/2,latC+width/2,a,Math.min(a+16,to),yOff,color,rep)
    }
    const l=q-(r.a.signal?crossing.bar+.55:9)
    const t=q-(r.b.signal?crossing.bar+.55:9)
    // Downtown cycle lanes ride the Canyon District streets.
    const bike=!r.bridge&&r.x>CHANNEL_W&&r.x<896&&r.z>-340&&r.z<390
    for(const dir of [-1,1]) {
      run(markings,dir*.167,.129,-l,t,.004,yellow)
      for(let al=t-1;al>-l+2;al-=8.7) {
        quad(markings,dir*4.78-.056,dir*4.78+.056,al-1.12,al+1.12,.004,white,2.64)
        if(r.vertical || r.bridge || diag)quad(signs,dir*.27-.0525,dir*.27+.0525,al-.0625,al+.0625,.017,0xefaf2b)
      }
      const node=dir===-1?r.b:r.a
      // Zebra crossings at every junction mouth, signalised or not.
      const crossAl=-dir*(q-crossing.center)
      for(let k=0;k<14;k++){
        const lat=k*1.05-6.825
        quad(markings,lat-.295,lat+.295,crossAl-crossing.width/2,crossAl+crossing.width/2,.005,white,2.38)
      }
      if(node.signal || node.roads.length===3){
        const barAl=-dir*(q-(node.signal?crossing.bar:9)),thick=node.signal?crossing.thickness:.35
        quad(markings,-dir*3.68-3.415,-dir*3.68+3.415,barAl-thick/2,barAl+thick/2,.006,white,2.38)
      }
      if(bike)run(markings,dir*6.25,1.4,-q+HALF+2,q-HALF-2,.0065,0x1e7d46)
      if(!r.bridge) {
        run(markings,dir*7.8,.22,-q+HALF,q-HALF,.005,0x5c5552,1.6)
        const tickAl=-dir*(q-10.7)
        quad(markings,dir*7.12-.85,dir*7.12+.85,tickAl-.0475,tickAl+.0475,.005,0xd1cabb,2.4)
        for(let k=0;k<2;k++) {
          const al=k===0?-(q-16):q-16
          const [wx,wy,wz]=pt(dir*7.63,al,0)
          signs.frame(wx,wy,wz,-r.h)
          signs.plane(0,.011,0,.54,.95,0x322e2d)
          for(let tt=0;tt<7;tt++)signs.plane(0,.014,(tt-3)*.131,.46,.043,0x615d58)
        }
        signs.frame()
      }
    }
    if(!r.bridge) {
      const dz=rng.range(-q+17,q-17)
      const x=rng.pick([-1.1,1.06,3.92,-4.05])
      const [wx,wy,wz]=pt(x,-dz,0)
      signs.frame(wx,wy,wz,-r.h)
      signs.tube([0,.004,0],[0,.016,0],.359,0x383838,10)
      signs.tube([0,.016,0],[0,.02,0],.324,0x53504e,10)
      for(let i=-2;i<3;i++)signs.plane(0,.021,i*.09,.41,.023,0x393938)
      signs.frame()
      // Potholes sit in the wheel paths: dark crater disc, darker centre,
      // sometimes a rectangular tar patch beside the repair.
      if(rng.chance(.55)) {
        const pz=rng.range(-q+18,q-18), lat=rng.pick([-3.92,-1.1,1.06,3.92]), rad=rng.range(.26,.55)
        const [px,py,pzz]=pt(lat,-pz,0)
        signs.frame(px,py,pzz,-r.h)
        signs.tube([0,.003,0],[0,.009,0],rad,0x24262a,14)
        signs.tube([0,.008,0],[0,.013,0],rad*.62,0x141519,12)
        if(rng.chance(.5)) signs.plane(0,.004,rng.range(-2.4,2.4),rng.range(1.2,2.2),rng.range(2,4.2),0x2b2e33,1.6)
        signs.frame()
      }
    }
  }
  for (const j of [3,6,9]) {
    const z=STS[j]
    for (const dir of [-1,1]) {
      const x=j===6?-27:-20
      citySigns.box(x,.19,z+dir*.12,4,.08,.15,0xc9ba99)
    }
  }
  asphalt.finish(root,{cast:false,name:'Asphalt'})!.geometry.setAttribute('strip',new T.Float32BufferAttribute(strip,3))
  sidewalk.finish(root,{cast:false,name:'Sidewalks'})
  edge.finish(root,{cast:false,name:'Kerbs'})
  grass.finish(root,{cast:false,name:'Grass'})
  sand.finish(root,{cast:false,name:'Beach'})
  citySigns.finish(root,{cast:false,name:'Path markings'})
  // Litter gathers wherever the kerb collects it: paper scraps and leaf
  // drifts in the gutter, crushed cans and bottles on road and pavement
  // alike. One static batch the whole city shares, seeded once.
  const litter=new Batch(materials.solid)
  const lrng=new Random(90210)
  let littered=0
  for(const r of city.roads.roads){
    if(r.bridge)continue
    const half=r.len*.5
    for(let s=-half+HALF+3;s<half-HALF-3&&littered<6500;s+=lrng.range(2.5,6)){
      if(lrng.chance(.5))continue
      const side=lrng.chance(.5)?-1:1
      const onWalk=lrng.chance(.42)
      const lat=side*(onWalk?HALF+lrng.range(1.1,2.6):HALF-lrng.range(.15,1.1))
      const fx=sin(r.h),fz=-cos(r.h),rx=cos(r.h),rz=sin(r.h)
      const wx=r.x+s*fx+lat*rx
      const wz=r.z+s*fz+lat*rz
      const y=terrainHeight(wx,wz)+(onWalk?CURB+.012:.01)
      const kind=lrng.next()
      if(kind<.55){
        litter.plane(wx,y+lrng.range(0,.004),wz,lrng.range(.14,.34),lrng.range(.1,.26),
          lrng.pick([0xe8e2d2,0xd8d2c2,0xf2ecdc,0xb9b2a0,0x9fb4ad]))
      }else if(kind<.78){
        const a=lrng.range(0,TAU),dx=Math.cos(a)*.06,dz=Math.sin(a)*.06
        litter.tube([wx-dx,y+.03,wz-dz],[wx+dx,y+.03,wz+dz],.033,
          lrng.pick([0xc8ccd0,0xc23b2a,0x2a6db0,0x3f8f5f]),8)
      }else if(kind<.9){
        const a=lrng.range(0,TAU),dx=Math.cos(a)*.11,dz=Math.sin(a)*.11
        litter.tube([wx-dx,y+.035,wz-dz],[wx+dx,y+.035,wz+dz],.032,
          lrng.pick([0x3f7d4a,0x7a5a34,0x9db8bd]),8)
      }else{
        litter.plane(wx,y,wz,lrng.range(.3,.5),lrng.range(.22,.4),
          lrng.pick([0xa88a5c,0x8a9a5a,0xb59a68]))
      }
      littered++
    }
  }
  litter.finish(root,{cast:false,name:'Litter'})
  // Bedding left at the rest spots: bedrolls and bags against shop walls,
  // a bundle beside the bench someone sleeps on. Static, shared batch.
  const bedding=new Batch(materials.solid)
  const brng=new Random(5150)
  const cloth=[0x707a5e,0x8a7a63,0x5e6a72,0x7d5a4a,0x6e6258]
  for(const s of restSpots(city)){
    const fx=Math.sin(s.h),fz=-Math.cos(s.h),px=-fz,pz=fx
    const base=terrainHeight(s.x,s.z)+CURB
    if(s.mode==='bench'){
      bedding.box(s.x+px*.95,base+.14,s.z+pz*.95,.44,.28,.3,brng.pick(cloth))
      bedding.box(s.x+px*.95,base+.32,s.z+pz*.95,.3,.09,.22,brng.pick(cloth))
      continue
    }
    const along=s.mode==='lie'
    const dx=along?fx:px,dz=along?fz:pz
    const cx=s.x-fx*.28,cz=s.z-fz*.28
    const col=brng.pick(cloth)
    bedding.tube([cx-dx*.85,base+.115,cz-dz*.85],[cx+dx*.85,base+.115,cz+dz*.85],.128,col,10)
    bedding.tube([cx+dx*.62,base+.17,cz+dz*.62],[cx+dx*1.05,base+.17,cz+dz*1.05],.095,brng.pick(cloth),8)
    bedding.box(cx-dx*1.15+px*.2,base+.16,cz-dz*1.15+pz*.2,.42,.32,.3,brng.pick(cloth))
    bedding.plane(cx+fx*.3,base+.16,cz+fz*.3,.7,.5,brng.pick(cloth))
  }
  bedding.finish(root,{cast:false,name:'Bedding'})
  makeFootbridge(root,materials)
  for(const {markings,signs} of tiles.values()){
    markings.finish(root,{cast:false,name:'Road paint'})
    signs.finish(root,{cast:false,name:'Infrastructure'})
  }
  weathered.finish(root)
  planks.finish(root)
  makeCourt(root,materials,track)
  root.children.forEach(child=>{
    if(!(child instanceof T.Mesh))return
    child.geometry.computeBoundingSphere()
    child.renderOrder=child.name==='Asphalt'?13:child.name==='Sidewalks'?11:child.name==='Kerbs'?12:9
  })
  return root
}
