/** Rebindable keyboard actions. Gamepad stays on its fixed layout; mouse aim
 * and fire stay on their buttons. Only the street keys the hands actually
 * live on are offered here, so the list stays honest at a glance. */
export type BindRow=[id:string,label:string,fallback:string,def:string]
export const bindList:BindRow[]=[
  ['gas','Accelerate / move forward','KeyW','KeyW'],
  ['brake','Brake / reverse','KeyS','KeyS'],
  ['left','Steer or step left','KeyA','KeyA'],
  ['right','Steer or step right','KeyD','KeyD'],
  ['hand','Handbrake · jump · vault','Space','Space'],
  ['sprint','Sprint','ShiftLeft','ShiftLeft'],
  ['enter','Enter, ride or exit','KeyF','KeyF'],
  ['use','Use or talk','KeyE','KeyE'],
  ['cancel','Cancel or skip','KeyX','KeyX'],
  ['aim','Aim (beside right mouse)','KeyZ','KeyZ'],
  ['fire','Fire (beside left mouse)','KeyK','KeyK'],
  ['back','Look back','KeyB','KeyB'],
  ['horn','Horn','KeyH','KeyH'],
  ['recover','Recover on road','KeyR','KeyR'],
  ['tumble','Tumble or bail','KeyG','KeyG'],
  ['leanL','Hang out the left window','KeyU','KeyU'],
  ['leanR','Hang out the right window','KeyI','KeyI'],
  ['snap','Blind snap shot','KeyY','KeyY'],
  ['wheel','Quick wheel','Tab','Tab'],
  ['technique','Switch steering technique','Semicolon','Semicolon'],
  ['cycleL','Previous item','BracketLeft','BracketLeft'],
  ['cycleR','Next item','BracketRight','BracketRight'],
]
const KEY='breakwater.binds'
const pretty=(code:string)=>code
  .replace(/^Key/,'').replace(/^Digit/,'').replace(/^Numpad/,'Num ')
  .replace('ShiftLeft','L-Shift').replace('ShiftRight','R-Shift')
  .replace('BracketLeft','[').replace('BracketRight',']')
  .replace('Space','Space').replace('Arrow','Arrow ')
const blocked=new Set(['Tab','Escape','Space','Enter','F5','F11','F12'])
export class Bindings {
  private map=new Map<string,string>()
  constructor(){
    for(const [id,,fb,d] of bindList)this.map.set(id,this.read(id)??(this.available(d)?d:fb))
  }
  private read(id:string){
    try{
      const raw=localStorage.getItem(KEY)
      if(!raw)return null
      const v=JSON.parse(raw)[id]
      return typeof v==='string'&&v?v:null
    }catch{return null}
  }
  /** Two keys cannot share one code, or the first one eats the edge. */
  private available(code:string){
    for(const other of this.map.values())if(other===code)return false
    return !blocked.has(code)||code==='Tab'||code==='Space'||code==='Enter'
  }
  keys(id:string){
    const k=this.map.get(id)
    // Movement keeps its arrow aliases; sprint keeps the other Shift.
    if(k==='ShiftLeft')return ['ShiftLeft','ShiftRight']
    return k?[k]:[]
  }
  primary(id:string){return this.map.get(id)??''}
  label(id:string){return pretty(this.primary(id))}
  set(id:string,code:string){
    if(!this.map.has(id))return false
    const owner=this.find(code)
    if(owner&&owner!==id)return false
    this.map.set(id,code)
    try{
      const o:Record<string,string>={}
      for(const [k,v] of this.map)o[k]=v
      localStorage.setItem(KEY,JSON.stringify(o))
    }catch{}
    return true
  }
  find(code:string){
    for(const [id,k] of this.map)if(k===code)return id
    return null
  }
  reset(){
    for(const [id,,fb,d] of bindList)this.map.set(id,this.available(d)?d:fb)
    try{localStorage.removeItem(KEY)}catch{}
  }
}
export const bindings=new Bindings()
