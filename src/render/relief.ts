import * as T from 'three'

// Bake a tangent-space normal map from a loaded photograph's luminance so flat
// Lambert facades catch the sun. 256px is enough: the effect lives in the
// gradient, and mip-filtering hides the bake resolution at grazing angles.
export function reliefNormal(src:T.Texture,strength:number):T.DataTexture|null{
  const img=src.image as HTMLImageElement|HTMLCanvasElement|null
  if(!img||!(img as HTMLImageElement).width)return null
  const w=256,h=256
  const c=document.createElement('canvas')
  c.width=w;c.height=h
  const ctx=c.getContext('2d',{willReadFrequently:true})
  if(!ctx)return null
  ctx.drawImage(img as CanvasImageSource,0,0,w,h)
  const px=ctx.getImageData(0,0,w,h).data
  const lum=new Float32Array(w*h)
  for(let i=0;i<w*h;i++){
    const o=i*4
    lum[i]=(px[o]*.299+px[o+1]*.587+px[o+2]*.114)/255
  }
  const data=new Uint8Array(w*h*4)
  const at=(x:number,y:number)=>lum[((y+h)%h)*w+((x+w)%w)]
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const tl=at(x-1,y-1),t=at(x,y-1),tr=at(x+1,y-1)
    const l=at(x-1,y),r=at(x+1,y)
    const bl=at(x-1,y+1),b=at(x,y+1),br=at(x+1,y+1)
    const dx=(tr+2*r+br)-(tl+2*l+bl)
    const dy=(bl+2*b+br)-(tl+2*t+tr)
    const nx=-dx*strength,ny=-dy*strength
    const inv=1/Math.sqrt(nx*nx+ny*ny+1)
    const o=(y*w+x)*4
    data[o]=(nx*inv*.5+.5)*255
    data[o+1]=(ny*inv*.5+.5)*255
    data[o+2]=(inv*.5+.5)*255
    data[o+3]=255
  }
  const tex=new T.DataTexture(data,w,h,T.RGBAFormat)
  tex.wrapS=tex.wrapT=T.RepeatWrapping
  tex.generateMipmaps=true
  tex.minFilter=T.LinearMipmapLinearFilter
  tex.magFilter=T.LinearFilter
  tex.needsUpdate=true
  return tex
}
