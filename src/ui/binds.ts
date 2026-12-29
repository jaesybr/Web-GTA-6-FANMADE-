import {bindList,bindings} from '../core/bindings'

/** Click a key chip, press a key, done. The capture-phase listener eats the
 * keystroke before the street controls ever see it, so rebinding mid-drive
 * cannot fire a horn or dump the handbrake. */
export class Binds {
  private note=document.getElementById('bindNote')!
  private grid=document.getElementById('bindGrid')!
  private listening:HTMLButtonElement|null=null
  private capture=(e:KeyboardEvent)=>{
    e.preventDefault();e.stopPropagation()
    const b=this.listening
    if(!b)return
    if(e.code==='Escape'){this.stop();return}
    if(e.ctrlKey||e.metaKey||e.altKey||['F5','F11','F12'].includes(e.code)){
      this.write('That one belongs to the browser. Pick another.')
      return
    }
    const id=b.dataset.bind!
    const owner=bindings.find(e.code)
    if(owner&&owner!==id){
      this.write(bindList.find(r=>r[0]===owner)?.[1]+' already uses it. Pick another.')
      return
    }
    if(bindings.set(id,e.code))this.refresh()
    this.stop()
  }
  constructor(){
    this.grid.innerHTML=bindList.map(([id,label])=>
      '<div class="bindRow"><span>'+label+'</span><button type="button" class="bindKey" data-bind="'
      +id+'">'+bindings.label(id)+'</button></div>').join('')
    for(const b of this.grid.querySelectorAll<HTMLButtonElement>('.bindKey'))b.onclick=()=>{
      if(this.listening===b){this.stop();return}
      this.stop()
      this.listening=b
      b.classList.add('capture');b.textContent='press a key…'
      window.addEventListener('keydown',this.capture,true)
      window.addEventListener('blur',this.stopBound)
    }
    const reset=document.getElementById('bindReset')
    if(reset)reset.onclick=()=>{bindings.reset();this.refresh();this.write('Back to the way it shipped.')}
  }
  private stopBound=()=>this.stop()
  private stop(){
    if(this.listening){this.listening.classList.remove('capture');this.listening=null}
    window.removeEventListener('keydown',this.capture,true)
    window.removeEventListener('blur',this.stopBound)
    this.refresh()
  }
  private refresh(){
    for(const b of this.grid.querySelectorAll<HTMLButtonElement>('.bindKey'))b.textContent=bindings.label(b.dataset.bind!)
  }
  private write(t:string){
    this.note.textContent=t
    clearTimeout(this.timer)
    this.timer=setTimeout(()=>{if(this.note.textContent===t)this.note.textContent=''},4200)
  }
  private timer:ReturnType<typeof setTimeout>|undefined
}
