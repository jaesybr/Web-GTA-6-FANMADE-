import { abs, ceil, clamp, cos, dist, hypot, max, min, PI, round, sin, TAU } from '../core/math'
import type { Point } from '../core/math'
import { CHANNEL_W, CHANNEL_E, EAST_SHORE, HALF, NORTH_SHORE, roadClass, SOUTH_SHORE, WEST_SHORE } from '../world/roads'
import { aisles, coldCase, counter, desks, floorPlan, hotCase, pumps, racks, walls, windows, shop } from '../world/sunstop'
import {cloudGates,cloudGrid} from '../world/cloudbreak'
import {tideGates,tidePath} from '../world/high-tide'
import {court,hurdles} from '../world/court'
import {boardKey} from '../sim/surf'
import {airfields,helipad,padRadius} from '../world/airfields'
import {crate} from '../world/fresh-route'
import {foamRoute} from '../world/foam-run'
import {cutGates,cutJumps,detour,dividers,easyLine,fastLine} from '../world/cut-through'
import {bed,desk,door,lift,listening,lobby,lobbyClock,lobbyProps,orlaPoint,portals,roof,roofProps,stage,suite,suiteProps} from '../world/orla'
import {fruitStand,stalls,yard} from '../world/pomelo'
import {garagePoint} from '../sim/garage'
import {arcadePoint} from '../sim/action/gallery'
import {serviceRooms} from '../world/marlin'
import {deck,walk,wheel,shops} from '../world/pier'
import {CityChart} from './chart'
import {ink} from './chart-pins'
import type { Game } from '../sim/game'

const width=1392
const height=1370
const ox=-212
const oz=-652
export function fit(canvas:HTMLCanvasElement){
  const rect=canvas.getBoundingClientRect(),ratio=min(3,window.devicePixelRatio||1)
  const w=max(1,round(rect.width*ratio)),h=max(1,round(rect.height*ratio))
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
  const ctx=canvas.getContext('2d')!
  ctx.setTransform(ratio,0,0,ratio,0,0)
  ctx.clearRect(0,0,rect.width,rect.height)
  return {ctx,w:rect.width,h:rect.height,ratio}
}
function path(ctx:CanvasRenderingContext2D,points:Point[]) {
  ctx.beginPath()
  for(const p of points) ctx.lineTo(p.x,p.z)
}
function dot(ctx:CanvasRenderingContext2D,x:number,y:number,r:number,fill:string,line:string,w=2){
  ctx.fillStyle=fill
  ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fill()
  if(w){ctx.lineWidth=w;ctx.strokeStyle=line;ctx.stroke()}
}
function arrow(ctx:CanvasRenderingContext2D,x:number,y:number,h:number,size:number,cone=false){
  ctx.save()
  ctx.translate(x,y)
  ctx.rotate(h)
  if(cone){
    // The chart is static, so the player gets the same sight wedge the radar
    // only shows when a unit has eyes on them.
    const sight=ctx.createLinearGradient(0,0,0,size*4.6)
    sight.addColorStop(0,'rgba(255,255,255,.34)')
    sight.addColorStop(1,'rgba(255,255,255,0)')
    ctx.beginPath()
    ctx.moveTo(0,0)
    ctx.arc(0,0,size*4.6,-PI*.5-.42,-PI*.5+.42)
    ctx.closePath()
    ctx.fillStyle=sight
    ctx.fill()
  }
  // Sleek GTA-style chevron: needle nose, swept wings, notched tail.
  ctx.beginPath()
  ctx.moveTo(0,-size*1.18)
  ctx.lineTo(size*.62,size*.55)
  ctx.lineTo(size*.86,size*.95)
  ctx.lineTo(0,size*.48)
  ctx.lineTo(-size*.86,size*.95)
  ctx.lineTo(-size*.62,size*.55)
  ctx.closePath()
  ctx.lineJoin='round'
  ctx.shadowColor='rgba(6,20,26,.55)'
  ctx.shadowBlur=cone?8:4
  ctx.shadowOffsetY=cone?2:1.5
  ctx.strokeStyle='#12242e';ctx.lineWidth=3.4;ctx.lineJoin='round';ctx.stroke()
  ctx.shadowColor='rgba(0,0,0,0)'
  const body=ctx.createLinearGradient(0,-size,0,size)
  body.addColorStop(0,'#ffffff')
  body.addColorStop(1,'#ffe9b8')
  ctx.fillStyle=body;ctx.fill()
  ctx.beginPath()
  ctx.moveTo(0,-size*.62)
  ctx.lineTo(size*.3,size*.28)
  ctx.lineTo(0,size*.12)
  ctx.lineTo(-size*.3,size*.28)
  ctx.closePath()
  ctx.fillStyle='#ff5da2';ctx.fill()
  ctx.restore()
}
/** Rounded-rect path (manual, so older canvas engines don't throw). */
export function pill(c:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,r:number){
  const rr=min(r,w*.5,h*.5)
  c.beginPath()
  c.moveTo(x+rr,y)
  c.arcTo(x+w,y,x+w,y+h,rr)
  c.arcTo(x+w,y+h,x,y+h,rr)
  c.arcTo(x,y+h,x,y,rr)
  c.arcTo(x,y,x+w,y,rr)
  c.closePath()
}
// Baked chart palette. Drawn once into an offscreen canvas at two times the
// world extent, then blitted into the radar, the dash display and the chart.
// Land sits lighter than water so the city reads as the subject of the sheet.
const INK = {
  deep: '#102f45',
  basins: ['#14384e', '#174a63', '#1c5f76', '#247687', '#3b8a84'],
  band: [128, 86, 53, 28, 11],
  shelf: '#6fa8a4',
  grid: '#cfe8ec',
  coast: '#e9e3cb',
  land: '#beb59c',
  sand: '#d8bc87',
  sandWet: '#b89a6c',
  scrub: '#66795a',
  promenade: '#a99f87',
  block: ['#b7b09a', '#c2bba6', '#aca58e', '#b3a98f'],
  park: '#556f3e',
  tree: '#4c7239',
  build: '#7e868a',
  shade: '#39424a',
  case: '#3c4042',
  rail: '#6b7a80',
  road: ['#5f6461', '#6e726c', '#83857c'],
  apron: '#8b9296',
  apronRing: '#e8e6dd',
  court: '#4e7d78',
  deck: '#8a6f52',
  deckTrim: '#a98a64',
  shop: '#8f979c',
}
// Carriageway widths in metres, and the thinnest the class may ever be drawn.
// The bake is fixed-scale, so the streets are stroked live against the zoom
// instead: at whole-city scale a 4.4 m lane would be less than a pixel.
const ROAD: [number, number, number][] = [[12, 20, 4.6], [8, 14, 3], [5, 10, 1.9]]
// Alpha steps for the live contours that continue the depth bands seaward.
const SWELL = ['4a', '3c', '30', '25', '1c', '14']
/** Two grid islands either side of the Cut. The beach and the pier hang off
 * the west shore, so only these two outlines need a drawn coastline. */
