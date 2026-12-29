import * as T from 'three'
import {Random,clamp,max,min,PI,smooth,TAU} from '../core/math'

/**
 * Generated skin sheet for the articulated arms. The old wardrobe atlas gave
 * skin a flat white sample, so tone, creases and forearm hair had to live in
 * vertex colours alone. This sheet adds the fine detail a near-camera arm
 * needs: a neutral albedo that multiplies the vertex tint, strand hair with a
 * density that falls away toward the wrist and the underside of the arm,
 * finger creases keyed to the joint fractions the hand rig uses, and matching
 * normal and roughness sheets derived from the same drawing.
 *
 * UV layout, in canvas pixels of the 1024 sheet (top = elbow / knuckle):
 *   forearm + hair    x 0   .. 752   (wraps horizontally around the limb)
 *   fingers           x 776 .. 908   (crease bands at the joint fractions)
 *   palm / wrist      x 932 .. 1020  (plain skin, pores and micro-creases)
 * Every island keeps a gutter of plain skin so mip levels never bleed.
 */
export const SKIN_SIZE=1024
export const FOREARM_U=752/SKIN_SIZE
export const FINGER_U=776/SKIN_SIZE
export const FINGER_W=132/SKIN_SIZE
export const PLAIN_U=932/SKIN_SIZE
export const PLAIN_W=88/SKIN_SIZE

