import * as T from 'three'
import { clamp } from '../core/math'
import type { Game } from '../sim/game'
import type { Flight } from '../sim/flight'
import type { Bike } from '../sim/motorcycles'
import type { Board } from '../sim/surf'
import { boardDocks } from '../world/surf'
import { models } from '../sim/vehicle'
import type { Materials } from './materials'
import { bikeModel } from './bike-model'
import { bikeFrame, forkTurn } from './bike-pose'
import { tourHelicopter } from './aircraft-model'
import { aircraftFrame } from './pilot'
import { skimmer } from './skimmer'
import { boardFrame } from './surf-pose'
import type { RemotePeer } from '../net/remotes'

/**
 * Meshes for remote players that the single-player renderers don't own:
 * nameplates for everyone, plus the motorcycle, helicopter and surfboard
 * bodies (their cars and on-foot walkers come from Cars/People). Models
 * are the game's own builders, so remote vehicles match the local ones.
 */

interface Plate { sprite: T.Sprite; key: string }
interface BikeEntry { wrap: T.Group; model: ReturnType<typeof bikeModel>; kind: string; colour: number }
interface HeliEntry { craft: ReturnType<typeof tourHelicopter>; shadow: T.Mesh }
interface Entry {
  plate: Plate | null
  bike: BikeEntry | null
  heli: HeliEntry | null
  board: T.Group | null
}

function plateTexture(name: string, color: number): T.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 256; canvas.height = 64
  const c = canvas.getContext('2d')!
  const hex = '#' + color.toString(16).padStart(6, '0')
  c.fillStyle = hex
  c.beginPath()
  c.roundRect(28, 10, 200, 44, 22)
  c.fill()
  c.fillStyle = 'rgba(0,0,0,.28)'
  c.beginPath(); c.roundRect(28, 38, 200, 16, 8); c.fill()
  c.fillStyle = '#ffffff'
  c.font = '800 27px Archivo, Arial, sans-serif'
  c.textAlign = 'center'; c.textBaseline = 'middle'
  c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = 3
  c.fillText(name.slice(0, 16), 128, 33)
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 2
  return texture
}

function rider(color: number): T.Group {
  const group = new T.Group()
  const shirt = new T.MeshLambertMaterial({ color })
  const dark = new T.MeshLambertMaterial({ color: 0x23262b })
  const skin = new T.MeshLambertMaterial({ color: 0xa66947 })
  const torso = new T.Mesh(new T.CapsuleGeometry(.165, .42, 4, 10), shirt)
  torso.position.set(0, 1.02, .1)
  torso.rotation.x = -.52
  torso.castShadow = true
  const head = new T.Mesh(new T.SphereGeometry(.115, 12, 10), skin)
  head.position.set(0, 1.38, -.12)
  head.castShadow = true
  const helmet = new T.Mesh(new T.SphereGeometry(.125, 12, 10, 0, Math.PI * 2, 0, Math.PI * .55), shirt)
  helmet.position.copy(head.position).y += .015
  group.add(torso, head, helmet)
  for (const s of [-1, 1]) {
    const arm = new T.Mesh(new T.CapsuleGeometry(.05, .34, 3, 8), shirt)
    arm.position.set(s * .2, 1.08, -.14)
    arm.rotation.set(-1.05, 0, s * .35)
    const leg = new T.Mesh(new T.CapsuleGeometry(.065, .36, 3, 8), dark)
    leg.position.set(s * .16, .62, .18)
    leg.rotation.set(-.5, 0, s * .22)
    group.add(arm, leg)
  }
  return group
}

export class RemoteView {
  readonly root = new T.Group()
  private entries = new Map<string, Entry>()

  constructor(private readonly m: Materials) {
    this.root.name = 'Remote players'
  }

