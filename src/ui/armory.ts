import {equipment} from '../sim/action/loadout'
import type {Item} from '../sim/action/loadout'
import {tops} from '../sim/outfit'
import {clamp,cos,mod,PI,sign,sin} from '../core/math'
import type {Controls} from '../core/input'
import {bindings} from '../core/bindings'
import type {Game} from '../sim/game'
import {weaponIcon} from './equipment'

// Original silhouettes for the wardrobe cards, same view box discipline as
// the weapon art: the selector stays still while the picture changes.
const hanger='<svg viewBox="0 0 56 32" aria-hidden="true"><path d="M28 5.4a3.4 3.4 0 1 1 3.1 4.7c-.9.3-1.5.9-1.5 1.8v.6l15 9.6c1.5.9.9 3.3-1 3.3H12.4c-1.9 0-2.5-2.4-1-3.3l15-9.6v-.6c0-1.3 1-2.4 2.3-2.7a3.5 3.5 0 0 0 .6-1.3zM8 29.5h40" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const shades='<svg viewBox="0 0 56 32" aria-hidden="true"><path d="M6 11.5h16.5l2 3.5c2.4 4.8 4.8 6.5 7.5 6.5s5.1-1.7 7.5-6.5l2-3.5H50v3.5l-2.6 1.2c-1.6 5.7-4.6 8.8-8.9 8.8-3.5 0-5.6-1.6-6.5-4.2-.9 2.6-3 4.2-6.5 4.2-4.3 0-7.3-3.1-8.9-8.8L6 15zM12 14h6M38 14h6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
// A filled fist pictogram for the hands slot, drawn to sit at the same size
// as the weapon silhouettes around it.
const fist='<svg viewBox="0 0 56 32" aria-hidden="true"><path d="M13 27c-1.8 0-3-1-3-2.8V12.5C10 10.2 11.6 8.5 13.7 8.5c1.9 0 3.3 1.4 3.3 3.2V7.2c0-2 1.5-3.5 3.4-3.5s3.4 1.5 3.4 3.5v-.4c0-2 1.5-3.5 3.4-3.5s3.4 1.5 3.4 3.5v.5c0-2 1.5-3.5 3.3-3.5 1.9 0 3.3 1.5 3.3 3.4v3.4c1.8-1.1 4-.6 4.7 1.3.6 1.7-.3 3.6-1.9 5l-1.7 7.4c-.4 1.7-1.9 2.7-3.7 2.7H13z" fill="#d99c72" stroke="#241207" stroke-width="1.1" stroke-linejoin="round"/><path d="M20.5 13v6M27.3 12.5v6M33.8 12.8v5.4" stroke="#241207" stroke-width="1" stroke-linecap="round" fill="none" opacity=".55"/></svg>'

type Entry={
  icon:string,name:string,kind:string,
  /** Bottom strip text (ammo pair, ON/OFF), null when the slot has none. */
  strip():string|null,on():boolean,pick():void,
}
type Tab='WEAPONS'|'ITEMS'
const SLOTS=8
/** Ring angle for a slot: slot 0 at twelve o'clock, running clockwise. */
const ringAngle=(i:number)=>-PI/2+i*PI/SLOTS*2
/** Clockwise ring order for the weapons tab, equipment indices into loadout:
 * sidearm top, second sidearm empty, hands right, throwable lower-right,
 * longarm bottom, longarm lower-left, explosives left, melee empty. */
const weaponRing:(number|'fists'|null)[]=[0,null,'fists',4,2,1,3,null]
const weaponKind:Record<string,string>={revolver:'SIDEARM',shotgun:'LONGARM',rifle:'LONGARM',rpg:'EXPLOSIVES',molotov:'THROWABLE'}
const centerLabel=(e:Entry)=>e.name.toUpperCase()

