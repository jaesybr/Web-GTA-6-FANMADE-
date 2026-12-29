import * as T from 'three'
import { cos, PI, sin } from '../core/math'
import { Batch, canvasTexture } from './mesh'
import type { Materials } from './materials'
import type { City } from '../world/city'
import { CURB } from '../world/city'
import { terrainHeight } from '../world/roads'
import { TRACK_Z, billboards, containerStacks, foodTrucks, gantries, kiosks, layouts, lotOf, portCranes } from '../world/landmarks'
import type { Lot } from '../world/landmarks'

const groundAt = (x: number, z: number) => terrainHeight(x, z) + CURB

/** Procedural adverts for the billboards: flat colour fields, big condensed
 * type and one graphic device each, drawn at atlas resolution. */
function adsTexture() {
  const ads: [string, string, string, string, string][] = [
    ['#0e5a6d', '#ffc14a', 'LAGOON LAGER', 'BREWED ON THE RACE', '#ffffff'],
    ['#17233b', '#ff5a4d', "MAVERICK'S", 'NOCTURNE CLUB · OPEN LATE', '#ffd9a0'],
    ['#e8e2d4', '#0d3b4c', 'VICE VERSA', 'MOTORS · THIS WAY', '#c0392b'],
    ['#f2b705', '#1c1c1c', 'DUNE BUGGY', 'ELECTRIC · 0 TO BEACH IN 3S', '#1c1c1c'],
    ['#27543c', '#ffe9a8', 'HOTEL LUME', 'ROOMS OVERLOOKING THE BAY', '#ffffff'],
    ['#571f3d', '#ffb3d9', 'UNDERTOW', 'LIVE MUSIC · CANYON DISTRICT', '#ffffff'],
    ['#123c2a', '#bfe8c8', 'GO FURTHER', 'VESPERA OUTDOORS OUTFITTERS', '#ffffff'],
    ['#8a2f22', '#ffe6b0', 'TIDAL BURGER', 'NOW WITH SEA SALT FRIES', '#ffffff'],
  ]
  return canvasTexture(2048, 1024, c => {
    c.textAlign = 'center'; c.textBaseline = 'middle'
    ads.forEach(([bg, fg, title, sub], i) => {
      const x = (i % 4) * 512, y = Math.floor(i / 4) * 512
      c.fillStyle = bg; c.fillRect(x, y, 512, 512)
      c.fillStyle = fg
      c.beginPath(); c.arc(x + 400, y + 110, 62, 0, Math.PI * 2); c.fill()
      c.fillRect(x + 36, y + 400, 440, 10)
      c.fillStyle = fg
      c.font = '700 92px "Barlow Condensed"'
      c.fillText(title, x + 256, y + 210, 470)
      c.font = '700 40px "Barlow Condensed"'
      c.fillText(sub, x + 256, y + 300, 460)
      c.strokeStyle = fg; c.lineWidth = 6; c.strokeRect(x + 10, y + 10, 492, 492)
    })
  })
}

/** Business and road-sign cells, 4×4 grid of 512×256. */
function signsTexture() {
  const cells: [string, string, string, string][] = [
    ['#0a3f3a', '#ffb347', 'VESPERA FUEL', '24 HOURS · DIESEL · EV'],
    ['#eef2f2', '#1256a0', 'ST LUME GENERAL', 'EMERGENCY · OPEN'],
    ['#8a2018', '#ffffff', 'ENGINE COMPANY 7', 'VESPERA FIRE DEPT'],
    ['#101d33', '#ffd76a', 'VICE VERSA MOTORS', 'NEW · USED · FINANCE'],
    ['#e9b10c', '#141414', 'MERIDIAN TOWER', 'HARD HAT AREA'],
    ['#14425e', '#ffffff', 'PORTO LUME TERMINAL', 'CONTAINERS · CRANES · CUSTOMS'],
    ['#d94f30', '#ffffff', 'TACO MAR', 'FISH TACOS · LIME · SALT'],
    ['#1f8a70', '#ffffff', 'NOODLE BOX', 'HAND-PULLED · HOT BROTH'],
    ['#e86a92', '#ffffff', 'GELATO LUME', 'BOARDSIDE · DAILY'],
    ['#f2e3c2', '#7a3b18', 'SANDWICHES', 'BOARDWALK DELI'],
    ['#3d2b1f', '#ffe9c4', 'COFFEE · JUICE', 'FROM SUNRISE'],
    ['#1256a0', '#ffffff', 'PARKING', 'OPEN · PAY AT KIOSK'],
    ['#f2f2f2', '#141414', 'SPEED LIMIT', '35'],
    ['#f2f2f2', '#141414', 'SPEED LIMIT', '25'],
    ['#b01e24', '#ffffff', 'STOP', ''],
    ['#e8e2d4', '#0a3f3a', 'V · VESPER LINE', 'BUS STOP'],
  ]
  return canvasTexture(2048, 1024, c => {
    c.textAlign = 'center'; c.textBaseline = 'middle'
    cells.forEach(([bg, fg, title, sub], i) => {
      const x = (i % 4) * 512, y = Math.floor(i / 4) * 256
      c.fillStyle = bg; c.fillRect(x, y, 512, 256)
      if (i === 14) { // stop octagon inside its cell
        c.beginPath()
        for (let k = 0; k < 8; k++) {
          const a = k * Math.PI / 4 + Math.PI / 8
          const px = x + 256 + Math.cos(a) * 104, py = y + 128 + Math.sin(a) * 104
          k ? c.lineTo(px, py) : c.moveTo(px, py)
        }
        c.closePath(); c.fill()
      }
      if (i === 1) { c.fillStyle = '#c22a2a'; c.fillRect(x + 238, y + 22, 36, 100); c.fillRect(x + 206, y + 54, 100, 36) }
      c.fillStyle = fg
      c.font = '700 64px "Barlow Condensed"'
      const big = i >= 12
      c.fillText(title, x + 256, y + (big ? 74 : sub ? 104 : 128), 480)
      if (sub) { c.font = '700 34px "Barlow Condensed"'; c.fillText(sub, x + 256, y + 176, 460) }
      c.strokeStyle = fg; c.lineWidth = 4; c.strokeRect(x + 8, y + 8, 496, 240)
    })
  })
}