  update(game: Game, peers: Iterable<RemotePeer>, now: number) {
    const seen = new Set<string>()
    const p = game.p
    for (const peer of peers) {
      seen.add(peer.id)
      const cur = peer.cur
      let entry = this.entries.get(peer.id)
      if (!entry) {
        entry = { plate: null, bike: null, heli: null, board: null }
        this.entries.set(peer.id, entry)
      }
      const plateKey = peer.name + '|' + peer.color
      if (!entry.plate || entry.plate.key !== plateKey) {
        entry.plate?.sprite.removeFromParent()
        entry.plate?.sprite.material.map?.dispose()
        entry.plate?.sprite.material.dispose()
        const sprite = new T.Sprite(new T.SpriteMaterial({
          map: plateTexture(peer.name, peer.color), transparent: true, depthWrite: false,
        }))
        sprite.scale.set(1.7, .425, 1)
        sprite.renderOrder = 20
        this.root.add(sprite)
        entry.plate = { sprite, key: plateKey }
      }
      const plate = entry.plate.sprite
      if (!cur) {
        plate.visible = false
        this.setModeVisible(entry, '', peer)
        continue
      }
      const d2 = (cur.x - p.x) ** 2 + (cur.z - p.z) ** 2
      const near = d2 < 170 * 170
      plate.visible = near
      if (plate.visible) {
        const lift = cur.mode === 'car' && cur.kind ? models[cur.kind].height + .95
          : cur.mode === 'heli' ? 4.7
          : cur.mode === 'bike' ? 2.15
          : 2.3
        plate.position.set(cur.x, cur.y + lift, cur.z)
        plate.material.opacity = clamp(1 - (Math.sqrt(d2) - 120) / 50, .15, 1)
      }
      this.setModeVisible(entry, cur.mode, peer)
      if (cur.mode === 'bike' && entry.bike) {
        const fake = {
          x: cur.x, y: cur.y, z: cur.z, h: cur.h, pitch: cur.pitch ?? 0,
          lean: cur.lean ?? 0, steer: cur.steer ?? 0, speed: cur.speed, kind: cur.bikeKind ?? 'cruiser',
        } as unknown as Bike
        bikeFrame(entry.bike.wrap, fake)
        const spin = cur.wheel ?? 0
        entry.bike.model.rear.rotation.x = -spin
        entry.bike.model.front.rotation.x = -spin
        const turn = -forkTurn(fake) * fake.steer
        entry.bike.model.fork.rotation.y = turn
        entry.bike.model.bars.rotation.y = turn
        entry.bike.model.brake.visible = cur.brake ?? false
        entry.bike.model.stand.visible = cur.speed < .2
      } else if (cur.mode === 'heli' && entry.heli) {
        const fake = { x: cur.x, y: cur.y, z: cur.z, h: cur.h, bank: cur.bank ?? 0, pitch: cur.pitch ?? 0 } as unknown as Flight
        aircraftFrame(entry.heli.craft.root, fake)
        entry.heli.craft.main.update(cur.rotor ?? now * .001, cur.rpm ?? 1)
        entry.heli.craft.tail.update(cur.fan ?? now * .001, cur.rpm ?? 1)
        const ground = game.city.ground(cur)
        entry.heli.shadow.visible = cur.y - ground < 60
        entry.heli.shadow.position.set(cur.x, ground + .04, cur.z)
        const fade = clamp(1 - (cur.y - ground) / 60, 0, 1)
        ;(entry.heli.shadow.material as T.MeshBasicMaterial).opacity = .34 * fade
        const s = 1 + clamp((cur.y - ground) / 40, 0, 1) * .5
        entry.heli.shadow.scale.set(s, s, 1)
      } else if (cur.mode === 'surf' && entry.board) {
        const fake = {
          x: cur.x, y: cur.y, z: cur.z, h: cur.h, pitch: cur.pitch ?? 0, roll: cur.roll ?? 0,
        } as unknown as Board
        boardFrame(entry.board, fake, -(cur.spin ?? 0))
      }
    }
    for (const [id, entry] of [...this.entries]) {
      if (seen.has(id)) continue
      this.setModeVisible(entry, '', undefined)
      entry.plate?.sprite.removeFromParent()
      entry.plate?.sprite.material.map?.dispose()
      entry.plate?.sprite.material.dispose()
      this.entries.delete(id)
    }
  }

  private setModeVisible(entry: Entry, mode: string, peer: RemotePeer | undefined) {
    const cur = peer?.cur
    // bike
    if (mode === 'bike' && cur) {
      const kind = cur.bikeKind ?? 'cruiser'
      const colour = cur.bikeColour ?? 0
      if (entry.bike && (entry.bike.kind !== kind || entry.bike.colour !== colour)) {
        entry.bike.wrap.removeFromParent()
        entry.bike = null
      }
      if (!entry.bike) {
        const model = bikeModel(this.m, kind, colour)
        const wrap = new T.Group()
        wrap.add(model.root, rider(peer!.color))
        this.root.add(wrap)
        entry.bike = { wrap, model, kind, colour }
      }
      entry.bike.wrap.visible = true
    } else if (entry.bike) entry.bike.wrap.visible = false
    // heli
    if (mode === 'heli') {
      if (!entry.heli) {
        const craft = tourHelicopter(this.m)
        const shadow = new T.Mesh(
          new T.CircleGeometry(3.4, 24),
          new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: .3, depthWrite: false }),
        )
        shadow.rotation.x = -Math.PI / 2
        shadow.renderOrder = 2
        this.root.add(craft.root, shadow)
        entry.heli = { craft, shadow }
      }
      entry.heli.craft.root.visible = true
    } else if (entry.heli) {
      entry.heli.craft.root.visible = false
      entry.heli.shadow.visible = false
    }
    // surfboard (the walker body comes from People)
    if (mode === 'surf' && cur) {
      if (!entry.board) {
        entry.board = skimmer(this.m, boardDocks[0])
        this.root.add(entry.board)
      }
      entry.board.visible = true
    } else if (entry.board) entry.board.visible = false
  }
}
