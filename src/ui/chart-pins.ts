import {clamp,hypot,min,round,sin,TAU} from '../core/math'
import type {Point} from '../core/math'
import type {Game,Waypoint} from '../sim/game'
import {boardKey,boardPoint} from '../sim/surf'
import {airfields} from '../world/airfields'
import {garagePoint} from '../sim/garage'
import {arcadePoint} from '../sim/action/gallery'
import {orlaPoint} from '../world/orla'
import {fruitStand} from '../world/pomelo'
import {wheel} from '../world/pier'
import {foamStarts} from '../world/foam-run'
import {crate} from '../world/fresh-route'
import type {Color} from '../sim/director'
import type {Anchor,ChartCamera,Pin,Pixel} from './chart-layout'

export const ink:Record<Color,string>={gold:'#ffce72',mint:'#75e5c2',coral:'#ff8778',blue:'#71bfff'}
type Kind='job'|'place'|'stop'|'board'|'pad'
const GLYPH:Record<Kind,string>={job:'$',place:'◆',stop:'●',board:'≈',pad:'H'}
export interface Destination extends Anchor {
  kind:Kind
  label:string
  color:string
  highlight:boolean
  choose:()=>void
}
export type ChartPin=Pin<Destination>

/** Each target carries its own action. Display, hover and tap all use the
 * same list, including when the board and a job share a launch point. */
export function destinations(g:Game,view:ChartCamera){
  const list:Destination[]=[],scale=view.zoom
  const r=clamp(min(view.w,view.h)*.016,10.2,15)
  function add(p:Point,key:string,kind:Kind,label:string,color:string,choose:()=>void,dx=0,dy=0){
    const radius=kind==='board'?r*.57+4.6:r+4.5
    const highlight=g.goal?.key===key
    const lift=0
    list.push({...view.project(p),key,kind,label,color,radius,lift,highlight,choose,dx,dy})
  }
  function place(p:Waypoint&{key:string},color:string,dx=0,dy=0,kind:Kind='place'){
    add(p,p.key,kind,p.name,color,()=>g.jobs.customRoute({...p}),dx,dy)
  }
  if(g.jobs.busy){
    for(const order of g.jobs.fresh.remaining){
      add(order,order.key,'stop',order.label,ink.mint,()=>g.jobs.fresh.select(g,order))
    }
    return list
  }
  place({...wheel.platform,name:'Windward Star',key:'wheel',y:4.21},'#78dfc6')
  place(garagePoint,'#92dfe7')
  place(orlaPoint,'#71e3d1')
  place(fruitStand,'#ffb351')
  for(const job of g.jobs.displayed){
    if(job===g.jobs.foam){
      foamStarts.forEach((at,n)=>add(at,at.key,'job',at.label,ink.mint,()=>g.jobs.foam.track(g,n),-24,0))
      continue
    }
    const p=job.start
    // Keep the market entrance, pier rides and runway readable even
    // at whole-city scale. At street scale let the labels settle back.
    const offset=p===crate&&scale<1.8
    add(p,p.key,'job',job.title,ink[p.color],()=>g.jobs.track(job),offset&&scale<.36?29:0,offset&&scale>=.36?-26:0)
  }
  for(const pad of airfields){
    const shift=pad.number===1
    place({...pad,name:pad.name+' pad'},'#ffc474',shift?-23:0,shift?15:0,'pad')
  }
  // Divisions are where a response starts from, so they belong on the chart.
  for(const p of g.city.precincts)place({...p,name:p.name},'#a8c2ff',0,-16)
  place(arcadePoint,'#ff94b4',0,scale<1?-27:0)
  for(const board of g.surf.boards){
    const home=board.home
    add(home,boardKey(board),'board','Skimmer · '+home.name,'#6ce4d5',()=>g.jobs.customRoute(boardPoint(board)))
  }
  return list
}

/** GTA-style circular blip centred on the point it marks: saturated disc,
 * white ring, dark glyph. The hovered blip bounces (scale + lift) driven by
 * the rAF loop CityChart runs while a pin is hovered; the highlighted
 * destination breathes on a slow gold halo. */
