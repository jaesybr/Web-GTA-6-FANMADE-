import { Random, clamp, max, min } from '../core/math'
import { shorts, tops } from '../sim/outfit'
import type { Game } from '../sim/game'

export const posterRewards=[0,400,900,1800,3200,5200]
/** What a fresh print is worth right now. */
export const bounty=(g:Game)=>posterRewards[clamp(g.heat,1,5)]
/** The description carries the fit a witness last matched to the face, so a
 * change of clothes shows up as a stale poster, not a new suspect. */
export function posterKey(g:Game){
  return g.heat+'|'+(g.law.known>=.9?1:0)+'|'+(g.law.fit||g.outfit.top+'|'+g.outfit.shorts)
}
function described(g:Game){
  const parts=(g.law.fit||g.outfit.top+'|'+g.outfit.shorts).split('|')
  return {
    top:tops.find(t=>t.id===parts[0])??tops[0],
    bottom:shorts.find(t=>t.id===parts[1])??shorts[0]
  }
}

/** A division-issue wanted print: the sketch every board in the city carries the
 * moment dispatch is confident of the face. Deterministic, so all six boards
 * match, and the only live read is the description on file. */
export function paintWanted(c:CanvasRenderingContext2D,w:number,h:number,g:Game) {
  const heat=max(1,min(5,g.heat))
  const confirmed=g.law.known>=.9
  const {top,bottom}=described(g)
  const skin='#a66a47',shade='#7c4d33',hair='#231a17',ink='#241c14',muted='#5a4a35',seal='#8c2f22'
  c.save()
  c.scale(w/512,h/680)
  c.fillStyle='#efe3c6';c.fillRect(0,0,512,680)
  const r=new Random(20260)
  for(let i=0;i<260;i++){
    c.fillStyle=i%3?'rgba(90,60,30,.05)':'rgba(255,255,255,.08)'
    c.fillRect(r.int(0,504),r.int(0,672),r.int(1,4),r.int(1,3))
  }
  c.strokeStyle=ink;c.lineWidth=10;c.strokeRect(14,14,484,652)
  c.strokeStyle='#b7a077';c.lineWidth=3;c.strokeRect(30,30,452,620)
  c.textAlign='center';c.textBaseline='alphabetic';c.lineCap='round'
  c.fillStyle=ink
  c.font='900 106px "Barlow Condensed",sans-serif'
  c.fillText('WANTED',256,126)
  c.strokeStyle=ink;c.lineWidth=4
  c.beginPath();c.moveTo(74,146);c.lineTo(438,146);c.stroke()
  c.fillStyle=muted
  c.font='700 25px "Barlow Condensed",sans-serif'
  c.fillText(confirmed?'SURVEILLANCE MATCH — FACE ON FILE':'PARTIAL DESCRIPTION — WATCH AND REPORT',256,178)
  // Mugshot plate. The hero's face is sculpted geometry, so the sketch rebuilds
  // it from the same constants the head uses: skin, curls, and the kit on file.
  c.fillStyle='#d9cba8';c.fillRect(138,196,236,272)
  c.fillStyle=top.base
  c.beginPath();c.roundRect(150,392,212,76,18);c.fill()
  c.strokeStyle=top.accent;c.lineWidth=9
  c.beginPath();c.moveTo(230,392);c.lineTo(256,426);c.lineTo(282,392);c.stroke()
  c.fillStyle=skin
  c.beginPath();c.roundRect(234,352,44,48,10);c.fill()
  c.beginPath();c.ellipse(256,300,55,64,0,0,Math.PI*2);c.fill()
  c.beginPath();c.roundRect(215,306,82,68,26);c.fill()
  c.beginPath();c.arc(199,306,11,0,Math.PI*2);c.fill()
  c.beginPath();c.arc(313,306,11,0,Math.PI*2);c.fill()
  c.strokeStyle=shade;c.lineWidth=3
  c.beginPath();c.arc(199,306,5,-.6,1.9);c.stroke()
  c.beginPath();c.arc(313,306,5,1.2,3.7);c.stroke()
  c.fillStyle=hair
  for(let i=0;i<=8;i++){
    const t=Math.PI*(1.06+.88*i/8)
    c.beginPath();c.arc(256+Math.cos(t)*56,300+Math.sin(t)*62,14,0,Math.PI*2);c.fill()
  }
  c.beginPath();c.arc(256,242,32,0,Math.PI*2);c.fill()
  c.beginPath();c.arc(206,272,14,0,Math.PI*2);c.fill()
  c.beginPath();c.arc(306,272,14,0,Math.PI*2);c.fill()
  c.strokeStyle=hair;c.lineWidth=7
  c.beginPath();c.moveTo(216,270);c.lineTo(244,264);c.stroke()
  c.beginPath();c.moveTo(268,264);c.lineTo(296,270);c.stroke()
  for(const ex of [230,282]){
    c.fillStyle='#f7f1e2'
    c.beginPath();c.ellipse(ex,292,12,7.5,0,0,Math.PI*2);c.fill()
    c.fillStyle='#3a2a1c';c.beginPath();c.arc(ex+1.5,292,5.4,0,Math.PI*2);c.fill()
    c.fillStyle='#120d09';c.beginPath();c.arc(ex+1.5,292,2.4,0,Math.PI*2);c.fill()
    c.fillStyle='#ffffff';c.beginPath();c.arc(ex+3.4,290,1.1,0,Math.PI*2);c.fill()
    c.strokeStyle=shade;c.lineWidth=2.5
    c.beginPath();c.moveTo(ex-12,289);c.quadraticCurveTo(ex,283,ex+12,289);c.stroke()
  }
  c.strokeStyle=shade;c.lineWidth=4
  c.beginPath();c.moveTo(254,296);c.quadraticCurveTo(250,322,257,330);c.stroke()
  c.lineWidth=3
  c.beginPath();c.arc(246,330,5,1.7,3.1);c.stroke()
  c.beginPath();c.arc(266,330,5,0,1.4);c.stroke()
  c.strokeStyle='#5d3728';c.lineWidth=6
  c.beginPath();c.moveTo(236,350);c.quadraticCurveTo(256,357,276,350);c.stroke()
  c.strokeStyle=ink;c.lineWidth=5;c.strokeRect(138,196,236,272)
  if(confirmed){
    c.save();c.translate(256,436);c.rotate(-.15)
    c.strokeStyle='rgba(140,47,34,.55)';c.lineWidth=6
    c.font='900 44px "Barlow Condensed",sans-serif'
    c.strokeText('IDENTITY CONFIRMED',0,0)
    c.restore()
  }
  c.fillStyle=muted
  c.font='700 23px "Barlow Condensed",sans-serif'
  c.fillText('LAST SEEN WEARING '+top.name.toUpperCase()+' TOP, '+bottom.name.toUpperCase(),256,496)
  c.fillStyle=ink;c.font='700 28px "Barlow Condensed",sans-serif'
  c.fillText('REWARD',256,532)
  c.fillStyle=seal;c.font='900 70px "Barlow Condensed",sans-serif'
  c.fillText('$'+posterRewards[heat].toLocaleString('en-US'),256,592)
  c.fillStyle='#d49f59';c.font='400 36px sans-serif'
  c.fillText('★'.repeat(heat)+'☆'.repeat(5-heat),256,624)
  c.fillStyle=muted;c.font='700 20px "Barlow Condensed",sans-serif'
  c.fillText('VESPERA P.D.  ·  APPROACH NOT  ·  ANY DIVISION ANSWERS',256,648)
  // Tape corners last, so the print reads pasted rather than printed on screen.
  c.fillStyle='rgba(224,214,190,.5)'
  for(const [x,y,a] of [[28,28,.7],[484,28,-.7],[28,652,-.7],[484,652,.7]] as [number,number,number][]) {
    c.save();c.translate(x,y);c.rotate(a);c.fillRect(-26,-9,52,18);c.restore()
  }
  c.restore()
}
