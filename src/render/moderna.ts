import {cos,sin,TAU} from '../core/math'
import type {Batch,Tint} from './mesh'
import {accent,bezel,optic} from './vehicle-shape'
import type {Sections,Shape} from './vehicle-shape'

type Face=Pick<Sections,'body'|'trim'|'metal'|'lights'|'tail'>
const black=0x101319,slate=0x3d444c,steel=0x6a717a,cream=0xfff4da
const frost=0xeaf1f7,ruby=0xc0101e,ember=0xf23a2a,dark=0x0b0d11

// Flat lens helper shared with the traffic meshes.
function lens(b:Batch,x:number,y:number,z:number,w:number,h:number,color:Tint,tilt=0){
  bezel(b,x,y,z,w,h,Math.min(w,h)*.34,color,.016,tilt,undefined,Math.min(w,h)*.22)
}
// A flat circular glint on the face of a housing.
function disc(b:Batch,x:number,y:number,z:number,r:number,color:Tint,n=14){
  const first=b.vertex(x,y,z,0,0,1,color)
  for(let j=0;j<n;j++){
    const a=TAU*j/n
    b.vertex(x+cos(a)*r,y+sin(a)*r,z,0,0,1,color)
    b.idx.push(first,first+1+j,first+1+(j+1)%n)
  }
}