export class Armory {
  private root=document.createElement('div')
  private wheel=document.createElement('div')
  private spokes=document.createElementNS('http://www.w3.org/2000/svg','svg')
  private cards=document.createElement('div')
  private chip=document.createElement('kbd')
  private cat=document.createElement('small')
  private name=document.createElement('b')
  private keys=document.createElement('kbd')
  private tabB:Record<Tab,HTMLElement>
  private tab:Tab='WEAPONS'
  private sel=0
  private open=false
  private built:''|Tab=''
  private entries:(Entry|null)[]=[]
  constructor(private g:Game,private controls:Controls,private save:()=>void){
    const r=this.root
    r.id='armory'
    r.hidden=true
    r.setAttribute('aria-label','Quick wheel')
    const blur=document.createElement('div')
    blur.className='armBlur'
    const header=document.createElement('header')
    header.className='armTabs'
    this.chip.className='armChip'
    this.chip.textContent='TAB'
    this.tabB={
      WEAPONS:this.tabButton('WEAPONS','Weapons'),
      ITEMS:this.tabButton('ITEMS','Items'),
    }
    const tabs=document.createElement('nav')
    tabs.className='armTabRow'
    tabs.append(this.tabB.WEAPONS,this.tabB.ITEMS)
    header.append(this.chip,tabs)
    this.wheel.className='armWheel'
    this.spokes.id='armorySpokes'
    this.spokes.setAttribute('viewBox','-320 -320 640 640')
    this.spokes.setAttribute('aria-hidden','true')
    this.cards.className='armoryCards'
    const core=document.createElement('div')
    core.className='armoryCore'
    core.append(this.name,this.cat)
    this.wheel.append(this.spokes,this.cards,core)
    this.keys.className='armKeys'
    r.append(blur,header,this.wheel,this.keys)
    document.getElementById('interface')!.append(r)
    // Pointing at a ring direction selects the slot under the hand, the same
    // read the right stick gets on a pad.
    this.wheel.addEventListener('pointermove',e=>{
      if(!this.open)return
      const b=this.wheel.getBoundingClientRect()
      const dx=e.clientX-(b.left+b.width/2),dy=e.clientY-(b.top+b.height/2)
      if(dx*dx+dy*dy<(b.width*.07)**2)return
      this.face(Math.atan2(dy,dx)+PI/2)
    })
  }
  private tabButton(id:Tab,label:string){
    const b=document.createElement('button')
    b.type='button'
    const s=document.createElement('span')
    s.textContent=label
    b.append(s)
    b.onclick=()=>this.setTab(id)
    return b
  }
  get showing(){return this.open}
  private list(tab:Tab):(Entry|null)[] {
    const g=this.g,kit=g.combat.kit
    const ring:(Entry|null)[]=Array(SLOTS).fill(null)
    if(tab==='WEAPONS'){
      weaponRing.forEach((w,i)=>{
        if(w==='fists')ring[i]={
          icon:fist,name:'Unarmed',kind:'SIDEARM',strip:()=>null,on:()=>kit.holstered,
          pick:()=>{kit.holstered=true;g.cue('latch');this.hide()},
        }
        else if(w!==null){
          const e=equipment[w]
          ring[i]={
            icon:weaponIcon(e.id as Item),name:e.name,kind:weaponKind[e.id]??'WEAPON',
            strip:()=>kit.amount(w)+' '+e.capacity,on:()=>kit.slot===w&&!kit.holstered,
            pick:()=>{kit.slot=w;kit.holstered=false;kit.reveal=1.64;g.cue('equip');this.hide()},
          }
        }
      })
      return ring
    }
    // Items ring: face wrap on top, outfits around the rest, like the
    // reference wheel's mask at twelve and hanger at lower right.
    ring[0]={
      icon:shades,name:'Sunglasses',kind:'EYEWEAR',strip:()=>g.shadesOn?'ON':'OFF',on:()=>g.shadesOn,
      pick:()=>{g.shadesOn=!g.shadesOn;g.cue('latch');this.hide()},
    }
    tops.forEach((t,i)=>{
      ring[(i+1)%SLOTS]={
        icon:hanger,name:t.name,kind:'OUTFIT',strip:()=>g.outfit.top===t.id?'ON':'OFF',on:()=>g.outfit.top===t.id,
        pick:()=>{g.outfit={...g.outfit,top:t.id};g.cue('equip');g.say('Wardrobe change',t.name,1.6);this.save();this.hide()},
      }
    })
    return ring
  }
  private setTab(tab:Tab){
    if(this.tab===tab)return
    this.tab=tab
    this.sel=tab==='ITEMS'?0:this.currentSlot()
    this.build()
    this.redraw()
  }
  private cycleTab(){
    this.setTab(this.tab==='WEAPONS'?'ITEMS':'WEAPONS')
  }
  private currentSlot(){
    const kit=this.g.combat.kit
    if(kit.holstered)return weaponRing.indexOf('fists')
    const at=weaponRing.indexOf(kit.slot)
    return at>=0?at:0
  }
  private build(){
    this.entries=this.list(this.tab)
    this.cards.replaceChildren(...this.entries.map((e,i)=>{
      const rad=ringAngle(i)
      const el=document.createElement(e?'button':'span')
      el.className='armCard'+(e?'':' empty')
      el.style.left=(50+38.5*cos(rad))+'%'
      el.style.top=(50+38.5*sin(rad))+'%'
      if(e){
        el.innerHTML='<span class="icon">'+e.icon+'</span><em></em>'+(this.tab==='ITEMS'?'<i class="tick">✓</i>':'')
        const b=el as HTMLElement
        b.onclick=()=>this.pick(i)
        b.onpointerenter=()=>{this.sel=i;this.redraw()}
      }else el.textContent='+'
      return el
    }))
    let lines=''
    for(let i=0;i<SLOTS;i++){
      const rad=ringAngle(i)
      lines+='<line x1="0" y1="0" x2="'+(168*cos(rad)).toFixed(1)+'" y2="'+(168*sin(rad)).toFixed(1)+'"/>'
    }
    this.spokes.innerHTML=lines
    this.built=this.tab
  }
  show(){
    if(this.open)return
    this.open=true
    this.controls.weaponWheel=true
    this.controls.wheel=0
    this.root.hidden=false
    this.root.classList.toggle('pad',this.controls.gamepad)
    this.sel=this.tab==='WEAPONS'?this.currentSlot():0
    this.build()
    this.redraw()
  }
  hide(){
    if(!this.open)return
    this.open=false
    this.controls.weaponWheel=false
    this.controls.wheel=0
    this.root.hidden=true
  }
  /** Next filled slot clockwise (d>0) or back, wrapping around the ring. */
  private step(d:number){
    let i=this.sel
    for(let k=0;k<SLOTS;k++){
      i=mod(i+sign(d),SLOTS)
      if(this.entries[i]){this.sel=i;break}
    }
    this.redraw()
  }
  /** Select the filled slot nearest a ring angle (0 = top, clockwise). */
  private face(angle:number){
    const i=mod(Math.round(angle/(PI/4)),SLOTS)
    if(this.entries[i]&&i!==this.sel){this.sel=i;this.redraw()}
  }
  private pick(i:number){
    const e=this.entries[i]
    if(!e)return
    e.pick()
  }
  private redraw(){
    if(!this.open)return
    if(this.built!==this.tab)this.build()
    this.chip.textContent=this.controls.gamepad?'R1':'TAB'
    for(const [id,b] of [this.tabB.WEAPONS,this.tabB.ITEMS].entries())
      b.classList.toggle('on',(id?'ITEMS':'WEAPONS')===this.tab)
    for(const [i,card] of [...this.cards.children].entries()){
      const e=this.entries[i]
      card.classList.toggle('sel',i===this.sel)
      card.classList.toggle('worn',!!e&&e.on())
      if(e){
        const strip=e.strip()
        const em=card.querySelector('em') as HTMLElement
        em.textContent=strip??''
        em.style.display=strip===null?'none':''
      }
    }
    const e=this.entries[clamp(this.sel,0,SLOTS-1)]
    if(e){
      this.name.textContent=centerLabel(e)
      this.cat.textContent=e.kind
    }
    this.keys.textContent=this.controls.gamepad?'R1 tabs · stick browse · A take'
      :'Scroll / Q E browse · '+bindings.label('cycleL')+' '+bindings.label('cycleR')+' tabs · '
      +bindings.label('enter')+' take · '+bindings.label('wheel')+' close'
  }
  /** True when the wheel ate the key. Runs ahead of every other street key. */
  command(k:string){
    const act=bindings.find(k)
    if(!this.open){
      // L1 leans out a car window first; the wheel only opens from it on foot.
      if(act==='wheel'||this.controls.gamepad&&k==='PadLB'&&!this.g.driving){this.show();return true}
      return false
    }
    if(act==='wheel'||k==='KeyX'||k==='Escape'||k==='PadB'||k==='KeyM'||k==='KeyP'){this.hide();return true}
    if(k==='KeyQ'||k==='KeyA'||k==='ArrowLeft'||k==='PadLeft'){this.step(-1);return true}
    if(k==='KeyE'||k==='KeyD'||k==='ArrowRight'||k==='PadRight'){this.step(1);return true}
    if(k==='KeyW'||k==='ArrowUp'){this.face(0);return true}
    if(k==='KeyS'||k==='ArrowDown'){this.face(PI);return true}
    if(act==='cycleL'||act==='cycleR'||k==='PadLB'||k==='PadRB'){this.cycleTab();return true}
    if(k==='Enter'||k==='Space'||act==='enter'||k==='PadA'){this.pick(this.sel);return true}
    return true
  }
  /** Per-frame trim: the mouse wheel browses, the right stick points, a pad
   * takeover restyles, and ammo/status strips stay live while open. */
  tick(){
    if(!this.open)return
    if(this.controls.wheel){
      this.step(sign(this.controls.wheel))
      this.controls.wheel=0
    }
    const px=this.controls.padLookX,py=this.controls.padLookY
    if(px*px+py*py>.3)this.face(Math.atan2(px,-py))
    this.root.classList.toggle('pad',this.controls.gamepad)
    this.redraw()
  }
}