const ISLANDS: [number, number, number, number, number][] = [
  [WEST_SHORE, CHANNEL_W, NORTH_SHORE, SOUTH_SHORE, 1.7],
  [CHANNEL_E, EAST_SHORE, NORTH_SHORE, SOUTH_SHORE, 4.3],
]
// Named quarters of Vespera, used for the tinted washes in the bake and the
// printed labels on the chart. Rect is the world bounds, at the label anchor.
export const DISTRICTS: { name: string; rect: [number, number, number, number]; at: Point; wash: string }[] = [
  { name: 'KESTREL POINT', rect: [WEST_SHORE, NORTH_SHORE, CHANNEL_W, -322], at: { x: 158, z: -470 }, wash: '#4a6b7d' },
  { name: 'CALA LUME', rect: [WEST_SHORE, -322, 91, 376], at: { x: 20, z: 102 }, wash: '#7d6b45' },
  { name: 'PALMERA', rect: [91, -322, 270, 376], at: { x: 180, z: 40 }, wash: '#457d5c' },
  { name: 'HARBOUR QUAY', rect: [270, -322, CHANNEL_W, 376], at: { x: 344, z: -150 }, wash: '#6a457d' },
  { name: 'GULL’S END', rect: [WEST_SHORE, 376, CHANNEL_W, SOUTH_SHORE], at: { x: 198, z: 452 }, wash: '#3f7d74' },
  { name: 'THE HEIGHTS', rect: [CHANNEL_E, NORTH_SHORE, EAST_SHORE, -204], at: { x: 803, z: -358 }, wash: '#54708f' },
  { name: 'CANYON DISTRICT', rect: [CHANNEL_E, -204, 896, 270], at: { x: 735, z: 91 }, wash: '#7d5a45' },
  { name: 'IRONWORKS', rect: [896, -204, EAST_SHORE, 270], at: { x: 972, z: 30 }, wash: '#757d45' },
  { name: 'PORTO LUME', rect: [CHANNEL_E, 270, EAST_SHORE, SOUTH_SHORE], at: { x: 809, z: 422 }, wash: '#45607d' },
]
/** Appends one closed, gently irregular outline around a rectangle. Every
 * offset points outward, so the land always covers the grid it contains, and
 * the quadratic smoothing through edge midpoints rounds the corners for free.
 * `grow` pushes the whole outline outwards, which is how the depth bands are
 * made to run parallel to the shore instead of the survey box. */
function outline(c: CanvasRenderingContext2D, x0: number, x1: number, z0: number, z1: number, seed: number, grow: number, amp: number) {
  const l = x0 - grow, r = x1 + grow, t = z0 - grow, b = z1 + grow
  const w = r - l, h = b - t, per = 2 * (w + h)
  const steps = max(64, round(per / 11))
  const pts: Point[] = []
  for (let i = 0; i < steps; i++) {
    const u = (i / steps) * per
    let x: number, z: number, nx: number, nz: number
    if (u < w) { x = l + u; z = t; nx = 0; nz = -1 }
    else if (u < w + h) { x = r; z = t + (u - w); nx = 1; nz = 0 }
    else if (u < 2 * w + h) { x = r - (u - w - h); z = b; nx = 0; nz = 1 }
    else { x = l; z = b - (u - 2 * w - h); nx = -1; nz = 0 }
    const k = TAU * u / per
    const off = amp * (.55 + .45 * (sin(k * 5 + seed) * .5 + sin(k * 11.3 + seed * 1.9) * .32 + sin(k * 23.7 + seed * 2.7) * .18))
    pts.push({ x: x + nx * off, z: z + nz * off })
  }
  const first = pts[0], last = pts[steps - 1]
  c.moveTo((last.x + first.x) * .5, (last.z + first.z) * .5)
  for (let i = 0; i < steps; i++) {
    const p = pts[i], q = pts[(i + 1) % steps]
    c.quadraticCurveTo(p.x, p.z, (p.x + q.x) * .5, (p.z + q.z) * .5)
  }
  c.closePath()
}
function islands(c: CanvasRenderingContext2D, grow: number, amp: number) {
  c.beginPath()
  for (const [l, r, t, b, seed] of ISLANDS) outline(c, l, r, t, b, seed, grow, amp)
}
/** Hairline coordinate net. Drawn over the water and under the land, so it
 * only ever shows on the harbour the way a real chart carries its graticule. */
function graticule(c: CanvasRenderingContext2D) {
  c.save()
  c.lineWidth = .55
  const line = (x: number, z: number, dx: number, dz: number, major: boolean) => {
    c.strokeStyle = INK.grid + (major ? '2a' : '14')
    c.beginPath(); c.moveTo(x, z); c.lineTo(x + dx, z + dz); c.stroke()
  }
  for (let x = ceil(ox / 100) * 100; x < ox + width; x += 100) line(x, oz, 0, height, x % 500 === 0)
  for (let z = ceil(oz / 100) * 100; z < oz + height; z += 100) line(ox, z, width, 0, z % 500 === 0)
  c.restore()
}
/** Deterministic 0..1 pseudo-random from an integer seed (bake texture). */
function hash(n:number){const v=Math.sin(n*127.1+311.7)*43758.5453;return v-Math.floor(v)}
function sstep(t:number){t=clamp(t,0,1);return t*t*(3-2*t)}
/** Designed relief for the chart (metres): flat at the beach, rising inland,
 * a The Heights massif NE, gentle rolling elsewhere. The 3D streets stay level;
 * this is the survey sheet's terrain, drawn like a real topo/satellite hybrid. */
