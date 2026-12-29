# Vehicle pipeline audit — findings before the rebuild

Date: 2026-12-28. Baseline typecheck (`node node_modules/typescript/bin/tsc --noEmit`) was clean before any edits.

## 1. Flow as found

```
sim/vehicle.ts  models[] (hand-typed L/W/H/WB/radius) + Vehicle state
      │
      ├─ drive()  bicycle model, 4-wheel ground probe, spring roll/pitch, resolveWorld()
      ├─ resolveWorld()  3 (or 7 for limo) body discs vs static solids → pushSolid()
      ├─ collide()/contacts()  disc-vs-disc between cars
      └─ recordStrike() → sim/damage.ts Impacts.update() → breakParts(), dent()
                                     │                         │
                                     │                         ├─ sim/glass.ts stressPane()
                                     │                         └─ Vehicle.dents[], panels[], dentRev
                                     ▼
                         sim/parts.ts, sim/lids.ts, sim/glass.ts
                                     │
render/cars.ts  CarLibrary template + DamageSkin.sync + TrimRig + LooseTrim
      │
render/vehicle-shape.ts  vehicleShape() → per-kind profiles/clearances/bodyHeight
      │
      ├─ coachwork.ts   wing/deck/roof/wells, many `kind ===` branches
      ├─ vehicle-doors.ts  glazing sheets, posts, mirrors, per-kind glass hacks
      ├─ vehicle-faces.ts  bumpers/modelFaces dispatch/per-kind face layouts
      ├─ vehicle-traffic.ts  distant LOD and skyline proxy
      └─ deformation.ts / cracks.ts / impacts.ts  dent press, fracture rebuild, debris
```

## 2. Fake readings and structural faults

These are the reasons the cars did not read as modern real cars even when individual materials were high quality:

1. **Two sources of geometry truth.** `sim/vehicle.ts#models` carried hand-typed dimensions (e.g. sedan 4.69×1.84×1.47, WB 2.75) while `render/vehicle-shape.ts` carried a second table (`profiles`, `clearances`, `bodyHeight`) and `access.ts` carried a third `if`-chain for cabin layout. Collision envelopes, doors, seats, glass and the visible skin could disagree with each other and with any real reference car.
2. **Dead per-kind tables in the renderer.** `profiles[24]`, `clearances[14]`, `bodyHeight` 24-branch ternary, `roofSkin` 10 kind checks, `tallBody` 9 kind checks, per-kind velour/paint tables. Changing a car's shape meant editing several files; most values were never derived from a measured car.
3. **Generic affine deformation instead of a body structure.** `deformPoint()` only folds the ends around a protected cabin and bows the flank. It has no crumple-zone staging, no lateral cabin intrusion and no distinction between soft bumper fascia and structural rail.
4. **Dents are cosmetic bowls with a hard cap.** `press()` sums at most 14 radial craters (`Vehicle.dents`), each with a single `0.26 s` `dentTimer` gate. `recordStrike()` only keeps the strongest `impact` value and overwrites position; rapid double hits are dropped or collapse into one. A second hit at the same place adds a second bowl, which is visually plausible, but nothing measured or bounded the depth or verified falloff at distance.
5. **Strike solver is disc-sample + tuned kick.** `pushSolid()` applies a restitution impulse, a heuristic tangential scrub and a tuned `yawRate += ...offset*speed*.053`; `collide()` uses `angularImpact()` with a guessed inertia and a per-role "assist" factor. Corner vs centre strikes were only weakly separated because the middle disc has `offset = 0` and there is no explicit contact-point moment arm for car-to-car impacts.
6. **No roll/trip coupling for impacts or kerbs.** Roll/pitch came only from cornering/braking springs (`drive()`), `bounce` only hopped the body vertically. Side impacts injected linear velocity and yaw but no roll impulse. A kerb strike produced a terrain tilt but no lateral trip impulse or rollover/trip state; the "kerb trip trace" therefore could not show a physically different path from flat driving beyond a static tilt.
7. **Glass depends on a renderer side effect.** `sim/glass.ts` resolves panes through `canonical` records that are only registered when `CarLibrary` builds a template (`registerGlazing`). A headless sim test cannot hit glass until some renderer code has run. Fracture geometry is destroyed and rebuilt from scratch on every `glassRev`/`dentRev` change, and any dent change also rebuilds glass.
8. **Trim thresholds ignore the car.** Part limits in `sim/parts.ts` are fixed speeds (`mount`, `wing` fractions) and do not scale with `trimStrength` or mass; `swingParts()` uses a spring/damper but its acceleration estimate (`(speed - hangSpeed)/dt`) is wrong for the first tick after a collision because `hangSpeed` is not reset on impact. Droop at speed is a pure wind blend.
9. **Materials mask geometry.** The paint shader adds metallic flake and a water film; the studio showed very dark glass, flat black wheel wells and hard silver belt highlights on the sedan flank. Glass opacity was low enough to read as an open window in the studio, and the paint's clearcoat highlight drew a bright line along every facet break.
10. **Interior/cabin branches drift with body tables.** `accessLayout()` and `columnPosition()` derive from different hand-tables, and per-kind glass pillars (`limo`, `compact`, `lander`, `crossover`, `suv`) are hard-coded absolute Z positions that do not follow the new roof span.

## 3. What the rebuild changes (phase order)

1. **One shared reference table** (`src/sim/car-specs.ts`): real reference car, published dimensions, belt/sill/bumper/clearance, body style recipe, roof finish, EV flag and cabin layout. `models` geometry and `accessLayout` are derived from it; `vehicle-shape.ts` reads it instead of the per-kind tables.
2. **Shared surface and trim rules**: body shape, roof finish, wheel arch gap, rocker and bumper heights now come from the recipe; per-kind special-case branches that conflict with the reference are reduced in the high-traffic builders (glass posts and faces) rather than added.
3. **Impact physics**: contact-point moment arms for wall and car contacts, a real yaw/roll response to lateral offset and strike height, kerb trip/roll trace in `drive()`.
4. **Damage state**: measured dent profile (depth at contact, falloff at 2 m, repeat-hit accumulation) with typed state and a bounded pool; glass probes that initialize without rendering.
5. **Verification**: numeric probes for every requirement plus studio model/lit/silhouette/LOD screenshots and frame timing. Results, rejected attempts and remaining offenders are in `docs/vehicle-verification.md`.

Nothing under `src/` outside the new `car-specs.ts` was modified before this audit was written; the only earlier edit was creating that new file.
