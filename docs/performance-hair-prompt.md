# Improved prompt: GTA-6-level hair + graphics lift, locked to an RTX 3050 laptop budget

Use this as the master prompt for the hair/graphics pass. It replaces the short
version ("make hair move like GTA 6, make graphics insanely good, no lag, I'm on
an RTX 3050 laptop") with the constraints, techniques and acceptance tests that
actually determine success.

---

## Master prompt

Implement a high-end character-hair and graphics-fidelity pass for this
procedural Three.js open-world game, targeting **GTA-6-level hair motion and
material readability** while holding **60 FPS at 1080p on a laptop RTX 3050
(4 GB VRAM)**. Visual quality must come from better shading, silhouette and
motion — not from raw triangle counts.

### 1. Hard performance budget (non-negotiable)

- Target GPU: RTX 3050 Laptop (4 GB). Assume thermals throttle after ~10 min;
  leave ≥20% headroom. VRAM ceiling for the whole game: **3.2 GB**.
- Frame budget at 1080p balanced preset: ≤14 ms GPU. Draw calls ≤550 in the
  dense street scene; ≤3 M triangles on screen.
- Auto quality must detect laptop-class GPUs (3050/3060/4050/4060 Laptop, MX
  series, integrated) from the WebGL renderer string and **never default them
  to the cinematic preset**. RTX 3050 Laptop → `balanced`, weaker MX/integrated
  → `performance`. Desktop 4070+ may use `cinematic`.
- Pixel-ratio cap: 1.25 on laptop tiers. Shadow maps: 1536 max on laptop.
  Reflection cube refresh stays distance-gated, never per-frame.
- Every new system ships with an LOD/off switch in the existing quality table
  and must be free (zero added draw calls for crowd hair: same instanced mesh,
  one extra limb tag in the existing gait shader).

### 2. Hair system (the headline feature)

GTA 6 hair reads well because individual locks lag, separate and settle —
not because of strand count. Implement that behaviour, budgeted:

- **Three LOD tiers.**
  - *Hero/Rival (near camera):* 12–20 tapered lock ribbons/tubes per head
    (back + sides + nape), each on its own pivot at the root, animated by a
    per-lock spring (stiffness ~55–70, damping ~8–9). Roots planted under the
    hairline/cap rim; tips free.
  - *Crowd near (both instanced meshes):* 22 strand locks per variant built
    into the existing `walkerGeometry` (tapered 3-segment tubes following the
    scalp ellipse, longer at the back, short at the hairline), tagged as a
    new limb id and animated **in the existing crowd vertex shader** — zero
    extra draw calls, zero CPU cost per pedestrian.
  - *Crowd far:* 10 locks, 2 segments. Patrol/military/officer variants keep
    hats — skip strands there.
- **Motion model (must include all of these):**
  - *Inertia lag:* tips trail behind head acceleration — vertical bounce tied
    to gait bob (∝ stride frequency²), backward trail ∝ speed (wind press,
    ~12 mm per m/s at the tip), lateral sway counter to head turn.
  - *Gravity settle:* when the character stops, locks damp back to rest in
    <0.8 s with a slight overshoot, never snapping.
  - *Wind/gusts:* low-amplitude noise sway at rest so nobody looks frozen.
  - *Bob/ponytail dynamics:* vertical lag uses the same contact timing as the
    gait (tips peak ~100 ms after foot strike `_spring` phase delay).
- **Styles to support:** short fade (nape/side locks only), bob (locks over
  the bob mass, longer at back), long (locks to shoulder blades, more sway
  amplitude), puff/curls (short stiff locks, minimal motion), cap-compatible
  (roots below the cap rim, no clipping through the brim when swinging).
- **Materials:** hair uses the existing skin/solid PBR path with per-strand
  tonal variation (0.75–1.2× multiply). No alpha-tested cards on crowd (sorting
  cost); hero locks may use alpha cards only if they stay in the opaque batch.
  Wet look: darken + stiffen (less sway amplitude) when the rain uniform is on.
- **Failure modes to avoid:** roots detaching when the head/trunk twists
  (hair must inherit trunk counter-rotation, sway applied after), strands
  poking through hats/shoulders at max excursion (cap sway amplitude by
  root height), identical phase on every pedestrian (per-instance seed from
  existing stride phase).

### 3. Animation sync AXIOM

Hair motion is driven by the *same* signals as locomotion — gait speed,
stride phase, turn rate, head pitch — never by independent timers. A character
standing still has still hair (wind only); a sprinting character's hair streams
back. Verify: capture the same walker at stand/walk/run and confirm tip lag
scales monotonically with speed.

### 4. Graphics lift within budget (cheap wins only)

- Keep the existing env-cube reflection approach; tune paint/trim metalness so
  materials don't go black without an env map.
- Prefer: better silhouettes (surface subdivision on near vehicles), recessed
  panel gaps, gradient vertex shading, contact-shadow blobs — all free.
- Reject: per-object shadow casters beyond current budget, >2048 shadow maps
  on laptop tiers, screen-space effects that bypass the existing quality
  scaling, new full-screen passes.
- Any new geometry must state its triangle cost and which LOD tier carries it.

### 5. Acceptance tests (all must pass, screenshots attached)

1. `tsc --noEmit` clean; dev build clean; zero console/shader errors in-game.
2. Hair turntable: hero standing (wind sway only), walking, sprinting — locks
   lag/settle correctly; crowd walker close-up at 2 m and 8 m; back view at
   30 m proves far LOD has no floating geometry.
3. Perf: FPS overlay or frame-time sample at the spawn street and a dense
   downtown corner, 60 s each, on the RTX 3050 target profile (balanced
   preset): median frame ≤16.7 ms, p95 ≤25 ms, no allocation hitches >100 ms
   after warm-up. Report draw calls/triangles before vs after.
4. No regressions: doors/access, driving, combat gestures, seated passengers
   and officer cuff poses still render correctly (hair tags must not break
   the seat/bend blend paths in the crowd shader).
5. Memory: renderer info shows geometries/textures within budget; no new
   textures larger than 1k for hair.

### 6. Out of scope (say so, don't fake it)

- True per-strand simulation (thousands of strands with collision) — wrong
  cost model for this engine/GPU; the lock-spring approximation is the
  intended technique.
- Scanned-photogrammetry assets; braid/ponytail cloth simulation beyond lock
  pivots.
- Ray tracing / path tracing of any kind.

---

## Why the short prompt would have failed

- "Hair like GTA 6" without a budget invites per-strand CPU physics → instant
  lag on a 3050 and a frame spike per pedestrian.
- Without the LOD/instancing constraints, the obvious implementation adds a
  draw call per head — 60+ extra calls in a crowd scene.
- Without GPU-tier detection, auto quality starts at `cinematic` (2240p
  target, 2048 shadows) — the current default — so the game *starts* laggy on
  the target laptop and only recovers after the frame-budget downgrade kicks in.
- Without acceptance tests (FPS sampling, LOD screenshots, shader-error
  checks), "insanely good" can't be verified and regressions ship silently.