// The shared 2020s face: closed-off noses on the battery cars, slim signature
// bars instead of stacked lamp buckets, and one continuous light strip across
// the tail. Grouped by body class so each silhouette gets its own date cues.
export function moderna(q:Face,s:Shape,rear:boolean,tier=0){
  const {trim,metal,lights,tail}=q
  const {W,H,kind,ev,sport,big}=s
  const sleek=kind==='evsedan'||kind==='luxsuv'||kind==='wagon'
  const rounded=kind==='evsuv'||kind==='evcompact'||kind==='turbohatch'
  const tough=kind==='evtruck'||kind==='van'
  const exotic=kind==='supercar'||kind==='gtcoupe'
  if(rear){
    const y=s.tail
    const strip=sport?y+.072:big?y+.086:y+.06
    const w=W-.118
    // Full-width light bar: a dark housing with a continuous red lens and a
    // brighter inner filament. This single element reads as "current" from
    // across the street, which is why nearly every 2020s tail carries one.
    if(tier>1){
      trim.panel(0,strip,.014,2*w,.072,black)
      tail.panel(0,strip,.024,2*w-.1,.046,ruby)
      for(const d of [-1,1])tail.panel(d*(W-.24),y+.01,.028,.19,.15,ember)
      return
    }
    bezel(trim,0,strip,.016,2*w+.045,sport?.07:.094,.03,0x171016,.05)
    bezel(tail,0,strip,sport?.03:.034,2*w-.04,sport?.034:.05,.014,ruby,.018,0,undefined,.014)
    accent(tail,0,strip+.004,sport?.036:.04,2*w-.24,sport?.014:.02,ember)
    // Drooping outboard hooks — the bar bends down around each corner.
    for(const d of [-1,1]){
      const x=d*(w-.012)
      bezel(tail,x+d*.03,strip-.028,.03,.088,.072,.016,ruby,.014,d*.24)
      if(tier)continue
      // Corner cluster below the bar: a vertical blade on the tall bodies,
      // a shallow pocket with a reflector on the saloons.
      if(tough){
        bezel(trim,x,y+.27,.02,.13,.4,.034,black,.05)
        bezel(tail,x,y+.27,.044,.1,.35,.02,ruby,.016)
        for(const k of [-1,0,1])accent(tail,x,y+.27+k*.11,.048,.076,.026,ember)
        accent(metal,x,y+.1,.05,.09,.016,cream)
      }else if(exotic){
        // Mesh-covered cooling mouth where the engine sits behind the glass.
        bezel(trim,0,y-.02,.02,1.16,.19,.05,0x0d0f13,.06)
        for(let i=-6;i<=6;i++)accent(trim,i*.09,y-.02,.052,.014,.17,slate)
        for(let j=-1;j<=1;j++)accent(trim,0,y-.02+j*.06,.054,1.1,.012,0x23262b)
        for(const dd of [-1,1]){
          bezel(tail,dd*.52,y+.02,.046,.3,.05,.018,ruby,.02,dd*.05)
          accent(tail,dd*.52,y+.02,.05,.26,.02,ember,dd*.05)
        }
      }else{
        bezel(trim,x,y+.055,.018,.3,.11,.03,black,.045)
        lens(tail,x,y+.055,.036,.26,.075,ruby)
        accent(tail,x,y+.02,.04,.22,.016,ember)
        accent(metal,x-d*.07,y+.095,.038,.1,.012,cream)
      }
    }
    if(!tier){
      // Satin diffuser strip tying the valance together.
      accent(metal,0,y-.105,.02,2*w-.34,.014,0x33383f)
      for(let i=-3;i<=3;i++)accent(trim,i*((w-.2)/3),y-.105,.024,.012,.05,slate)
    }
    return
  }
  const y=H-.222
  if(tier>1){
    for(const d of [-1,1])lights.panel(d*(W-.31),y,.04,.3,.11,frost)
    trim.panel(0,y-.12,.03,.8,.1,black)
    return
  }
  // The nose. Battery cars carry a closed clamshell with only a thin lower
  // intake; combustion bodies keep a shallow dark slot.
  if(ev){
    bezel(trim,0,y-.135,.04,.9,.085,.026,black,.04)
    if(!tier)for(let i=-2;i<=2;i++)accent(metal,i*.17,y-.135,.045,.13,.012,slate)
  }else if(exotic){
    // Wide, low splitter mouth with canards at each corner.
    bezel(trim,0,y-.115,.03,1.24,.15,.05,0x0d0f13,.06)
    for(let i=-7;i<=7;i++)accent(trim,i*.082,y-.115,.05,.012,.13,slate)
    for(const d of [-1,1]){
      bezel(trim,d*(W-.16),y-.02,.02,.19,.045,.014,black,.03,d*.3)
      bezel(trim,d*(W-.14),y-.09,.02,.16,.04,.014,black,.03,d*.24)
    }
  }else{
    bezel(metal,0,y-.03,.034,.88,sport?.16:.2,.04,0x1b1e23,.05)
    bezel(trim,0,y-.03,.04,.84,.16,.026,dark,.016)
    for(let i=-1;i<=1;i++)accent(metal,i*.24,y-.03,.045,.16,.014,slate)
    if(!tier)accent(metal,0,y-.135,.045,.7,.012,0x565d66)
  }
  // The full-width bright bar is an electric-vehicle signature. Combustion
  // noses keep a satin brow so they do not all read as closed-off EVs.
  if(ev||tough){
    const barY=y+.055
    bezel(metal,0,barY,.03,2*(W-.13),.042,.012,0x171a1f,.02)
    accent(lights,0,barY,.036,2*(W-.17),.016,frost)
  }else if(!tier){
    // Slim satin brow linking the lamp tops without crossing the lenses.
    accent(metal,0,y+.082,.022,2*(W-(big?.25:.3)),.014,0x262b32)
  }
  const wideLamp=big&&!sport
  for(const d of [-1,1]){
    const x=d*(W-(wideLamp?.33:.37))
    if(exotic){
      // Slim swept blade set high on the fender shoulder.
      bezel(trim,x,y+.01,.024,.34,.075,.026,black,.04,d*.12)
      lens(lights,x,y+.012,.04,.3,.05,0xdfe8f0,d*.12)
      accent(lights,x,y-.014,.042,.26,.012,frost,d*.12)
      continue
    }
    if(tier){
      trim.panel(x,y,.02,.32,.14,black)
      lights.panel(x,y,.04,.28,.1,frost)
      continue
    }
    // A swept, angular housing with one projector inboard, a broad reflector
    // blade and a thin daytime strip along the top edge: the cluster modern
    // LED headlamps collapse to at any distance.
    const wl=wideLamp?.40:tough?.32:.34,hl=tough?.18:.148
    const tilt=d*(tough?.05:.062)
    bezel(trim,x,y+.002,.022,wl+.036,hl+.032,.04,0x11151b,.05,tilt)
    bezel(metal,x,y+.002,.03,wl,hl,.02,0x333b45,.017,tilt)
    lens(lights,x,y+.002,.043,wl-.1,hl-.07,0xaebfd0,tilt)
    if(rounded){
      optic(lights,x-d*.05,y+.004,.054,.052,cream,18)
      optic(lights,x-d*.05,y+.004,.058,.038,frost,18,.034,.011)
      optic(lights,x-d*.05,y+.004,.06,.022,0xfff9ee,12)
    }else{
      disc(lights,x-d*wl*.22,y+.002,.052,hl*.24,0xfff9ee,14)
    }
    // Daytime running blade hugging the upper lip, with a shorter lower tick.
    accent(lights,x+d*.018,y+hl*.36,.052,wl-.1,.016,frost,tilt)
    accent(lights,x+d*wl*.24,y-hl*.35,.05,wl*.3,.011,cream,tilt)
    if(tough)accent(metal,x,y+hl*.5,.036,wl*.72,.015,steel)
  }
  if(!tier&&!exotic){
    // Sculpted lower side intakes flanking the plate area, angled inward.
    for(const d of [-1,1]){
      const x=d*(W-(wideLamp?.46:.445)),iy=y-(wideLamp?.175:.178)
      bezel(trim,x,iy,.03,wideLamp?.27:.235,wideLamp?.092:.068,.03,black,.042,d*.2)
      accent(metal,x,iy-.007,.038,wideLamp?.21:.178,.012,slate,d*.2)
    }
  }
  if(!tier&&!ev&&!exotic){
    // Small satin badge recessed into the upper grille.
    bezel(metal,0,y+.062,.043,.135,.036,.012,0x7b848e,.012)
  }
  if(!tier&&ev){
    // Camera-service slash where a grille badge used to sit.
    bezel(trim,0,y+.01,.04,.09,.05,.016,0x232830,.02)
  }
}