function makeSheet() {
  const S=SKIN_SIZE
  const c=document.createElement('canvas')
  c.width=c.height=S
  const g=c.getContext('2d')!
  const rng=new Random(817263)
  const W=752
  g.fillStyle='#f6f0e9'
  g.fillRect(0,0,S,S)

  // Soft mottling: warm pooling and lighter caps, drawn under every strand.
  const blob=(x:number,y:number,r:number,rgb:string,a:number)=>{
    const rad=g.createRadialGradient(x,y,0,x,y,r)
    rad.addColorStop(0,`rgba(${rgb},${a})`)
    rad.addColorStop(1,`rgba(${rgb},0)`)
    g.fillStyle=rad
    g.fillRect(x-r,y-r,2*r,2*r)
  }
  for(let i=0;i<130;i++){
    const x=rng.next()*W,r=rng.range(16,74)
    const rgb=rng.chance(.55)?'150,86,58':'255,238,220',a=rng.range(.018,.05)
    blob(x,rng.range(0,S),r,rgb,a)
    if(x<r)blob(x+W,rng.range(0,S),r,rgb,a)
    if(x>W-r)blob(x-W,rng.range(0,S),r,rgb,a)
  }
  for(let i=0;i<42;i++)blob(rng.range(776,S),rng.next()*S,rng.range(14,46),
    rng.chance(.5)?'150,88,60':'255,240,224',rng.range(.015,.04))

  // Wrist creases, wrapping horizontally around the limb near the hand.
  for(const yy of [986,996,1005,1013]){
    g.strokeStyle=`rgba(112,64,42,${yy===996?.15:.10})`
    g.lineWidth=1.4
    g.beginPath()
    for(let x=0;x<=W;x+=6)g.lineTo(x,yy+2.4*Math.sin(x/W*TAU*3+yy*.7)+1.2*Math.sin(x/W*TAU*7+yy))
    g.stroke()
  }

  // Forearm hair. Strands flow down the limb with a gentle swirl. The limb
  // wraps over u = 0 .. .734, which is the dorsal centre line, so density
  // peaks at both edges and thins out on the underside in the middle. The
  // pattern is periodic in x over the full 752px so the wrap seam closes.
  const around=(u:number)=>.18+.82*Math.pow(.5+.5*Math.cos(TAU*u),.85)
  const along=(v:number)=>(1-.96*smooth(.50,.975,v))*(.55+.45*smooth(0,.07,v))
  const strand=(x:number,y:number,len:number,lean:number,width:number,r:number,gg:number,b:number,a:number)=>{
    const dx=Math.sin(lean)*len,dy=Math.cos(lean)*len
    const bend=rng.range(-.32,.32)*len
    g.strokeStyle=`rgba(${r},${gg},${b},${a})`
    g.lineWidth=width
    g.lineCap='round'
    g.beginPath()
    g.moveTo(x,y)
    g.quadraticCurveTo(x+dx*.5+bend,y+dy*.5+rng.range(-3,3),x+dx,y+dy)
    g.stroke()
  }
  let drawn=0,attempts=0
  while(drawn<3000&&attempts<40000){
    attempts++
    const x=rng.next()*W,v=rng.next(),u=x/W
    if(rng.next()>around(u)*along(v))continue
    drawn++
    const fade=along(v)
    const len=rng.range(20,64)*(.44+.56*fade)
    const flow=.17*Math.sin(v*13+u*TAU*3)+.10*Math.sin(u*TAU*5-v*7)
    const lean=flow+rng.range(-.32,.32)
    const pick=rng.next(),width=rng.range(.9,1.9)
    let r=86,gg=54,b=34,a=rng.range(.30,.64)
    if(pick>.42){r=132;gg=90;b=56;a=rng.range(.26,.56)}
    if(pick>.78){r=214;gg=182;b=142;a=rng.range(.20,.46)}
    const shifts=x<46?[0,W]:x>W-46?[0,-W]:[0]
    for(const shift of shifts)strand(x+shift,v*S,len,lean,width,r,gg,b,a*(.35+.65*fade))
  }
  // A sparse layer of short pale vellus hairs even on the thinner side.
  for(let i=0;i<520;i++){
    const x=rng.next()*W,v=rng.range(.02,.93),u=x/W
    if(rng.next()>around(u)*.5+.2)continue
    strand(x,v*S,rng.range(8,19),rng.range(-.5,.5),rng.range(.6,1),236,208,172,rng.range(.10,.25))
  }

  // Pores and freckle-like speckle over the whole sheet.
  for(let i=0;i<6200;i++){
    const dark=rng.chance(.58)
    const a=dark?rng.range(.025,.075):rng.range(.03,.08)
    g.fillStyle=dark?`rgba(92,54,36,${a})`:`rgba(255,246,234,${a})`
    const s=rng.range(.9,2.2)
    g.fillRect(rng.next()*S,rng.next()*S,s,s)
  }

  // Finger strip: crease bands at the knuckle and the two hinge joints. The
  // hand rig maps ring fractions straight onto this strip, so a band at .465
  // lands on the PIP and .72 on the DIP in every pose; .055 sits on the nail
  // base fold. Canvas y = fraction * S.
  const fx=776,fw=132
  for(const [f,count,strength] of [[.055,4,.9],[.465,6,1],[.72,5,.85]] as const){
    const y=f*S
    const band=g.createLinearGradient(0,y-24,0,y+24)
    band.addColorStop(0,'rgba(120,68,44,0)')
    band.addColorStop(.5,`rgba(120,68,44,${.11*strength})`)
    band.addColorStop(1,'rgba(120,68,44,0)')
    g.fillStyle=band
    g.fillRect(fx,y-24,fw,48)
    for(let i=0;i<count;i++){
      const yy=y+(i-(count-1)/2)*4.2+rng.range(-.8,.8)
      g.strokeStyle=`rgba(82,44,26,${rng.range(.18,.36)*strength})`
      g.lineWidth=rng.range(.9,1.6)
      let x=fx+5+rng.range(0,22)
      g.beginPath()
      g.moveTo(x,yy)
      while(x<fx+fw-7){
        x=min(x+rng.range(15,32),fx+fw-6)
        g.lineTo(x,yy+rng.range(-1.9,1.9))
        if(rng.chance(.22)){
          g.stroke()
          g.beginPath()
          x=rng.range(fx+7,fx+fw-30)
          g.moveTo(x,yy+rng.range(-1.5,1.5))
        }
      }
      g.stroke()
    }
    // Small lighter roll of skin either side of the creases.
    g.strokeStyle=`rgba(255,238,218,${.17*strength})`
    g.lineWidth=1.2
    for(const d of [-1,1]){
      g.beginPath()
      g.moveTo(fx+6,y+d*(count*2.6+3))
      g.quadraticCurveTo(fx+fw*.5,y+d*(count*2.6+7),fx+fw-6,y+d*(count*2.6+3))
      g.stroke()
    }
  }
  // Fine cross-hatching around the hinges and the knuckle.
  for(let i=0;i<180;i++){
    const base=rng.pick([.055,.465,.72]),y=base*S+rng.range(-22,22)
    g.strokeStyle=`rgba(104,58,36,${rng.range(.06,.14)})`
    g.lineWidth=rng.range(.65,1.05)
    const x=rng.range(fx+7,fx+fw-7)
    g.beginPath()
    g.moveTo(x,y-rng.range(4,10))
    g.quadraticCurveTo(x+rng.range(-3,3),y,x+rng.range(-2,2),y+rng.range(4,10))
    g.stroke()
  }

  // Palm / plain strip: a faint net of micro-creases and pores.
  const px0=932,pw=88
  for(let i=0;i<190;i++){
    const x=rng.range(px0+3,px0+pw-3),y=rng.next()*S
    const len=rng.range(10,44),lean=rng.range(-.9,.9),bend=rng.range(-6,6)
    g.strokeStyle=rng.chance(.6)?`rgba(104,60,38,${rng.range(.05,.13)})`:`rgba(255,242,226,${rng.range(.05,.12)})`
    g.lineWidth=rng.range(.6,1.2)
    g.beginPath()
    g.moveTo(x,y)
    g.quadraticCurveTo(x+Math.sin(lean)*len*.5+bend,y+Math.cos(lean)*len*.5,x+Math.sin(lean)*len,y+Math.cos(lean)*len)
    g.stroke()
  }

  // Normal + roughness sheets from the luminance of the albedo: dark strands
  // and creases stand proud of the skin. The normal sheet stays at full
  // resolution so individual hairs catch the light.
  const src=g.getImageData(0,0,S,S).data
  const h=new Float32Array(S*S)
  for(let i=0;i<S*S;i++){
    const lum=(src[i*4]*.299+src[i*4+1]*.587+src[i*4+2]*.114)/255
    h[i]=max(0,.95-lum)
  }
  const normalCanvas=document.createElement('canvas')
  normalCanvas.width=normalCanvas.height=S
  const ng=normalCanvas.getContext('2d')!
  const nd=ng.createImageData(S,S)
  const roughCanvas=document.createElement('canvas')
  roughCanvas.width=roughCanvas.height=S
  const rg=roughCanvas.getContext('2d')!
  const rd=rg.createImageData(S,S)
  const K=1.25
  for(let y=0;y<S;y++)for(let x=0;x<S;x++){
    const i=y*S+x
    const dx=(h[y*S+min(S-1,x+1)]-h[y*S+max(0,x-1)])*.5
    const dy=(h[min(S-1,y+1)*S+x]-h[max(0,y-1)*S+x])*.5
    let nx=-dx*K*3,ny=dy*K*3
    const len=Math.sqrt(nx*nx+ny*ny+1)
    nx/=len;ny/=len
    const k=i*4
    nd.data[k]=Math.round((nx*.5+.5)*255)
    nd.data[k+1]=Math.round((ny*.5+.5)*255)
    nd.data[k+2]=Math.round((1/len*.5+.5)*255)
    nd.data[k+3]=255
    const lum=(src[k]*.299+src[k+1]*.587+src[k+2]*.114)/255
    const rough=clamp(.47+(1-lum)*1.15,.36,.95)
    const rv=Math.round(rough*255)
    rd.data[k]=rd.data[k+1]=rd.data[k+2]=rv
    rd.data[k+3]=255
  }
  ng.putImageData(nd,0,0)
  rg.putImageData(rd,0,0)

  const map=new T.CanvasTexture(c)
  map.colorSpace=T.SRGBColorSpace
  map.wrapS=T.RepeatWrapping
  map.wrapT=T.ClampToEdgeWrapping
  map.anisotropy=8
  map.name='skin albedo'
  const normalMap=new T.CanvasTexture(normalCanvas)
  normalMap.wrapS=normalMap.wrapT=T.ClampToEdgeWrapping
  normalMap.anisotropy=4
  normalMap.name='skin normal'
  const roughnessMap=new T.CanvasTexture(roughCanvas)
  roughnessMap.wrapS=roughnessMap.wrapT=T.ClampToEdgeWrapping
  roughnessMap.anisotropy=4
  roughnessMap.name='skin roughness'
  return {map,normalMap,roughnessMap}
}

export type SkinSheet=ReturnType<typeof makeSheet>
let cached:SkinSheet|null=null
/** One shared sheet per page; the hero and Ivo read the same three textures. */
export function skinSheet(){
  return cached??=makeSheet()
}