function token(c:CanvasRenderingContext2D,p:ChartPin,live:boolean,t:number){
  const a=p.anchor,r=(p.radius-4.5)*(a.kind==='stop'?.85:1)
  const bounce=live?1.24+.07*sin(t*9):a.highlight?1.07+.035*sin(t*3.2):1
  const rr=r*bounce,y=p.y+(live?-2.5-1.3*sin(t*9):0)
  if(a.highlight){
    c.beginPath();c.arc(p.x,y,rr+4.6+.8*sin(t*3.2),0,TAU)
    c.strokeStyle='rgba(255,208,107,.85)';c.lineWidth=1.7;c.stroke()
    c.beginPath();c.arc(p.x,y,rr+8,0,TAU)
    c.strokeStyle='rgba(255,208,107,.35)';c.lineWidth=1.1;c.stroke()
  }
  if(live){
    c.beginPath();c.arc(p.x,p.y,rr+5,0,TAU)
    c.fillStyle='rgba(13,30,39,.78)';c.fill()
    c.strokeStyle='#ffd06b';c.lineWidth=1.8;c.stroke()
  }
  c.save()
  c.shadowColor='rgba(6,20,26,.55)';c.shadowBlur=6;c.shadowOffsetY=2.5
  c.beginPath();c.arc(p.x,y,rr,0,TAU)
  c.fillStyle=live?'#fffdf3':a.highlight&&a.kind==='board'?ink.gold:a.color
  c.fill()
  c.restore()
  c.beginPath();c.arc(p.x,y,rr,0,TAU)
  c.strokeStyle='#ffffff';c.lineWidth=2.5;c.stroke()
  c.beginPath();c.arc(p.x,y,rr,0,TAU)
  c.strokeStyle='rgba(18,36,46,.8)';c.lineWidth=.9;c.stroke()
  c.fillStyle='#10212b'
  c.textAlign='center';c.textBaseline='middle'
  c.font='800 '+Math.round(rr*(a.kind==='place'?.78:1.02))+'px Arial,sans-serif'
  c.fillText(GLYPH[a.kind],p.x,y+.6)
}
/** Names are placed by importance so the destination you are heading for
 * always wins its patch of clear ground over a landmark you may not use. */
const rank=(p:ChartPin)=>p.anchor.highlight?0:p.anchor.kind==='board'?3:2
interface Box{x:number;y:number;w:number;h:number}
function rrPath(c:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,r:number){
  const q=min(r,w*.5,h*.5)
  c.beginPath()
  c.moveTo(x+q,y);c.arcTo(x+w,y,x+w,y+h,q);c.arcTo(x+w,y+h,x,y+h,q)
  c.arcTo(x,y+h,x,y,q);c.arcTo(x,y,x+w,y,q);c.closePath()
}
export function paintPins(c:CanvasRenderingContext2D,pins:ChartPin[],hover:ChartPin|null,fits:(p:Pixel,w:number,h:number)=>boolean,t=0){
  const w=c.canvas.clientWidth,h=c.canvas.clientHeight
  const size=round(clamp(min(w,h)*.034,11,15))
  c.save()
  c.lineJoin=c.lineCap='round'
  for(const p of pins){
    const a=p.anchor
    if(hypot(a.x-p.x,a.y-p.y)<12)continue
    c.beginPath();c.moveTo(a.x,a.y);c.lineTo(p.x,p.y)
    c.strokeStyle='rgba(10,26,34,.85)';c.lineWidth=3.4;c.stroke()
    c.strokeStyle=a.color;c.lineWidth=1.4;c.stroke()
    c.beginPath();c.arc(a.x,a.y,3,0,TAU);c.fillStyle=a.color;c.fill()
    c.strokeStyle='#ffffff';c.lineWidth=1.4;c.stroke()
  }
  const order=[...pins].sort((a,b)=>rank(b)-rank(a))
  for(const p of order)token(c,p,hover===p,t)
  if(w<330||h<210){c.restore();return}
  const placed:Box[]=[]
  const clear=(x:number,y:number,tw:number,th:number)=>{
    if(!fits({x,y},tw*.5+5,th*.5+3))return false
    return !placed.some(b=>Math.abs(b.x-x)<(b.w+tw)*.5+7&&Math.abs(b.y-y)<(b.h+th)*.5+4)
  }
  c.font='650 '+size+'px "Archivo Variable",sans-serif'
  c.textBaseline='middle';c.textAlign='center'
  for(const p of [...pins].sort((a,b)=>rank(a)-rank(b))){
    const a=p.anchor,r=p.radius-4.5
    const tw=c.measureText(a.label).width+17,th=size+10
    const spots:[number,number][]=[
      [p.x+r+tw*.5+8,p.y],
      [p.x-r-tw*.5-8,p.y],
      [p.x,p.y-r-th*.5-8],
      [p.x,p.y+r+th*.5+8],
    ]
    for(const [cx,ly] of spots){
      if(!clear(cx,ly,tw,th))continue
      const live=hover===p
      c.save()
      c.shadowColor='rgba(4,12,17,.5)';c.shadowBlur=7;c.shadowOffsetY=2.5
      rrPath(c,cx-tw/2,ly-th/2,tw,th,th/2)
      c.fillStyle=live?'rgba(255,253,243,.97)':'rgba(9,26,34,.88)';c.fill()
      c.shadowColor='rgba(0,0,0,0)'
      c.globalAlpha=live?1:.75;c.strokeStyle=live?'#ffd06b':a.color;c.lineWidth=live?1.8:1.2;c.stroke()
      c.globalAlpha=1
      c.fillStyle=live?'#10212b':'#fff8ec'
      c.fillText(a.label,cx,ly+.5)
      c.restore()
      placed.push({x:cx,y:ly,w:tw,h:th})
      break
    }
  }
  c.restore()
}
