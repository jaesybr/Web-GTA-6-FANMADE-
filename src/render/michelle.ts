import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { accessLayout } from '../sim/access'
import { seatAnchor } from './driver-pose'
import { clamp, max, sin, TAU, translate } from '../core/math'
import type { Game } from '../sim/game'

/**
 * Michelle (Mixamo GLB) as the switchable second protagonist. The GLB ships
 * only SambaDance/TPose clips, so her bones are driven procedurally from
 * the same gait state that poses the procedural hero: swing by gait phase,
 * seated pose from the car's seat anchor, swim strokes when submerged.
 * Swings are applied as root-space axis rotations converted into each
 * bone's local space against its stored rest quaternion, so any Mixamo
 * bone orientation works.
 */
const X_AXIS = new T.Vector3(1, 0, 0)
const Z_AXIS = new T.Vector3(0, 0, 1)
const FACE_OFF = Math.PI // GLB character faces +Z; hero heading faces -Z at rotY=-h

interface BoneSet {
  hips: T.Bone; spine: T.Bone; spine1: T.Bone; spine2: T.Bone
  neck: T.Bone; head: T.Bone
  lArm: T.Bone; lFore: T.Bone; lHand: T.Bone
  rArm: T.Bone; rFore: T.Bone; rHand: T.Bone
  lLeg: T.Bone; lShin: T.Bone; lFoot: T.Bone
  rLeg: T.Bone; rShin: T.Bone; rFoot: T.Bone
}

export class MichelleActor {
  group = new T.Group()
  bones = {} as BoneSet
  private rest = new Map<T.Bone, T.Quaternion>()
  private tmpQ = new T.Quaternion()
  private tmpQR = new T.Quaternion()
  private tmpQI = new T.Quaternion()
  private tmpQP = new T.Quaternion()
  private at = new T.Vector3()

  static async load(): Promise<MichelleActor> {
    const actor = new MichelleActor()
    const gltf = await new GLTFLoader().loadAsync(
      import.meta.env.BASE_URL + 'models/mixamo/Michelle.glb')
    const model = gltf.scene
    // Normalise to 1.68 m tall regardless of source units.
    const box = new T.Box3().setFromObject(model)
    const h = box.max.y - box.min.y
    if (h > 0.01) model.scale.setScalar(1.68 / h)
    model.traverse(o => {
      if (o instanceof T.Mesh) { o.castShadow = true; o.receiveShadow = true }
    })
    actor.group.add(model)
    actor.bind()
    return actor
  }

  private bind() {
    const wanted: [keyof BoneSet, string][] = [
      ['hips', 'hips'], ['spine', 'spine'], ['spine1', 'spine1'], ['spine2', 'spine2'],
      ['neck', 'neck'], ['head', 'head'],
      ['lArm', 'leftarm'], ['lFore', 'leftforearm'], ['lHand', 'lefthand'],
      ['rArm', 'rightarm'], ['rFore', 'rightforearm'], ['rHand', 'righthand'],
      ['lLeg', 'leftupleg'], ['lShin', 'leftleg'], ['lFoot', 'leftfoot'],
      ['rLeg', 'rightupleg'], ['rShin', 'rightleg'], ['rFoot', 'rightfoot'],
    ]
    const found = new Map<string, T.Bone>()
    this.group.traverse(o => {
      if (o instanceof T.Bone) found.set(o.name.toLowerCase(), o)
    })
    for (const [key, suffix] of wanted) {
      for (const [name, bone] of found) {
        if (name.endsWith(suffix)) { this.bones[key] = bone; break }
      }
    }
    this.group.updateMatrixWorld(true)
    this.group.traverse(o => {
      if (o instanceof T.Bone) this.rest.set(o, o.quaternion.clone())
    })
  }

  /** Rotate `bone` by angle about a character-root axis, composed onto its
   * current pose (reset() restores rest first, so swings accumulate).
   * Forward swing about +X is negative: a downward bone rotating -X moves
   * toward +Z (her forward). Shoulder lowering from the T-pose bind uses Z. */
  private swing(bone: T.Bone | undefined, angle: number, axis: T.Vector3 = X_AXIS) {
    if (!bone || !angle) return
    this.group.getWorldQuaternion(this.tmpQR)
    const qInv = this.tmpQI.copy(this.tmpQR).invert()
    const qDelta = this.tmpQ.setFromAxisAngle(axis, angle)
    // world-space delta equivalent of the root-local swing
    const qWorld = new T.Quaternion().copy(this.tmpQR).multiply(qDelta).multiply(qInv)
    bone.parent!.getWorldQuaternion(this.tmpQP)
    const qParentInv = new T.Quaternion().copy(this.tmpQP).invert()
    const current = bone.quaternion.clone()
    bone.quaternion.copy(qParentInv).multiply(qWorld).multiply(this.tmpQP).multiply(current)
  }

  /** Lower both arms from the GLB T-pose bind to her sides. */
  private lowerArms(amount = 1.35) {
    this.swing(this.bones.lArm, -amount, Z_AXIS)
    this.swing(this.bones.rArm, amount, Z_AXIS)
  }

