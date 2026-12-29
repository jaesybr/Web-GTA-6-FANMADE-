import './ui/style.css'
import './ui/menu.css'
import './ui/chart.css'
import './ui/flight.css'
import './ui/surf.css'
import './ui/race.css'
import './ui/garage.css'
import { browserStore, Saves } from './core/saves'
import { Sound } from './audio/sound'
import { Game } from './sim/game'
import { Controls } from './core/input'
import { WorldView } from './render/view'
import { loadAssets } from './render/materials'
import { HUD, el } from './ui/hud'
import { SeatAdjust } from './render/seat-adjust'
import { fitSeat } from './render/driver-pose'
import { Multiplayer } from './net/multiplayer'
import { Remotes } from './net/remotes'
import { captureSnapshot } from './net/protocol'
import { RemoteView } from './render/remote-view'
import { MultiplayerUI } from './ui/multiplayer'

const frame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))
const game=new Game()
const canvas=el<HTMLCanvasElement>('world')
const controls=new Controls(canvas,game.gallery)
const sound=new Sound()
const bar=el('loadTrack').firstElementChild as HTMLElement
const status=el('status')
const splash=el('splash')
const loadPct=el('loadPct')
const loadTrack=el('loadTrack')
const tipWrap=el('loadTipWrap')
const loadTip=el('loadTip')
const bootedAt=performance.now()
function setProgress(pct:number){
  const p=Math.max(0,Math.min(100,Math.round(pct)))
  bar.style.width=p+'%'
  loadPct.textContent=p+'%'
  loadTrack.setAttribute('aria-valuenow',String(p))
  splash.style.setProperty('--load',p+'%')
}
const tips=[
  'Follow the GPS to Lume Market, then press F to step out and E to talk to Jules.',
  'Press M for the city map — the Street guide lists every job, ride and landing pad.',
  'Press C to change camera. T toggles rain and N cycles the time of day.',
  'If the frame rate dips, switch Graphics to Economy in the Game settings.',
]
let tipIdx=0
const tipTimer=setInterval(()=>{
  tipWrap.classList.add('swap')
  setTimeout(()=>{
    tipIdx=(tipIdx+1)%tips.length
    loadTip.textContent=tips[tipIdx]
    tipWrap.classList.remove('swap')
  },360)
},4200)
const saves=new Saves(browserStore())
saves.open(game)
window.addEventListener('pagehide',()=>saves.leave(game))
document.addEventListener('visibilitychange',()=>{if(document.hidden)saves.leave(game)})
let introT=0
async function start(){
  controls.onActivity=()=>{game.active=true;sound.unlock();introT=1}
  const [assets]=await Promise.all([
    loadAssets(f=>{
      setProgress(6+f*65)
      status.textContent=f<.38?'Loading the coast…':f<.75?'Rolling in textures…':'Building Vespera…'
    }),
    document.fonts.load('400 86px Yellowtail').catch(()=>undefined),
    document.fonts.load('italic 900 52px "Barlow Condensed"').catch(()=>undefined),
  ])
  status.textContent='Warming up the engine…'
  await frame()
  const view=new WorldView(canvas,game,assets)
  if(import.meta.env.DEV)(window as any).bw={game,view}
  // A saved setup may not fit the car the player wakes up in.
  fitSeat(game.home.kind)
  const hud=new HUD(game,controls,view,sound,saves)
  // Online multiplayer (peer-to-peer, see src/net/session.ts). The session
  // streams this player's snapshot; remotes re-pose other players' bodies.
  const session=new Multiplayer()
  const remotes=new Remotes(game)
  const remoteView=new RemoteView(view.m)
  view.scene.add(remoteView.root)
  view.people.remoteWalkers=remotes.walkers
  session.onRemoteState=(id,name,color,snap)=>remotes.push(id,name,color,snap)
  session.onRemoteGone=id=>remotes.remove(id)
  const netUi=new MultiplayerUI(session,controls,()=>hud.paused,(t,s='',l=3)=>game.say(t,s,l))
  window.addEventListener('pagehide',()=>session.leave(true))
  if(import.meta.env.DEV)(window as any).bwNet={session,remotes,ui:netUi}
  // Public server from ?server= / saved settings / the VITE_NET_SERVER build
  // flag: connect in the background so the lobby is ready when the panel opens.
  const savedServer=session.configuredServer()
  if(savedServer)session.connectServer(savedServer).catch(()=>{})
  // Stream on a timer, not the render loop: a player in the pause menu (or
  // a background tab) is still standing in Vespera for everyone else.
  setInterval(()=>{
    if(session.status==='offline'){if(remotes.count)remotes.clear();return}
    remotes.update()
    if((session.status==='hosting'||session.status==='connected')&&remotes.dueToSend())
      session.sendState(captureSnapshot(game))
  },50)
  const seating=new SeatAdjust(controls)
  setProgress(86)
  await frame()
  function render(dt=0,instant=false) {
    if(session.status==='offline'&&remotes.count)remotes.clear()
    remotes.update()
    remoteView.update(game,remotes.peers.values(),performance.now())
    if((session.status==='hosting'||session.status==='connected')&&remotes.dueToSend())
      session.sendState(captureSnapshot(game))
    // The cabinet fills the screen. Keep the city ticking behind it without
    // running hidden WebGL passes or feeding their cadence into auto quality.
    if(!game.gallery.active)view.draw(dt,controls,instant)
    // The cabin's matrices are current now, so the levers can be cast against and
    // the hand can be retargeted before the head has been posed for the frame.
    seating.update(game,view.camera.view,
      game.ride&&view.camera.carPOV?view.cars.cockpit(game.ride.id):null,dt)
    hud.draw()
    sound.update(game)
    game.cues.length=0
    saves.update(game)
  }
  render(0,true)
  // Opening shot: a slow, skippable camera sail as the title card fades —
  // the city establishes itself before the player takes the wheel.
  const introYaw0=view.camera.yaw,introPitch0=view.camera.pitch
  setProgress(100)
  status.textContent=game.street+', '+game.district
  await frame()
  // Hold the splash briefly even on a warm cache, so the entrance choreography
  // reads as a title card instead of a sub-second flash.
  const hold=Math.max(0,4200-(performance.now()-bootedAt))
  if(hold)await new Promise<void>(resolve=>setTimeout(resolve,hold))
  clearInterval(tipTimer)
  splash.classList.add('dismiss')
  setTimeout(()=>splash.hidden=true,980)
  window.addEventListener('resize',()=>{
    view.resize()
    if(hud.paused)hud.refresh()
    render()
  })
  const sample=()=>controls.sample(view.camera.yaw,game.driving)
  function advance(dt:number){
    view.camera.look(controls,dt)
    game.advance(dt,sample)
  }
  let previous=performance.now(),parked=-1
  function animate(now:number){
    const dt=Math.max(0,Math.min(.125,(now-previous)/1000))
    previous=now
    controls.poll(dt,game.driving)
    if(!hud.paused&&!document.hidden&&(!view.quality.standby||game.active)) {
      // A stationary shop view has no running simulation or particles. Only
      // redraw when the preview, viewport or orbit changes.
      if(game.garage.active&&parked===game.garage.revision&&!controls.lookX&&!controls.lookY&&!controls.wheel){
        requestAnimationFrame(animate)
        return
      }
      if(introT<1){
        if(controls.lookX||controls.lookY)introT=1
        else{
          introT=Math.min(1,introT+dt/11)
          const e=introT*introT*(3-2*introT)
          view.camera.yaw=introYaw0+e*.5
          view.camera.pitch=introPitch0+e*.05
        }
      }
      advance(dt)
      render(dt)
      parked=game.garage.active?game.garage.revision:-1
    }
    requestAnimationFrame(animate)
  }
  requestAnimationFrame(animate)
}
start().catch(e=>{
  console.error(e)
  clearInterval(tipTimer)
  splash.classList.add('error')
  loadTip.textContent='Ember Shores needs WebGL 2 and a connection for its textures. Reload the page to try again.'
  status.textContent='Unable to start. '+e.message
})