function gantryTexture() {
  const rows: [string, string][] = [
    ['VESPERA BAY', 'CANYON DISTRICT · KEEP LEFT'],
    ['THE HEIGHTS', 'LANTERN BLVD · IRONWORKS RD'],
    ['PORTO LUME', 'DOCKS · CITY CENTRE'],
    ['LUME BEACH', 'PIER · MARINA'],
    ['RACE BRIDGES', 'ALL ROUTES'],
    ['CANYON DISTRICT', 'THE MERIDIAN · THEATRE ST'],
  ]
  return canvasTexture(1024, 768, c => {
    c.textAlign = 'center'; c.textBaseline = 'middle'
    rows.forEach(([a, b], i) => {
      const y = i * 128
      c.fillStyle = '#0d5c34'; c.fillRect(0, y, 1024, 128)
      c.strokeStyle = '#ffffff'; c.lineWidth = 5; c.strokeRect(6, y + 6, 1012, 116)
      c.fillStyle = '#ffffff'
      c.font = '700 58px "Barlow Condensed"'; c.fillText(a, 512, y + 48, 960)
      c.font = '700 32px "Barlow Condensed"'; c.fillText(b, 512, y + 96, 940)
    })
  })
}

const cellUV = (col: number, row: number, cols: number, rows: number): [number, number, number, number] =>
  [col / cols, 1 - (row + 1) / rows, (col + 1) / cols, 1 - row / rows]

const LETTERS: Record<string, string[]> = {
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
}