  private reset() {
    for (const [bone, q] of this.rest) bone.quaternion.copy(q)
  }

  /** Active-character pose from live game state (walk/run/seat/swim/idle). */
  update(g: Game, carPOV: boolean) {
    const h = g.hero
    const car = g.garage.preview ?? g.ride
    this.group.visible = !carPOV
    this.group.updateMatrixWorld(true)
    this.reset()
    const b = this.bones
    if (car && (g.driving || g.ride === car)) {
      // Seated in the car at the same seat anchor the procedural rig uses.
      const layout = accessLayout(car.kind)
      const at = seatAnchor(car.kind, layout, undefined, this.at)
      const p = translate(car, car.h, -at.z, at.x)
      this.group.position.set(p.x, h.y + at.y, p.z)
      this.group.rotation.set(0, FACE_OFF - car.h, 0)
      this.group.updateMatrixWorld(true)
      this.swing(b.lLeg, -1.35); this.swing(b.rLeg, -1.35)
      this.swing(b.lShin, 1.30); this.swing(b.rShin, 1.30)
      this.swing(b.lFoot, 0.05); this.swing(b.rFoot, 0.05)
      this.lowerArms(1.15)
      this.swing(b.lArm, -0.92); this.swing(b.rArm, -0.92)
      this.swing(b.lFore, -0.45); this.swing(b.rFore, -0.45)
      this.swing(b.spine2, -0.08)
      return
    }
    const swimming = !!h.swimming
    this.group.rotation.set(swimming ? 0.45 : 0, FACE_OFF - h.h, 0)
    if (swimming) {
      this.group.position.set(h.x, h.y - 1.05, h.z)
      this.lowerArms(0.7)
      const ph = g.time * 2.6
      this.swing(b.lArm, -0.4 - 1.5 * max(0, sin(ph)))
      this.swing(b.rArm, -0.4 - 1.5 * max(0, sin(ph + Math.PI)))
      this.swing(b.lFore, -0.5); this.swing(b.rFore, -0.5)
      this.swing(b.lLeg, 0.25 * sin(ph * 2.4)); this.swing(b.rLeg, 0.25 * sin(ph * 2.4 + Math.PI))
      this.swing(b.head, 0.35)
      return
    }
    const run = clamp(g.gait.run, 0, 1)
    const moving = clamp(g.gait.speed / 3, 0, 1)
    const ph = g.gait.phase * TAU
    const amp = (0.18 + 0.62 * moving + 0.35 * run)
    this.group.position.set(h.x, h.y + Math.abs(sin(ph * 2)) * 0.035 * moving, h.z)
    this.group.updateMatrixWorld(true)
    this.lowerArms()
    if (moving > 0.02) {
      const sL = sin(ph), sR = -sL
      this.swing(b.lLeg, -sL * amp); this.swing(b.rLeg, -sR * amp)
      this.swing(b.lShin, 0.18 + 0.55 * max(0, sin(ph - 1.1)) * (0.5 + run))
      this.swing(b.rShin, 0.18 + 0.55 * max(0, sin(ph + Math.PI - 1.1)) * (0.5 + run))
      this.swing(b.lFoot, 0.1 * sin(ph + 0.7)); this.swing(b.rFoot, 0.1 * sin(ph + Math.PI + 0.7))
      this.swing(b.lArm, sL * amp * 0.62 - 0.12 * run)
      this.swing(b.rArm, sR * amp * 0.62 - 0.12 * run)
      this.swing(b.lFore, -0.45 - 0.5 * run - 0.18 * sL)
      this.swing(b.rFore, -0.45 - 0.5 * run - 0.18 * sR)
      this.swing(b.spine2, -0.16 * run - 0.03 * moving)
      this.swing(b.hips, 0.07 * sin(ph))
    } else {
      // Idle: breath sway through the spine chain, arms hanging with life.
      const br = sin(g.time * 1.15)
      this.swing(b.spine1, 0.012 * br); this.swing(b.spine2, 0.018 * br)
      this.swing(b.lArm, 0.03 * sin(g.time * 0.9)); this.swing(b.rArm, 0.03 * sin(g.time * 0.9 + 1.3))
      this.swing(b.lFore, -0.08); this.swing(b.rFore, -0.08)
      this.swing(b.head, 0.04 * sin(g.time * 0.55))
    }
  }

  /** Standing idle at a fixed spot (the inactive partner). */
  updateIdle(x: number, y: number, z: number, heading: number, time: number) {
    this.group.visible = true
    this.group.position.set(x, y, z)
    this.group.rotation.set(0, FACE_OFF - heading, 0)
    this.group.updateMatrixWorld(true)
    this.reset()
    this.lowerArms()
    const b = this.bones
    const br = sin(time * 1.15)
    this.swing(b.spine1, 0.012 * br); this.swing(b.spine2, 0.018 * br)
    this.swing(b.lArm, 0.03 * sin(time * 0.9)); this.swing(b.rArm, 0.03 * sin(time * 0.9 + 1.3))
    this.swing(b.lFore, -0.08); this.swing(b.rFore, -0.08)
    this.swing(b.head, 0.05 * sin(time * 0.4))
  }
}