export function elevation(x:number,z:number){
  const inland=sstep((x+40)/520)
  const gauss=(cx:number,cz:number,amp:number,sig:number)=>amp*Math.exp(-((x-cx)*(x-cx)+(z-cz)*(z-cz))/(2*sig*sig))
  const rolling=2.2*sin(x*.021+1.7)*sin(z*.017-.6)+1.3*sin(x*.052)*sin(z*.043+2.1)
  return max(0,26*inland+gauss(830,-330,30,300)+gauss(180,-60,7,260)+10*sstep((-z-120)/480)+rolling*(0.4+0.6*inland))
}
const BAKE = 3
function staticMap(game: Game) {
  const map = document.createElement('canvas')
  map.width = width * BAKE; map.height = height * BAKE
  const c = map.getContext('2d')!
  c.scale(BAKE, BAKE); c.translate(-ox, -oz)
  const sea=c.createLinearGradient(ox,oz,ox+width*.55,oz+height)
  sea.addColorStop(0,'#175a74');sea.addColorStop(.45,INK.deep);sea.addColorStop(1,'#0a2f45')
  c.fillStyle = sea; c.fillRect(ox, oz, width, height)
  // A lit shelf under the whole city so the sheet never reads as empty void
  // when the map is fitted to a short frame. It has to die back before the
  // baked rectangle ends or the edge of the offscreen canvas would show.
  const shelf = c.createRadialGradient(490, 40, 90, 490, 40, 600)
  shelf.addColorStop(0, INK.shelf + '30')
  shelf.addColorStop(.5, INK.shelf + '16')
  shelf.addColorStop(1, INK.shelf + '00')
  c.fillStyle = shelf; c.fillRect(ox, oz, width, height)
  // Depth bands, widest and darkest first so the shallows overprint them.
  for (let n = 0; n < INK.basins.length; n++) {
    c.fillStyle = INK.basins[n]
    islands(c, INK.band[n], 10)
    c.fill()
  }
  graticule(c)
  c.fillStyle = INK.land
  islands(c, 0, 9)
  c.fill()
  // Quarter washes, clipped to the shoreline so they never bleed into the bay.
  c.save()
  islands(c, 0, 9)
  c.clip()
  c.globalAlpha = .045
  for (const d of DISTRICTS) {
    const [x0, z0, x1, z1] = d.rect
    c.fillStyle = d.wash
    c.fillRect(x0, z0, x1 - x0, z1 - z0)
  }
  c.restore()
  // Relief hillshade (NW sun) + high-ground tint, clipped to land.
  c.save()
  islands(c, 0, 9); c.clip()
  const HS = 9
  for (const [lx, rx, tz, bz] of [[WEST_SHORE, CHANNEL_W, NORTH_SHORE, SOUTH_SHORE], [CHANNEL_E, EAST_SHORE, NORTH_SHORE, SOUTH_SHORE]] as const) {
    for (let x = lx; x < rx; x += HS) for (let z = tz; z < bz; z += HS) {
      const e = elevation(x + HS / 2, z + HS / 2)
      const dx = elevation(x + HS, z + HS / 2) - elevation(x, z + HS / 2)
      const dz = elevation(x + HS / 2, z + HS) - elevation(x + HS / 2, z)
      const light = clamp(-(dx + dz) * .45, -1, 1)
      if (light > .03) { c.fillStyle = `rgba(255,248,225,${(light * .16).toFixed(3)})`; c.fillRect(x, z, HS, HS) }
      else if (light < -.03) { c.fillStyle = `rgba(36,32,24,${(-light * .18).toFixed(3)})`; c.fillRect(x, z, HS, HS) }
      if (e > 26) { c.fillStyle = `rgba(158,116,72,${min(.16, (e - 26) * .006).toFixed(3)})`; c.fillRect(x, z, HS, HS) }
    }
  }
  c.restore()
  c.save()
  c.globalAlpha = .95
  c.strokeStyle = INK.coast
  c.lineWidth = 1.6
  islands(c, 0, 9)
  c.stroke()
  c.globalAlpha = .45
  c.strokeStyle = '#ffffff'
  c.lineWidth = 1.1
  c.setLineDash([7, 5])
  islands(c, 2.4, 9)
  c.stroke()
  c.setLineDash([])
  c.restore()
  // Beach, dune scrub and the promenade, all inside the west shore box.
  const span = SOUTH_SHORE - NORTH_SHORE
  const sand = c.createLinearGradient(WEST_SHORE, 0, -33, 0)
  sand.addColorStop(0, INK.sandWet)
  sand.addColorStop(.55, INK.sand)
  sand.addColorStop(1, '#d9c9a3')
  c.fillStyle = sand
  c.fillRect(WEST_SHORE, NORTH_SHORE, -33 - WEST_SHORE, span)
  c.fillStyle = INK.scrub; c.fillRect(-33, NORTH_SHORE, 20, span)
  c.fillStyle = INK.promenade; c.fillRect(-13, NORTH_SHORE, 5, span)
  for (const b of game.city.blocks) {
    c.fillStyle = b.park ? INK.park : INK.block[(b.i * 7 + b.j * 13) % 4]
    c.fillRect(b.x - b.w / 2, b.z - b.d / 2, b.w, b.d)
    c.strokeStyle = 'rgba(70,66,58,.28)'; c.lineWidth = .6
    c.strokeRect(b.x - b.w / 2 + .8, b.z - b.d / 2 + .8, b.w - 1.6, b.d - 1.6)
    if (b.park) {
      // Mottled grass: dry patches and worn paths inside the park slabs.
      for (let k = 0; k < 46; k++) {
        const s = b.i * 131.7 + b.j * 17.3 + k * 3.71
        c.fillStyle = hash(s) > .5 ? 'rgba(140,150,84,.35)' : 'rgba(58,82,40,.32)'
        c.fillRect(b.x - b.w / 2 + hash(s + 1) * b.w, b.z - b.d / 2 + hash(s + 2) * b.d, 2 + hash(s + 3) * 4, 1.6 + hash(s + 4) * 3)
      }
    }
  }
  // Every tree, street and park alike: canopy dots with per-tree variation,
  // the speckle that sells a satellite sheet at overview scale.
  const LEAF = ['#4c7239', '#5d8440', '#6f9a4e', '#3e612f', '#7fae56']
  for (const t of game.city.trees) {
    c.fillStyle = LEAF[Math.floor(hash(t.seed * 3.1) * LEAF.length) % LEAF.length]
    c.beginPath(); c.arc(t.x, t.z, t.kind === 'palm' ? 1.7 : 2.3 + hash(t.seed * 5.7) * 1.4, 0, TAU); c.fill()
    if (t.kind === 'canopy' && hash(t.seed * 9.3) > .55) {
      c.fillStyle = 'rgba(28,44,22,.5)'
      c.beginPath(); c.arc(t.x + .9, t.z + 1.1, 1.5, 0, TAU); c.fill()
    }
  }
  // Cast shadows fall SE and lengthen with real building height.
  c.fillStyle = 'rgba(34,42,46,.34)'
  for (const b of game.city.buildings) {
    const sh = min(6.5, 1 + b.h * .14)
    c.fillRect(b.x - b.w / 2 + sh, b.z - b.d / 2 + sh * 1.25, b.w, b.d)
  }
  for (const b of game.city.buildings) {
    const x0 = b.x - b.w / 2, z0 = b.z - b.d / 2, x1 = b.x + b.w / 2, z1 = b.z + b.d / 2
    c.fillStyle = INK.build
    c.fillRect(x0, z0, b.w, b.d)
    // Rooftop tinted by the building's own wall colour, veiled in grey so
    // the sheet stays aerial-photo muted rather than pastel.
    c.globalAlpha = .22
    c.fillStyle = '#' + b.wall.toString(16).padStart(6, '0')
    c.fillRect(x0, z0, b.w, b.d)
    c.globalAlpha = .16 + hash(b.seed * 3.3) * .18
    c.fillStyle = hash(b.seed * 5.1) > .5 ? '#6b6156' : '#4d565c'
    c.fillRect(x0, z0, b.w, b.d)
    c.globalAlpha = 1
    c.strokeStyle = 'rgba(38,46,50,.42)'; c.lineWidth = .6
    c.strokeRect(x0, z0, b.w, b.d)
    c.strokeStyle = 'rgba(255,252,238,.38)'
    c.beginPath(); c.moveTo(x0, z0); c.lineTo(x1, z0); c.moveTo(x0, z0); c.lineTo(x0, z1); c.stroke()
    // Roof plant: lift housings and condenser slabs on larger roofs.
    if (b.w > 7 && b.d > 7 && hash(b.seed * 7.1 + 1) > .4) {
      c.fillStyle = 'rgba(52,60,64,.55)'
      const n = hash(b.seed * 7.1 + 2) > .8 ? 3 : hash(b.seed * 7.1 + 2) > .55 ? 2 : 1
      for (let k = 0; k < n; k++) {
        const s = b.seed * 13.7 + k * 7.9
        c.fillRect(x0 + 1 + hash(s) * (b.w - 4.4), z0 + 1 + hash(s + 1) * (b.d - 4.4), 2 + hash(s + 2) * 2.2, 1.8 + hash(s + 3) * 1.6)
      }
    }
  }
  for (const b of [floorPlan, ...pumps]) c.fillRect(b.x - b.w / 2, b.z - b.d / 2, b.w, b.d)
  for (const p of airfields) {
    c.fillStyle = INK.apron
    c.beginPath(); c.arc(p.x, p.z, padRadius + 5.4, 0, TAU); c.fill()
    c.strokeStyle = INK.apronRing; c.lineWidth = 1.1
    c.beginPath(); c.arc(p.x, p.z, padRadius, 0, TAU); c.stroke()
  }
  c.lineCap = 'round'; c.lineJoin = 'round'
  // Bridge parapets read as rails rather than a widened causeway.
  c.strokeStyle = INK.rail; c.lineWidth = 1.5
  for (const r of game.city.roads.roads) {
    if (!r.bridge) continue
    for (const side of [-1, 1]) {
      c.beginPath()
      c.moveTo(r.a.x, r.a.z + side * (HALF + 1.5))
      c.lineTo(r.b.x, r.b.z + side * (HALF + 1.5))
      c.stroke()
    }
  }
  c.fillStyle = INK.court
  c.fillRect(court.x - court.w * .5, court.z - court.d * .5, court.w, court.d)
  c.fillRect(yard.x - yard.w * .5, yard.z - yard.d * .5, yard.w, yard.d)
  c.strokeStyle = '#4a5a5e'; c.lineWidth = .8
  c.strokeRect(court.x - court.w * .5, court.z - court.d * .5, court.w, court.d)
  c.strokeRect(yard.x - yard.w * .5, yard.z - yard.d * .5, yard.w, yard.d)
  for (const p of stalls) {
    c.fillStyle = '#' + p.colour.toString(16).padStart(6, '0')
    c.fillRect(p.x - 2, p.z - 3.2, 4, 6.4)
  }
  c.fillStyle = '#8d8467'
  for (const o of hurdles) c.fillRect(o.x - o.w * .5, o.z - o.d * .5, max(o.w, .84), max(o.d, .84))
  // The pier sits over open water, so it gets a cast shadow before its boards.
  c.save()
  c.globalAlpha = .5
  c.fillStyle = '#061219'
  for (const p of [deck, walk]) c.fillRect(p.x - p.w / 2 + 3, p.z - p.d / 2 + 4, p.w, p.d)
  c.restore()
  for (const p of [deck, walk]) {
    c.fillStyle = INK.deck
    c.fillRect(p.x - p.w / 2, p.z - p.d / 2, p.w, p.d)
    c.fillStyle = INK.deckTrim
    c.fillRect(p.x - p.w / 2 + 1, p.z - p.d / 2 + 1, p.w - 2, p.d - 2)
  }
  c.fillStyle = INK.shop
  for (const p of shops) c.fillRect(p.x - p.w / 2, p.z - p.d / 2, p.w, p.d)
  c.fillRect(wheel.x - 4, wheel.z - 11, 8, 22)
  for (const r of serviceRooms) c.fillRect(r.x - r.w / 2, r.z - r.d / 2, r.w, r.d)
  // Aerial grain over land so flat fills read as photographed ground.
  c.save()
  islands(c, 0, 9); c.clip()
  c.fillStyle = 'rgba(30,28,22,.07)'
  for (let i = 0; i < 14000; i++) c.fillRect(ox + hash(i * 1.7) * width, oz + hash(i * 2.3 + 9) * height, 2, 2)
  c.fillStyle = 'rgba(255,252,240,.055)'
  for (let i = 0; i < 14000; i++) c.fillRect(ox + hash(i * 2.9 + 31) * width, oz + hash(i * 3.7 + 57) * height, 1.8, 1.8)
  c.restore()
  c.fillStyle = 'rgba(70,58,38,.08)'
  for (let i = 0; i < 700; i++) c.fillRect(-34 + hash(i * 4.1 + 71) * 22, NORTH_SHORE + hash(i * 5.3 + 83) * span, 1.4, 1.4)
  // Survey contours at 12 m bands over the relief, clipped to land.
  c.save()
  islands(c, 0, 9); c.clip()
  c.strokeStyle = 'rgba(96,68,40,.3)'; c.lineWidth = .65
  c.beginPath()
  const CS = 16
  for (const [lx, rx, tz, bz] of [[WEST_SHORE, CHANNEL_W, NORTH_SHORE, SOUTH_SHORE], [CHANNEL_E, EAST_SHORE, NORTH_SHORE, SOUTH_SHORE]] as const) {
    for (let x = lx; x < rx; x += CS) for (let z = tz; z < bz; z += CS) {
      const e00 = elevation(x, z), e10 = elevation(x + CS, z), e01 = elevation(x, z + CS), e11 = elevation(x + CS, z + CS)
      for (let band = 12; band < 72; band += 12) {
        const pts: [number, number][] = []
        const cross = (ax: number, az: number, ea: number, bx: number, bzz: number, eb: number) => {
          if ((ea - band) * (eb - band) < 0) { const t = (band - ea) / (eb - ea); pts.push([ax + (bx - ax) * t, az + (bzz - az) * t]) }
        }
        cross(x, z, e00, x + CS, z, e10); cross(x + CS, z, e10, x + CS, z + CS, e11)
        cross(x, z + CS, e01, x + CS, z + CS, e11); cross(x, z, e00, x, z + CS, e01)
        if (pts.length >= 2) { c.moveTo(pts[0][0], pts[0][1]); c.lineTo(pts[1][0], pts[1][1]) }
        if (pts.length === 4) { c.moveTo(pts[2][0], pts[2][1]); c.lineTo(pts[3][0], pts[3][1]) }
      }
    }
  }
  c.stroke()
  c.restore()
  const lanes: Path2D[] = [new Path2D(), new Path2D(), new Path2D()]
  for (const r of game.city.roads.roads) {
    const lane = lanes[roadClass(r)]
    lane.moveTo(r.a.x, r.a.z)
    lane.lineTo(r.b.x, r.b.z)
  }
  return { canvas: map, lanes }
}