export class LandmarksView {
  readonly root = new T.Group()
  private trainUnits: T.Group[] = []
  constructor(city: City, m: Materials) {
    const steel = new Batch(m.metal), solid = new Batch(m.solid), concrete = new Batch(m.concrete)
    const timber = new Batch(m.planks), glass = new Batch(m.buildingGlass), fabric = new Batch(m.fabric)
    const adsMat = new T.MeshBasicMaterial({ map: adsTexture(), vertexColors: true })
    const signsMat = new T.MeshBasicMaterial({ map: signsTexture(), vertexColors: true })
    const gantryMat = new T.MeshBasicMaterial({ map: gantryTexture(), vertexColors: true })
    const ads = new Batch(adsMat), signs = new Batch(signsMat), gant = new Batch(gantryMat)
    const W = 0xffffff

    const panel = (b: Batch, x: number, y: number, z: number, yaw: number, w: number, h: number,
      uv: [number, number, number, number], color: number = W) => {
      b.frame(x, y, z, yaw); b.panel(0, 0, 0, w, h, color, uv[0], uv[1], uv[2], uv[3]); b.frame()
    }
    const signCell = (i: number) => cellUV(i % 4, Math.floor(i / 4), 4, 4)

    // (A distant ridge ring was tried here and removed: at this map scale
    // its facets read as floating slabs against the sea horizon. The fogged
    // sky horizon carries the backdrop better.)

    // ---- Hillside VESPERA letters on the east Heights slope, facing the city.
    // Their own fog-free batch: at city distances the exp2 fog would wash
    // the sign to nothing, which rather defeats having one.
    {
      const letters = new Batch(new T.MeshLambertMaterial({ vertexColors: true, fog: false }))
      const word = 'VESPERA', cell = 3.3, step = 20.5
      let z = -552
      for (const ch of word) {
        const rows = LETTERS[ch]
        const gy = terrainHeight(1052, z + 7)
        for (let r = 0; r < 7; r++) for (let ccol = 0; ccol < 5; ccol++) {
          if (rows[r][ccol] !== '1') continue
          letters.box(1052, gy + (6 - r) * cell - 1.3, z + ccol * cell, 1.9, cell - .3, cell - .3, 0xf0eee4)
        }
        z += step
      }
      letters.finish(this.root, { cast: false, receive: false, name: 'Hillside sign' })
    }

    // ---- Billboards: freestanding on poles, plus rooftop boards downtown.
    for (const b of billboards) {
      const gy = groundAt(b.x, b.z), cy = gy + b.base + b.h / 2
      const hx = Math.cos(b.yaw), hz = -Math.sin(b.yaw)
      steel.frame(b.x, cy, b.z, b.yaw)
      steel.box(0, 0, -.22, b.w + .5, b.h + .5, .3, 0x3a464c)
      steel.frame()
      panel(ads, b.x, cy, b.z, b.yaw, b.w, b.h, cellUV(b.ad % 4, Math.floor(b.ad / 4), 4, 2))
      panel(ads, b.x, cy, b.z, b.yaw + PI, b.w, b.h, cellUV((b.ad + 3) % 4, Math.floor(((b.ad + 3) % 8) / 4), 4, 2))
      for (const s of [-1, 1]) steel.box(b.x + hx * s * b.w * .3, gy + b.base / 2, b.z + hz * s * b.w * .3, .5, b.base + .4, .5, 0x46525a)
    }
    {
      const towers = city.buildings.filter(b => b.style === 'tower' && b.h > 65).sort((a, b) => b.h - a.h).slice(0, 5)
      towers.forEach((b, i) => {
        const yaw = b.face === 1 ? PI / 2 : -PI / 2
        const w = Math.min(19, b.d * .72), cy = b.y + b.h + 3.4
        const x = b.x + b.face * (b.w / 2 + .4)
        steel.box(b.x, b.y + b.h + 1.2, b.z, .5, 2.4, .5, 0x3a464c)
        steel.frame(x, cy, b.z, yaw); steel.box(0, 0, -.22, w + .5, 5, .3, 0x3a464c); steel.frame()
        panel(ads, x, cy, b.z, yaw, w, 4.5, cellUV((i + 2) % 4, Math.floor((i + 2) % 8 / 4), 4, 2))
        panel(ads, x, cy, b.z, yaw + PI, w, 4.5, cellUV((i + 5) % 4, Math.floor((i + 5) % 8 / 4), 4, 2))
      })
    }

    // ---- Highway gantry sign bridges.
    for (const g of gantries) {
      const gy = groundAt(g.x, g.z), by = gy + 6.2
      steel.frame(g.x, by, g.z, g.yaw)
      steel.box(0, 0, 0, 19.4, .55, .4, 0x39464e)
      steel.box(0, .5, 0, 19.4, .3, .3, 0x39464e)
      steel.frame()
      const hx = Math.cos(g.yaw), hz = -Math.sin(g.yaw)
      for (const s of [-1, 1]) {
        const px = g.x + hx * s * 9.6, pz = g.z + hz * s * 9.6
        steel.box(px, groundAt(px, pz) + 3.2, pz, .55, 6.4, .55, 0x39464e)
      }
      const side = Math.sin(g.yaw) > .5 || Math.cos(g.yaw) < -.5 ? 1 : -1
      void side
      const uvA = cellUV(0, g.label % 6, 1, 6), uvB = cellUV(0, (g.label + 2) % 6, 1, 6)
      panel(gant, g.x - hx * 4.6, by - 1.15, g.z - hz * 4.6, g.yaw, 10.5, 1.75, uvA)
      panel(gant, g.x - hx * 4.6, by - 1.15, g.z - hz * 4.6, g.yaw + PI, 10.5, 1.75, uvA)
      panel(gant, g.x + hx * 5.4, by - 1.15, g.z + hz * 5.4, g.yaw, 8, 1.75, uvB)
      panel(gant, g.x + hx * 5.4, by - 1.15, g.z + hz * 5.4, g.yaw + PI, 8, 1.75, uvB)
    }

    const buildLot = (key: string, fn: (lot: Lot) => void) => { const l = lotOf(key); if (l) fn(l) }

    // ---- Fuel station.
    buildLot('gas', lot => {
      const y = lot.y, frontX = lot.x + lot.face * lot.w / 2
      const shopX = lot.x - lot.face * 3
      solid.box(shopX, y + 2.6, lot.z, lot.w - 6, 5.2, lot.d - 2, 0xd8d2c2)
      solid.box(shopX, y + 5.35, lot.z, lot.w - 4.6, .3, lot.d - .6, 0x0e5a4e)
      const yaw = lot.face === 1 ? PI / 2 : -PI / 2
      const shopFront = shopX + lot.face * (lot.w - 6) / 2
      panel(glass, shopFront + lot.face * .06, y + 1.55, lot.z, yaw, lot.d * .82, 2.9, [0, 0, 1, 1], 0x27383f)
      panel(signs, shopFront + lot.face * .08, y + 4.45, lot.z, yaw, lot.d * .82, 1.35, signCell(0))
      const canX = frontX + lot.face * 2.4
      steel.box(canX, y + 4.62, lot.z, 5.4, .34, lot.d * .74, 0xe8e2d8)
      steel.box(canX + lot.face * 2.72, y + 4.5, lot.z, .16, .6, lot.d * .74, 0xf2a13a)
      for (const dz of [-lot.d * .28, 0, lot.d * .28]) {
        solid.box(canX, y + .72, lot.z + dz, 1.1, 1.44, .55, 0xc22e24)
        solid.box(canX + lot.face * .4, y + 1.05, lot.z + dz, .3, .5, .4, 0x27383f)
        for (const cx of [lot.face * 4.6, lot.face * .6])
          steel.box(shopFront + cx, y + 2.25, lot.z + dz, .3, 4.5, .3, 0x8a9498)
      }
      const totemX = frontX + lot.face * 4.9, totemZ = lot.z - lot.d * .44
      steel.box(totemX, y + 1.7, totemZ, .22, 3.4, .22, 0x39464e)
      panel(signs, totemX, y + 2.9, totemZ, yaw, 1.7, .85, signCell(0))
      panel(signs, totemX, y + 2.9, totemZ, yaw + PI, 1.7, .85, signCell(0))
    })

    // ---- Hospital.
    buildLot('hospital', lot => {
      const y = lot.y
      solid.box(lot.x, y + 5.5, lot.z, lot.w, 11, lot.d, 0xe9e6da)
      const yaw = lot.face === 1 ? PI / 2 : -PI / 2
      const frontX = lot.x + lot.face * lot.w / 2
      for (let f = 0; f < 3; f++)
        panel(glass, frontX + lot.face * .06, y + 2.1 + f * 3.2, lot.z, yaw, lot.d * .86, 1.9, [0, 0, 1, 1], 0x33505c)
      panel(signs, frontX + lot.face * .08, y + 9.9, lot.z, yaw, lot.d * .8, 1.7, signCell(1))
      const canX = frontX + lot.face * 2.6
      steel.box(canX, y + 3.65, lot.z, 5.2, .28, 9, 0xc22a2a)
      panel(signs, canX + lot.face * .1, y + 3.1, lot.z, yaw, 8.6, .9, signCell(1))
      const towerX = lot.x - lot.face * lot.w * .3
      solid.box(towerX, y + 12.4, lot.z, 3.4, 2.2, 3.4, 0xdcd6c6)
      solid.box(towerX, y + 13.4, lot.z, 1.5, .25, 1.5, 0xc22a2a)
    })

    // ---- Fire station.
    buildLot('fire', lot => {
      const y = lot.y
      solid.box(lot.x, y + 3.25, lot.z, lot.w, 6.5, lot.d, 0x9a5a44)
      const yaw = lot.face === 1 ? PI / 2 : -PI / 2
      const frontX = lot.x + lot.face * lot.w / 2
      panel(solid, frontX + lot.face * .06, y + 2.1, lot.z + lot.d * .12, yaw, 8.4, 4.2, [0, 0, 1, 1], 0x3c3430)
      panel(signs, frontX + lot.face * .08, y + 5.6, lot.z, yaw, lot.d * .8, 1.4, signCell(2))
      const towerX = lot.x - lot.face * lot.w * .32, towerZ = lot.z - lot.d * .3
      solid.box(towerX, y + 6.25, towerZ, 6, 12.5, 7, 0xa86a4e)
      panel(glass, towerX + lot.face * 3.04, y + 10.6, towerZ, yaw, 4.6, 1.6, [0, 0, 1, 1], 0x27383f)
      steel.tube([frontX + lot.face * 6, y, lot.z - lot.d * .42], [frontX + lot.face * 6, y + 8, lot.z - lot.d * .42], .05, 0x8a9498, 6)
      for (let i = 0; i < 3; i++) solid.box(frontX + lot.face * 6.42, y + 7.4 - i * .34, lot.z - lot.d * .42, .02, .3, 1.5, i % 2 ? 0xe8e2d4 : 0xc22a2a)
    })

    // ---- Dealership: glass showroom, sign band, display cars nose-out.
    buildLot('dealership', lot => {
      const y = lot.y
      const showX = lot.x - lot.face * lot.w * .22
      solid.box(showX, y + 2.4, lot.z, lot.w * .55, 4.8, lot.d, 0xd8d4cc)
      const yaw = lot.face === 1 ? PI / 2 : -PI / 2
      panel(glass, showX + lot.face * lot.w * .275 + lot.face * .06, y + 1.9, lot.z, yaw, lot.d * .92, 3.4, [0, 0, 1, 1], 0x2c424c)
      panel(signs, showX + lot.face * lot.w * .275 + lot.face * .08, y + 4.15, lot.z, yaw, lot.d * .92, 1.2, signCell(3))
      const carAt = (x: number, z: number, paint: number) => {
        solid.box(x, y + .58, z, 1.85, .62, 4.5, paint)
        glass.box(x, y + 1.12, z - .15, 1.66, .52, 2.1, 0x22363e)
        solid.box(x, y + .95, z + 2.05, 1.8, .3, .8, paint)
        for (const dz of [-1.45, 1.45]) {
          const b = new Batch(m.solid)
          b.tube([-0.88, y + .34, z + dz], [0.88, y + .34, z + dz], .34, 0x17181a, 10)
          b.finish(this.root, { cast: false })
          void b
        }
      }
      const paints = [0xc12f41, 0x2456a8, 0xe8b13a]
      for (let i = 0; i < 3; i++) carAt(lot.x + lot.face * (lot.w / 2 - 2.2), lot.z - lot.d * .3 + i * lot.d * .3, paints[i])
    })

    // ---- Construction site.
    buildLot('construction', lot => {
      const y = lot.y
      const x0 = lot.x - lot.w / 2, x1 = lot.x + lot.w / 2, z0 = lot.z - lot.d / 2, z1 = lot.z + lot.d / 2
      for (let lvl = 0; lvl < 3; lvl++)
        concrete.box(lot.x, y + 3.4 * (lvl + 1) - .18, lot.z, lot.w - 5, .36, lot.d - 5, 0xb8b2a4)
      for (const fx of [-1, 0, 1]) for (const fz of [-1, 0, 1])
        concrete.box(lot.x + fx * (lot.w / 2 - 4), y + 5.1, lot.z + fz * (lot.d / 2 - 4), .55, 10.2, .55, 0xa8a294)
      // Hoarding with a gate gap on the street side.
      const fence = (x: number, z: number, w: number, d: number) => timber.box(x, y + 1.1, z, w, 2.2, d, 0x8a6a44)
      fence((x0 + x1) / 2, z0, lot.w, .16); fence((x0 + x1) / 2, z1, lot.w, .16)
      fence(x0, (z0 + z1) / 2, .16, lot.d)
      fence(x1, z0 + lot.d * .16, .16, lot.d * .32); fence(x1, z1 - lot.d * .16, .16, lot.d * .32)
      panel(signs, x0 - .12, y + 1.5, lot.z - lot.d * .3, -PI / 2, 7, 1.5, signCell(4))
      // Tower crane at the north-west corner.
      const cxp = x0 + 3.4, czp = z0 + 3.4, topY = y + 26
      for (const dx of [-0.8, 0.8]) for (const dz of [-0.8, 0.8])
        steel.tube([cxp + dx, y, czp + dz], [cxp + dx, topY, czp + dz], .09, 0xd8a41e, 5)
      for (let ly = y + 3; ly < topY; ly += 3.4) steel.box(cxp, ly, czp, 1.9, .18, 1.9, 0xd8a41e)
      steel.frame(cxp, topY, czp, -.55)
      steel.box(11, 0, 0, 22, .5, .6, 0xd8a41e)
      steel.box(-3.4, -.2, 0, 6.8, .5, .6, 0xd8a41e)
      steel.box(-6.2, -.8, 0, 1.4, 1.8, 1.1, 0x5a5e62)
      steel.box(1.2, -.7, .55, 1.6, 1.4, .24, 0x39464e)
      steel.frame()
      steel.tube([cxp + Math.cos(-.55) * 15, topY - .3, czp - Math.sin(-.55) * 15], [cxp + Math.cos(-.55) * 15, y + 13, czp - Math.sin(-.55) * 15], .035, 0x222222, 4)
      timber.box(cxp + Math.cos(-.55) * 15, y + 12.4, czp - Math.sin(-.55) * 15, 3.4, 1.1, 1.4, 0x8a6a44)
      // Excavator + dirt piles + site cabin.
      const ex = lot.x + lot.w * .18, ez = lot.z + lot.d * .18
      solid.box(ex, y + .45, ez, 3.2, .9, .8, 0x2c2c2c)
      solid.box(ex - 1.3, y + .45, ez, .8, .9, 3.2, 0x3a3a3a)
      solid.box(ex, y + 1.35, ez, 2.2, .9, 2.8, 0xe8a41c)
      glass.box(ex - .5, y + 1.9, ez - .8, 1.1, .7, 1.1, 0x22363e)
      steel.tube([ex, y + 1.8, ez - 1.4], [ex - 1.8, y + 3.2, ez - 2.6], .22, 0xe8a41c, 6)
      steel.tube([ex - 1.8, y + 3.2, ez - 2.6], [ex - 2.6, y + .5, ez - 3.6], .16, 0xd89418, 6)
      solid.box(ex - 2.7, y + .5, ez - 3.8, 1.1, .7, 1.2, 0x4a4d4a)
      for (const [px, pz, r] of [[lot.x - lot.w * .3, lot.z + lot.d * .3, 2.2], [lot.x + lot.w * .3, lot.z - lot.d * .32, 1.7]] as const)
        solid.tube([px, y, pz], [px, y + r * .72, pz], r, 0x7a6248, 10, .12)
      solid.box(x1 - 3.4, y + 1.45, z1 - 3, 4.6, 2.9, 3, 0xe8e6da)
    })

    // ---- Open parking lot paint + sign.
    buildLot('parking', lot => {
      const y = terrainHeight(lot.x, lot.z) + CURB
      for (let i = 0; i <= 8; i++) {
        const x = lot.x - lot.w * .38 - 1.35 + i * (parkStep(lot))
        for (const dz of [-lot.d * .27, lot.d * .27])
          solid.box(x, y + .012, lot.z + dz, .13, .024, 5.4, 0xe8e4d8)
      }
      const px = lot.x + lot.w / 2 - 1.5, pz = lot.z - lot.d / 2 + 2
      steel.box(px, y + 1.5, pz, .16, 3, .16, 0x46525a)
      panel(signs, px, y + 2.5, pz, -PI / 2, 2.2, 1.1, signCell(11))
      panel(signs, px, y + 2.5, pz, PI / 2, 2.2, 1.1, signCell(11))
    })

    function parkStep(lot: Lot) { return lot.w * .76 / 7 }

    // ---- Port: gantry cranes, container stacks, a berthed freighter.
    for (const c of portCranes) {
      const gy = groundAt(c.x, c.z)
      for (const dx of [-4.2, 4.2]) for (const dz of [-5, 5])
        steel.box(c.x + dx, gy + 13, c.z + dz, .8, 26, .8, 0x2e6da4)
      steel.box(c.x, gy + 25.6, c.z - 5, 9.6, 1.2, .8, 0x2e6da4)
      steel.box(c.x, gy + 25.6, c.z + 5, 9.6, 1.2, .8, 0x2e6da4)
      steel.box(c.x + 11, gy + 25.2, c.z, 31, 1, 1.2, 0x2e6da4)
      steel.box(c.x - 6, gy + 25.2, c.z, 6, 1, 1.2, 0x2e6da4)
      glass.box(c.x + 3, gy + 23.4, c.z + 1.2, 2, 1.6, 1.6, 0x22363e)
      steel.tube([c.x + 21, gy + 24.8, c.z], [c.x + 21, gy + 9, c.z], .04, 0x222222, 4)
      solid.box(c.x + 21.5, gy + 7.6, c.z, 2.6, 2.6, 12, 0xb5502e)
    }
    for (const s of containerStacks) {
      const gy = groundAt(s.x, s.z)
      solid.box(s.x, gy + s.y + s.h / 2, s.z, s.w, s.h, s.d, s.paint)
      solid.box(s.x, gy + s.y + s.h + .06, s.z, s.w + .2, .12, s.d + .2, 0x2c2c2c)
    }
    {
      const gy = groundAt(1036, 362)
      solid.box(1036, gy + 1.7, 362, 8, 3.4, 6, 0xd8d2c2)
      panel(signs, 1032, gy + 2.2, 362, -PI / 2, 5.4, 1.2, signCell(5))
      // Berthed freighter east of the quay.
      const hullY = -1.05
      solid.box(1125, hullY + 2.6, 420, 15, 6.5, 105, 0x6e2a20)
      solid.box(1125, hullY + 6.1, 420, 13.4, .5, 100, 0x39464e)
      solid.box(1125, hullY + 9, 378, 11, 5, 12, 0xe8e6da)
      solid.box(1125, hullY + 12.4, 378, 9, 1.8, 9, 0x2e6da4)
      for (let i = 0; i < 5; i++) solid.box(1125, hullY + 7.6, 402 + i * 12, 11, 2.6, 10, [0xb5502e, 0x2e6da4, 0x3f8a5f, 0xc7a23a, 0x7a4a8a][i])
    }

    // ---- Boardwalk food trucks and kiosks.
    for (const t of foodTrucks) {
      const gy = groundAt(t.x, t.z)
      solid.frame(t.x, gy, t.z, t.yaw)
      solid.box(0, 1.75, -.4, 2.3, 2.3, 5.6, t.paint)
      solid.box(0, 1.15, 3.1, 2.2, 1.1, 1.8, t.paint)
      glass.box(0, 1.65, 3.4, 2.0, .8, .5, 0x22363e)
      solid.box(0, 3.0, -.4, 2.0, .3, 2.2, 0xdad4c6)
      solid.frame()
      const sideYaw = t.yaw + PI / 2, sx = Math.sin(sideYaw), sz = Math.cos(sideYaw)
      panel(solid, t.x + sx * 1.18, gy + 1.9, t.z + sz * 1.18, sideYaw, 3.6, 1.1, [0, 0, 1, 1], 0x1e2a30)
      panel(signs, t.x + sx * 1.22, gy + 2.75, t.z + sz * 1.22, sideYaw, 3.4, .85, signCell(6 + t.label))
      steel.box(t.x + sx * 1.5, gy + 2.5, t.z + sz * 1.5, 1.8, .08, 3.8, 0xe8e2d4)
      for (const dz of [-2.2, 2.2]) {
        const b = new Batch(m.solid)
        b.tube([t.x - .95, gy + .38, t.z + dz], [t.x + .95, gy + .38, t.z + dz], .38, 0x17181a, 10)
        b.finish(this.root, { cast: false })
      }
    }
    for (const k of kiosks) {
      const gy = groundAt(k.x, k.z)
      solid.box(k.x, gy + 1.3, k.z, 3.2, 2.6, 4.4, 0xf0e8da)
      panel(solid, k.x - 1.62, gy + 1.35, k.z, -PI / 2, 3.6, 1.5, [0, 0, 1, 1], 0x27383f)
      for (let i = 0; i < 6; i++)
        solid.box(k.x - 1.9, gy + 2.85, k.z - 1.9 + i * .76, .9, .1, .72, i % 2 ? 0xe8e2d4 : 0xc22a2a)
      panel(signs, k.x - 1.64, gy + 2.4, k.z, -PI / 2, 3.8, .95, signCell(k.label === 0 ? 8 : k.label === 1 ? 9 : 10))
    }

    // ---- Speed signs and bus shelters.
    layouts.speedSigns.forEach((s, i) => {
      const gy = groundAt(s.x, s.z)
      steel.box(s.x, gy + 1.35, s.z, .13, 2.7, .13, 0x6a7378)
      const cell = signCell(i % 3 ? 13 : 12)
      panel(signs, s.x, gy + 2.25, s.z, s.yaw, .95, 1.15, cell)
      panel(signs, s.x, gy + 2.25, s.z, s.yaw + PI, .95, 1.15, cell)
    })
    for (const sh of layouts.shelters) {
      const gy = groundAt(sh.x, sh.z), yaw = sh.yaw - PI / 2
      solid.frame(sh.x, gy, sh.z, yaw)
      solid.box(-1.65, 1.25, -.8, .14, 2.5, .14, 0x39464e)
      solid.box(1.65, 1.25, -.8, .14, 2.5, .14, 0x39464e)
      solid.box(0, 2.52, -.2, 4.1, .12, 1.9, 0x2e5a52)
      timber.box(0, .62, -.45, 3.2, .09, .55, 0x8a6a44)
      solid.frame()
      glass.frame(sh.x, gy, sh.z, yaw)
      glass.panel(0, 1.3, -.82, 3.5, 2.1, 0x39505a)
      glass.frame()
      panel(signs, sh.x, gy + 1.9, sh.z, yaw, 1, 1, signCell(15))
      panel(signs, sh.x, gy + 1.9, sh.z, yaw + PI, 1, 1, signCell(15))
    }

    // ---- North-shore freight line: rails, sleepers, canal trestle, crossbucks.
    {
      const rail = new Batch(m.metal), wood = new Batch(m.planks)
      for (let x = -180; x < 1220; x += 1.5) {
        const y = terrainHeight(x, TRACK_Z) + CURB
        wood.box(x, y + .07, TRACK_Z, .3, .14, 2.5, 0x4a3826)
      }
      for (let x = -180; x < 1216; x += 16) {
        for (const off of [-0.75, 0.75]) {
          const y0 = terrainHeight(x, TRACK_Z) + CURB + .22, y1 = terrainHeight(x + 16, TRACK_Z) + CURB + .22
          rail.tube([x, y0, TRACK_Z + off], [x + 16, y1, TRACK_Z + off], .05, 0x9aa2a8, 5)
        }
      }
      for (let x = 424; x < 556; x += 12) {
        const y = terrainHeight(x, TRACK_Z) + CURB
        steel.box(x, (y - 2) / 2, TRACK_Z - 1.1, .5, y + 2, .5, 0x39464e)
        steel.box(x, (y - 2) / 2, TRACK_Z + 1.1, .5, y + 2, .5, 0x39464e)
      }
      for (const ax of [0, 90, 188, 296, 393, 584, 672, 780, 896, 1028]) {
        for (const dir of [-1, 1]) {
          const x = ax + dir * 10.2, z = TRACK_Z - 3.2
          const gy = groundAt(x, z)
          steel.box(x, gy + 2.1, z, .14, 4.2, .14, 0x6a7378)
          panel(signs, x, gy + 3.9, z, dir === 1 ? -PI / 2 : PI / 2, 1.5, .42, signCell(14))
        }
      }
      rail.finish(this.root, { cast: false, name: 'Rails' })
      steel.finish(this.root, { cast: false, name: 'Landmark steel' })
      wood.finish(this.root, { cast: false, name: 'Sleepers' })
    }

    // ---- The freight train itself: locomotive + five container flats.
    {
      const makeUnit = (kind: 'loco' | number) => {
        const g = new T.Group()
        const body = new Batch(m.solid), det = new Batch(m.metal), gl = new Batch(m.buildingGlass)
        if (kind === 'loco') {
          body.box(0, 2.1, 0, 17, 2.6, 2.9, 0x24506e)
          body.box(-6.2, 3.9, 0, 4.6, 1.5, 2.7, 0x24506e)
          body.box(4.8, 3.5, 0, 5.4, .8, 2.8, 0xf2a13a)
          gl.box(-6.2, 4.0, 0, 4.0, .9, 2.5, 0x22363e)
          det.box(0, .75, 0, 15.5, 1.0, 2.5, 0x222426)
          body.box(-8.6, 2.2, 0, .8, 2.2, 2.9, 0xd8d2c2)
        } else {
          const paints = [0xb5502e, 0x2e6da4, 0x3f8a5f, 0xc7a23a, 0x7a4a8a]
          det.box(0, 1.0, 0, 16.5, .7, 2.6, 0x2c2e30)
          body.box(0, 2.6, 0, 15.5, 2.6, 2.55, paints[kind % paints.length])
        }
        for (const bx of [-6.4, 6.4]) for (const bz of [-1.05, 1.05])
          det.tube([bx - .9, .42, bz], [bx + .9, .42, bz], .42, 0x17181a, 10)
        body.finish(g, { cast: true }); det.finish(g, { cast: false }); gl.finish(g, { cast: false })
        this.root.add(g)
        return g
      }
      this.trainUnits = [makeUnit('loco'), makeUnit(0), makeUnit(1), makeUnit(2), makeUnit(3), makeUnit(4)]
    }

    solid.finish(this.root, { cast: true, name: 'Landmarks' })
    concrete.finish(this.root, { cast: true, name: 'Landmark concrete' })
    timber.finish(this.root, { cast: true, name: 'Landmark timber' })
    glass.finish(this.root, { cast: false, name: 'Landmark glass' })
    fabric.finish(this.root, { cast: false, name: 'Landmark fabric' })
    ads.finish(this.root, { cast: false, name: 'Billboards' })
    signs.finish(this.root, { cast: false, name: 'Landmark signs' })
    gant.finish(this.root, { cast: false, name: 'Gantry signs' })
  }

  update(g: { time: number }) {
    const speed = 13
    const head = -260 + ((g.time * speed) % 1560)
    this.trainUnits.forEach((u, i) => {
      const cx = head - i * 19
      const y = terrainHeight(cx, TRACK_Z) + CURB + .28
      const slope = Math.atan2(terrainHeight(cx + 7, TRACK_Z) - terrainHeight(cx - 7, TRACK_Z), 14)
      u.position.set(cx, y, TRACK_Z)
      u.rotation.set(0, 0, slope)
    })
  }
}