export class MapUI {
  base:HTMLCanvasElement
  lanes:Path2D[]
  readonly cityChart:CityChart
  get zoom(){return this.cityChart.camera.zoom}
  get center(){return this.cityChart.camera.center}
  constructor(readonly game:Game,readonly mini:HTMLCanvasElement,readonly chart:HTMLCanvasElement) {
    const baked=staticMap(game)
    this.base=baked.canvas
    this.lanes=baked.lanes
    this.cityChart=new CityChart(game,chart,()=>this.draw(0,true))
  }
  pick(x:number,y:number){return this.cityChart.pick(x,y)}
  // Roads are stroked live instead of baked so a class never thins below the
  // pixel floor its print width would need at whole-city scale.
  paintRoads(c:CanvasRenderingContext2D,scale:number){
    c.save()
    c.lineCap='round';c.lineJoin='round'
    for(let n=2;n>=0;n--){
      const [fill,caseWidth,floor]=ROAD[n]
      c.strokeStyle=INK.case
      c.lineWidth=max(caseWidth,(floor+2.4)/scale)
      c.stroke(this.lanes[n])
      c.strokeStyle=INK.road[n]
      c.lineWidth=max(fill,floor/scale)
      c.stroke(this.lanes[n])
    }
    // Painted centre markings only appear once the zoom can resolve them:
    // double-yellow tone on arterials, white dashes on secondaries.
    if(scale>=1.05){
      c.setLineDash([3,5.5])
      c.lineWidth=clamp(1.7/scale,.16,.38)
      c.globalAlpha=.95
      c.strokeStyle='#e8b73a';c.stroke(this.lanes[0])
      c.strokeStyle='#f4f1e6';c.stroke(this.lanes[1])
      c.setLineDash([]);c.globalAlpha=1
    }
    c.restore()
  }
  // The cabin display follows the vehicle heading. A glance at a passenger
  // rotates the HUD radar but must not rotate the map fitted to the dash.
  dashboard(c:CanvasRenderingContext2D,w:number,h:number){
    const g=this.game,p=g.p,scale=w/(210+min(140,g.mph*1.3))
    c.save()
    c.beginPath();c.rect(0,0,w,h);c.clip()
    c.fillStyle=INK.deep;c.fillRect(0,0,w,h)
    c.translate(w*.5,h*.69)
    c.save()
    c.rotate(-p.h);c.scale(scale,scale);c.translate(-p.x,-p.z)
    c.drawImage(this.base,ox,oz,width,height)
    this.paintRoads(c,scale)
    c.fillStyle='#07142080';c.fillRect(ox,oz,width,height)
    const race=g.jobs.race
    if(race.active||g.route.length){
      path(c,race.active?[p,...race.course.gates.slice(race.nextGate)]:g.route)
      c.lineJoin='round';c.lineCap='round'
      c.strokeStyle='#241038';c.lineWidth=13/scale;c.stroke()
      c.strokeStyle='#c07bff';c.lineWidth=8/scale;c.stroke()
    }
    c.restore()
    c.beginPath();c.moveTo(0,-22);c.lineTo(16,13);c.lineTo(0,8);c.lineTo(-16,13);c.closePath()
    c.lineWidth=6;c.strokeStyle='#16232e';c.stroke()
    c.fillStyle='#fff4d2';c.fill()
    c.restore()
    c.save()
    c.fillStyle='#071b26e0';c.fillRect(0,0,w,34)
    c.font='700 29px "Barlow Condensed",sans-serif'
    c.fillStyle='#ffda85';c.fillText(g.street.toUpperCase(),11,27,w-20)
    c.restore()
  }
  /** Depth contours that run past the baked sheet. The bake only covers the
   * world extent, so without these the wide ocean beside the city is a flat
   * empty frame at whole-city scale. Kept off the radar, which redraws every
   * frame, and off the zoomed chart, where the water is out of view. */
  isobaths(c:CanvasRenderingContext2D,scale:number){
    c.save()
    c.lineJoin='round'
    c.lineWidth=max(.8,1.5/scale)
    for(let n=0;n<SWELL.length;n++){
      c.strokeStyle=INK.shelf+SWELL[n]
      islands(c,150+n*108,12+n*2.4)
      c.stroke()
    }
    c.restore()
  }
  draw(yaw:number,full=false) {
    const g=this.game
    const canvas=full?this.chart:this.mini
    const {ctx:c,w,h}=fit(canvas)
    if(full)this.cityChart.layout(w,h)
    const cut=g.jobs.cut
    const center=full?cut.active?{x:142,z:427}:this.center:g.p
    if(full) yaw=0
    const cx=w*.5,cy=h*(full?.5:.659)
    const hotel=!full&&!!g.hotel.getName(g)
    const terrace=hotel&&g.hotel.terrace(g)
    const upper=hotel&&g.hotel.upstairs(g)
    const indoor=!!g.room&&!full
    const scale=cut.active?(full?min(w/89,h/98):w/76):
      terrace?w/69:hotel?w/40:indoor?w/32:full?this.zoom:w/(g.flight.active?254+g.flight.y*2.35:g.driving?202+min(144,g.mph*1.29):127)
    const proj=(p:Point)=>{
      const dx=(p.x-center.x)*scale,dz=(p.z-center.z)*scale
      return {x:cx+dx*cos(yaw)+dz*sin(yaw),y:cy+dz*cos(yaw)-dx*sin(yaw)}
    }
    c.save()
    const ocean=c.createLinearGradient(0,0,w*.6,h)
    ocean.addColorStop(0,'#175c76');ocean.addColorStop(.55,INK.deep);ocean.addColorStop(1,'#0a2f45')
    c.fillStyle=ocean;c.fillRect(0,0,w,h)
    c.translate(cx,cy);c.rotate(-yaw);c.scale(scale,scale);c.translate(-center.x,-center.z)
    if(full)this.isobaths(c,scale)
    c.drawImage(this.base,ox,oz,width,height)
    this.paintRoads(c,scale)
    if(hotel){
      const floor=terrace?roof:upper?suite:lobby
      c.fillStyle='#9fc6ba';c.fillRect(floor.x-floor.w/2,floor.z-floor.d/2,floor.w,floor.d)
      c.strokeStyle='#8a5a2b';c.lineWidth=.22;c.strokeRect(floor.x-floor.w/2,floor.z-floor.d/2,floor.w,floor.d)
      for(const p of terrace?roofProps:upper?suiteProps:[...lobbyProps,...portals]){
        c.fillStyle='#527a70';c.fillRect(p.x-p.w/2,p.z-p.d/2,p.w,p.d)
      }
      if(!upper){c.fillStyle='#ff5da2';c.fillRect(door.x-.21,door.z-1.8,.42,3.6)}
    }else if(indoor){
      c.fillStyle='#323c40'
      c.fillRect(24,-4.5,18,23)
      c.fillStyle='#464b52';c.fillRect(36,-4.5,6,23)
      for(const p of [...aisles,...counter,hotCase,coldCase,...desks,...pumps,...racks]){
        c.fillStyle='#18272b';c.fillRect(p.x-p.w*.5,p.z-p.d*.5,p.w,p.d)
      }
      for(const p of [...walls,...windows]){
        c.fillStyle='#9ba9ad';c.fillRect(p.x-p.w*.5-.097,p.z-p.d*.5-.097,p.w+.194,p.d+.194)
      }
      for(const p of [shop.door,shop.rear]){
        c.fillStyle='#7af7cb';c.fillRect(p.x-.23,p.z-.79,.46,1.58)
      }
    }
    if(cut.active){
      c.lineCap='round';c.lineJoin='round'
      const line=(points:Point[],colour:string)=>{
        path(c,points)
        c.strokeStyle='#162d2e';c.lineWidth=6/scale;c.stroke()
        c.strokeStyle=colour;c.lineWidth=3.7/scale;c.stroke()
      }
      line(fastLine,'#ffbc51')
      line(easyLine,ink.mint)
      c.fillStyle='#16232c'
      for(const p of dividers)c.fillRect(p.x-p.w/2,p.z-p.d/2,p.w,p.d)
      c.fillStyle='#fff4d0'
      for(const p of cutJumps)c.fillRect(p.x-max(.74,p.w)/2,p.z-max(.74,p.d)/2,max(.74,p.w),max(.74,p.d))
    }
    const r=g.jobs.race
    if(r.active){
      c.lineCap='round';c.lineJoin='round'
      path(c,r.course.trace)
      c.strokeStyle='#0b3c42';c.lineWidth=6/scale;c.stroke()
      const rest=[g.p,...r.course.gates.slice(r.nextGate)]
      path(c,rest)
      c.strokeStyle='#83ffd5';c.lineWidth=(full?3.4:4.27)/scale;c.stroke()
    }
    const tide=g.jobs.tide
    if(tide.active){
      c.lineCap='round';c.lineJoin='round'
      path(c,tidePath)
      c.strokeStyle='#58372f';c.lineWidth=5.81/scale;c.stroke()
      path(c,[g.hero,...tideGates.slice(tide.next)])
      c.strokeStyle='#ff9f76';c.lineWidth=(full?3.3:4.2)/scale;c.stroke()
    }
    const foam=g.jobs.foam
    if(foam.active){
      c.lineCap='round';c.lineJoin='round'
      path(c,foam.course.points)
      c.strokeStyle='#122937';c.lineWidth=6/scale;c.stroke()
      path(c,[g.p,...foam.course.gates.slice(foam.next)])
      c.strokeStyle='#65f3d5';c.lineWidth=(full?3.5:4.4)/scale;c.stroke()
    }
    const air=g.jobs.cloud
    if(air.active){
      c.lineCap='round';c.lineJoin='round'
      path(c,[cloudGrid,...cloudGates])
      c.strokeStyle='#463520';c.lineWidth=6.3/scale;c.stroke()
      path(c,[g.p,...cloudGates.slice(air.next)])
      c.strokeStyle='#ffd476';c.lineWidth=(full?3.2:4.1)/scale;c.stroke()
    }
    if(g.goal && g.route.length && !g.jobs.racing&&!upper) {
      c.lineCap='round';c.lineJoin='round'
      path(c,g.route)
      const blue=g.goal.job&&g.jobs.marker?.color==='blue'
      c.strokeStyle=blue?'#12294d':'#2c1247';c.lineWidth=(full?6.4:6.8)/scale;c.stroke()
      c.strokeStyle=blue?ink.blue:'#c07bff';c.lineWidth=(full?4:4.6)/scale;c.stroke()
    }
    c.restore()
    if(!full) {
      if(g.heat&&!g.law.searching) {
        c.fillStyle=sin(g.time*6)>0?'#c9254947':'#297df152';c.fillRect(0,0,w,h)
      }
      const fade=c.createLinearGradient(0,0,0,h*.34)
      fade.addColorStop(0,'rgba(8,19,25,.27)');fade.addColorStop(1,'rgba(8,19,25,0)')
      c.fillStyle=fade;c.fillRect(0,0,w,h)
      const r=min(11,h*.088)
      const nx=cx-sin(yaw)*(cx-r-6),ny=h*.5-cos(yaw)*(h*.5-r-5)
      c.save()
      c.shadowColor='rgba(4,12,17,.5)';c.shadowBlur=5;c.shadowOffsetY=1.5
      dot(c,nx,ny,r,'rgba(8,22,29,.78)','rgba(255,255,255,.92)',1.4)
      c.shadowColor='rgba(0,0,0,0)'
      c.beginPath()
      c.moveTo(nx-sin(yaw)*r*.78,ny-cos(yaw)*r*.78)
      c.lineTo(nx+sin(yaw)*r*.28,ny+cos(yaw)*r*.28)
      c.lineWidth=1.8;c.strokeStyle='#ffd06b';c.lineCap='round';c.stroke()
      c.fillStyle='#ffd06b';c.font='800 '+round(r*1.05)+'px "Barlow Condensed",Arial';c.textAlign='center';c.textBaseline='middle';c.fillText('N',nx-sin(yaw)*r*.18,ny-cos(yaw)*r*.18+.5)
      c.restore()
    } else if(!cut.active){
      // Printed district names first: they are the largest type on the chart,
      // so they get first refusal on clear ground before the street names.
      c.textAlign='center';c.textBaseline='middle';c.lineJoin='round'
      const size=round(clamp(scale*24,11,17))
      const spaced=c as CanvasRenderingContext2D & {letterSpacing?:string}
      const tracks='letterSpacing' in c
      if(tracks)spaced.letterSpacing=(size*.14).toFixed(2)+'px'
      c.font='700 '+size+'px "Barlow Condensed",sans-serif'
      for(const d of DISTRICTS){
        const p=proj(d.at)
        if(p.x<-80||p.x>w+80||p.y<-60||p.y>h+60)continue
        const tw=c.measureText(d.name).width+16,th=size+9
        for(const dy of [0,-18,18,-36,36]){
          if(!this.cityChart.labelFits({x:p.x,y:p.y+dy},tw*.5+3,th*.5+2))continue
          c.save()
          c.shadowColor='rgba(4,12,17,.45)';c.shadowBlur=6;c.shadowOffsetY=2
          pill(c,p.x-tw/2,p.y+dy-th/2,tw,th,th/2)
          c.fillStyle='rgba(10,32,42,.78)';c.fill()
          c.shadowColor='rgba(0,0,0,0)'
          c.strokeStyle='rgba(255,255,255,.4)';c.lineWidth=1;c.stroke()
          c.fillStyle='#fff6df';c.fillText(d.name,p.x,p.y+dy+.5)
          c.restore()
          break
        }
      }
      if(tracks)spaced.letterSpacing='0px'
      if(scale>=.85)this.cityChart.streets(c)
    }
    if(cut.active)for(const gate of [detour,...cutGates]){
      const p=proj(gate),active=gate.number===cut.next+1,past=gate.number<=cut.next
      const colour=gate===detour?ink.mint:'#ffbc51'
      if(!full&&past)continue
      dot(c,p.x,p.y,full?8.5:active?5.5:2.46,past?'#6a7778':active?'#ffffff':colour,'#1c2b2e',1.6)
      if(full){
        c.fillStyle='#132022';c.font='bold 12px Arial';c.textAlign='center';c.textBaseline='middle'
        c.fillText(String(gate.number),p.x,p.y+.46)
      }
    }
    if(air.active)for(const gate of cloudGates){
      const p=proj(gate),current=gate.index===air.next
      if(!full&&gate.index<air.next)continue
      dot(c,p.x,p.y,current?6.4:3.3,gate.index<air.next?'#766044':current?'#fff2d1':'#88eaff','#483122',1.85)
    }
    if(r.active) {
      for(const [i,v] of r.rivals.entries()){
        if(v.finished)continue
        const p=proj(v.car)
        dot(c,p.x,p.y,full?5.2:4.13,['#ffbf37','#3cb7b7','#a3aaff'][i],'#111d2b',1.4)
      }
      if(full)for(const gate of r.course.gates){
        const p=proj(gate)
        dot(c,p.x,p.y,gate.turn?3:2.15,gate.index<r.nextGate?'#58737c':'#dcfff7','#0b3c42',1)
      }
    }
    if(foam.active)for(const gate of foam.course.gates){
      if(gate.index<foam.next)continue
      const p=proj(gate),current=gate.index===foam.next
      dot(c,p.x,p.y,current?6:3.3,gate.air?'#ff935f':current?'#ffe166':'#fff4df','#182932',1.55)
      if(current)dot(c,p.x,p.y,2.1,'#1c3041','',0)
    }
    if(tide.active){
      for(const gate of tideGates){
        const p=proj(gate)
        if(gate.index<tide.next)continue
        const current=gate.index===tide.next
        dot(c,p.x,p.y,current?5.4:3.11,current?'#ffecae':'#fff2df','#452931',1.5)
      }
      if(tide.rival){
        const p=proj(tide.rival.hero)
        dot(c,p.x,p.y,4.82,'#fa562e','#281b2d',1.51)
      }
    }
    for(const u of g.law.units){
      const unit=u.officer??u.car,a=proj(unit)
      const player=proj(g.p)
      const spacing=hypot(a.x-player.x,a.y-player.y)
      const size=full?16:clamp(w*.048,7.4,12.6)+5
      const offset=spacing<size?size/max(.001,spacing):1
      const x=clamp(player.x+(a.x-player.x)*offset,6,w-6)
      const y=clamp(player.y+(a.y-player.y)*offset,6,h-6)
      const seen=u.seen&&!g.law.searching
      // A blip says what the unit is doing, not only where it is: blue while it
      // drives in, amber once it has lost the address, red on contact, grey as
      // it stands down. En-route cars are hollow because they have not arrived.
      const coming=u.state==='assigned'||u.state==='enroute'
      const standing=u.state==='returning'
      const ink=seen?sin(g.time*6)>.1?'#ff4a57':'#477bff':
        standing?'#7c88a6':coming?'#7f9fd8':u.state==='searching'?'#ffbb63':'#9daace'
      const head=unit.h-yaw-PI*.5
      if(seen&&!full){
        c.beginPath();c.moveTo(x,y)
        c.arc(x,y,u.officer?14:24,head-.62,head+.62)
        c.fillStyle=ink+'5a';c.fill()
      }
      if(u.car.service){
        const tank=u.car.service==='tank'
        dot(c,x,y,tank?7.2:6.6,coming?'#1b2a3a':ink,'#f4efff',1.4)
        c.save()
        c.translate(x,y)
        c.fillStyle='#fff'
        if(tank){
          c.rotate(head)
          c.fillRect(-3.6,-3.6,6.7,1.45)
          c.fillRect(-3.6,2.15,6.7,1.45)
          c.fillRect(-2.7,-1.35,4.5,2.7)
          c.fillRect(1,-.7,4.3,1.4)
        }else{
          c.font='bold 7px Arial'
          c.textAlign='center';c.textBaseline='middle'
          c.fillText('MP',0,.5)
        }
        c.restore()
      }else if(coming){
        c.beginPath();c.arc(x,y,u.officer?3.5:4.7,0,Math.PI*2)
        c.strokeStyle=ink;c.lineWidth=1.5;c.stroke()
      }else dot(c,x,y,u.officer?3.5:4.7,ink,'#f4efff',1.4)
    }
    const pursuit=g.law.helicopter
    if(pursuit){
      const p=proj(pursuit)
      c.save()
      c.translate(p.x,p.y)
      dot(c,0,0,8.6,'#1a273f',g.law.searching?'#aeb7cb':'#ffcd72',1.6)
      c.fillStyle='#fff4db'
      c.beginPath();c.ellipse(1,1,4.6,2.54,0,0,Math.PI*2);c.fill()
      c.fillRect(-6.1,-.8,5,1.3);c.fillRect(-6.1,-2.9,1.5,2.4)
      c.fillRect(.4,-3.5,1.3,2.9);c.fillRect(-4,-4.4,10,1.4)
      c.fillRect(-2.6,4.1,7.4,1.12)
      c.restore()
    }
    if(!full&&!indoor&&!g.jobs.busy){
      for(const b of g.surf.boards){
        if(foamRoute(g.goal?.key)&&g.goal?.z===b.home.z)continue
        const goal=g.goal?.key===boardKey(b)
        if(!goal&&dist(g.p,b.home)>88)continue
        const a=proj(b.home)
        if(a.x<-8||a.x>w+8||a.y<-8||a.y>h+8)continue
        c.save();c.translate(a.x,a.y)
        const r=5.6
        dot(c,0,0,r,goal?'#ffce72':'#6ce4d5','#122d38',1.5)
        c.strokeStyle='#15353b';c.lineWidth=1.4;c.lineCap='round'
        c.beginPath();c.moveTo(-r*.53,r*.27);c.lineTo(-r*.18,-r*.58)
        c.lineTo(r*.52,-r*.18);c.lineTo(-r*.34,-r*.1);c.stroke()
        c.restore()
      }
    }
    if(!full&&!indoor&&!g.jobs.busy){
      for(const b of g.bikes.all){
        if(b===g.bikes.active||dist(g.p,b)<2.2)continue
        const a=proj(b),color=b.kind==='sport'?'#86bbff':'#ff947c'
        if(a.x<-6||a.x>w+6||a.y<-6||a.y>h+6)continue
        c.save()
        c.translate(a.x,a.y)
        c.rotate(b.h-yaw)
        c.lineCap='round'
        c.beginPath();c.moveTo(0,-2.5);c.lineTo(0,2.5)
        c.strokeStyle='#152832';c.lineWidth=5.6;c.stroke()
        c.strokeStyle=color;c.lineWidth=2.75;c.stroke()
        c.restore()
      }
    }
    if(!g.driving){
      const a=proj(g.lastRide)
      dot(c,a.x,a.y,5.2,'#82eccd','#123638',2)
    }
    const badge=(at:Point,color:string,symbol:string,focus=false)=>{
      const a=proj(at)
      const r=full?10.1:8
      if(a.x<-r||a.y<-r||a.x>w+r||a.y>h+r)return
      c.save()
      if(focus){
        const pulse=1+.16*sin(g.time*5)
        c.beginPath();c.arc(a.x,a.y,(r+3.5)*pulse,0,TAU)
        c.fillStyle='rgba(16,32,40,.72)';c.fill()
        c.strokeStyle='#ffd06b';c.lineWidth=1.8;c.stroke()
        c.beginPath();c.arc(a.x,a.y,(r+3.5)*pulse+3.5,0,TAU)
        c.strokeStyle='rgba(255,208,107,.45)';c.lineWidth=1.2;c.stroke()
      }
      c.shadowColor='rgba(6,20,26,.55)';c.shadowBlur=5;c.shadowOffsetY=2
      c.beginPath();c.arc(a.x,a.y,r,0,TAU)
      c.fillStyle=color;c.fill()
      c.shadowColor='rgba(0,0,0,0)'
      c.strokeStyle='#ffffff';c.lineWidth=2.3;c.stroke()
      c.beginPath();c.arc(a.x,a.y,r,0,TAU)
      c.strokeStyle='rgba(18,36,46,.85)';c.lineWidth=.9;c.stroke()
      c.fillStyle='#10212b'
      c.textAlign='center';c.textBaseline='middle'
      c.font='800 '+(full?12.5:10)+'px Arial,sans-serif'
      c.fillText(symbol,a.x,a.y+.6)
      c.restore()
    }
    if(hotel){
      if(!terrace)badge(upper?bed:desk,'#f4cd87',upper?'Z':'R',false)
      badge(lift,'#f0e0c9','↕',false)
      badge(terrace?stage:upper?listening:lobbyClock,'#f4cd87',upper?'♫':'☼',false)
    }
    if(full)this.cityChart.paint(c)
    else if(!indoor){
      for(const order of g.jobs.fresh.remaining)badge(order,ink.mint,order.symbol,g.goal?.key===order.key)
      if(!g.jobs.busy){
        badge(orlaPoint,'#71e3d1','O',g.goal?.key===orlaPoint.key)
        for(const a of g.jobs.displayed){
          if(a===foam){
            if(g.jobs.tracked===foam.id)badge(foam.start,ink.mint,foam.start.symbol,true)
            continue
          }
          if(a===air&&g.jobs.tracked!==air.id)continue
          if(g.jobs.tracked===a.id&&g.goal?.key!==a.start.key)continue
          if(a.start!==crate||g.goal?.key!==fruitStand.key)badge(a.start,ink[a.start.color],a.start.symbol,g.jobs.tracked===a.id)
        }
        if(g.goal?.key!==crate.key)badge(fruitStand,'#ffb351','P',g.goal?.key===fruitStand.key)
        badge(garagePoint,'#92dfe7','M',g.goal?.key===garagePoint.key)
        badge(arcadePoint,'#ff94b4','★',g.goal?.key===arcadePoint.key)
        for(const pad of airfields){
          if(pad===airfields[0]&&g.jobs.tracked===air.id)continue
          badge(pad,'#ffc474','H',g.goal?.key===pad.key)
        }
      }
      if(!g.wheel.active)badge(wheel.platform,'#78dfc6','✸',g.goal?.key==='wheel')
    }
    if(g.goal&&!g.goal.key?.startsWith('skimmer-')&&!g.jobs.fresh.remaining.some(order=>order.key===g.goal?.key)&&!helipad(g.goal.key)&&g.goal.key!=='wheel'&&g.goal.key!==orlaPoint.key&&g.goal.key!==fruitStand.key&&g.goal.key!==garagePoint.key&&g.goal.key!==arcadePoint.key&&(!g.jobs.tracked||!g.jobs.displayed.some(a=>a.start.key===g.goal?.key))){
      if(g.jobs.marker?.color==='blue'&&g.goal.key===g.jobs.marker.key)badge(g.goal,ink.blue,'S',true)
      else{
        const p=proj(g.goal)
        if(!full){
          c.beginPath();c.arc(p.x,p.y,8.5+1.6*sin(g.time*5),0,TAU)
          c.strokeStyle='rgba(255,208,107,.75)';c.lineWidth=1.6;c.stroke()
        }
        dot(c,p.x,p.y,full?7.5:6,'#ffd06c','#ffffff',2.2)
        dot(c,p.x,p.y,2.3,'#463626','',0)
      }
    }
    const p=proj(g.p)
    arrow(c,p.x,p.y,g.p.h-yaw,full?10.9:clamp(w*.048,7.4,12.6),full)
  }
}
