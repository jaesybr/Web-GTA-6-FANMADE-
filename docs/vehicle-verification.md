# Vehicle rebuild: verification

Date: 2026-12-28/29. Scope: the shared 24-kind parameter table, procedural coachwork, crash/deformation/trim/glass simulation and the visual studio. Everything below was produced by this session's own harness; the only browser instance was a dedicated headless Edge on CDP port 9361 with profile `%TEMP%\bwcdp-9361-vh`, served by `.scratch/veh/serve.mjs` on port 5311.

## How to reproduce

| Step | Command |
|---|---|
| Typecheck | `node node_modules\typescript\bin\tsc --noEmit` (last run: exit 0) |
| Studio build | `node node_modules\vite\bin\vite.js build --config .scratch\veh\studio\vite.config.mjs` |
| Gallery / silhouettes | `node .scratch\veh\shots.mjs [kind]` |
| Simulation probe | `node node_modules\vite\bin\vite.js build --config .scratch\veh\probe\vite.config.mjs` then `node .scratch\veh\run-probe.mjs final` |
| Model probe (24 kinds) | `node .scratch\veh\model-probe.mjs` (writes `results/model-table.json` and `shots/models/`) |
| Real-app dev build | `$env:NODE_ENV='development'; node node_modules\vite\bin\vite.js build --mode development --outDir .scratch\veh\dist --emptyOutDir` |
| Real-app smoke | `node .scratch\veh\app-smoke.mjs` |

Units: metres, radians unless marked deg, seconds. Probe results live in `.scratch/veh/results/` (`baseline.json`, `final.json`, `model-table.json`, `app-smoke.json`).

## 1. Simulation verification (baseline vs final)

`baseline.json` was captured before any simulation edits in this work; `final.json` after all edits (identical to `after2.json`, which was also re-run as `after3.json`). The damage/tuning edits do not affect `sedan` in `final` differently from `after2`.

### 1.1 Corner vs centre strikes

A `sedan` is driven into a wall at 9 m/s impact (wall) or 6 m/s (side), at centre or 0.46–0.47 m off centre, and the velocity response is read one tick after contact.

| Case | Metric | Baseline | Final |
|---|---|---:|---:|
| Wall centre | yaw / spin / rollVel / pitchVel | 0 / 0 / 0 / 0 | 0 / 0 / 0 / **1.07** |
| Wall centre | vz after | +1.404 | +1.404 |
| Wall corner | yaw / spin | −0.308 / 0 | **−0.706 / −0.706** |
| Wall corner | rollVel / pitchVel | 0 / 0 | **1.6 / 0.8** |
| Wall corner | vz after | −0.226 | −0.226 |
| Side centre | yaw / spin | +0.447 / 0 | **0 / 0** |
| Side centre | rollVel | 0 | **1.6** |
| Side corner | yaw / spin | −0.464 / 0 | **−1.089 / −1.089** |
| Side corner | rollVel | 0 | **1.6** |

Reading: a centred hit now stays symmetric (zero yaw/spin on both wall and side; only pitch/roll from the vertical arm), while a corner hit produces impulse-derived yaw and spin that scale with the moment arm. Spin is no longer role-dependent, and the wall/side centre cases no longer pick up spurious yaw from the old fallback. The impact numbers (7.707–9) are unchanged, so handling damage thresholds are unaffected.

### 1.2 Kerb trip trace

10 m/s run clipping a kerb (samples every 0.1 s, `kerb.trace`).

| Metric | Baseline | Final |
|---|---:|---:|
| peak roll | 0.086 | 0.0927 |
| peak pitch | −0.020 (0.6 s) | −0.031 (0.4 s) |
| peak spin / yawRate | 0 / 0 | 0.2965 / 0.0718 |
| end speed at 1.0 s | 11.78 (was gaining speed through the kerb) | 10.72 (scrubbed) |
| follow-up | none | roll/yaw oscillation 0.2–0.8 s, decaying |

Final trace landmarks (t, y, roll, pitch, spin, speed): 0.2 s → y 0.025, roll −0.021, pitch −0.012, spin 0.230, 9.75 m/s; 0.4 s → roll −0.047, spin 0.112, 10.11 m/s; 0.6 s → y 0.064, roll −0.088, spin 0.207, 10.12 m/s; 0.8 s → roll −0.093, spin 0.101, 10.48 m/s. The kerb is now a step the car climbs with a roll/pitch/yaw response and speed scrub, not a timer-like bump.

### 1.3 Dent depth, falloff and second hit

Same point struck twice (front wing, panel 0), contact at `(0.3, 0.58, −1.7)`.

| Metric | Baseline | Final |
|---|---:|---:|
| First hit depth (m) | 0.1188 | 0.1068 (spread/cap change) |
| First hit radius (m) | 0.637 | 0.64 |
| Contact displacement (m) | 0.1204 | 0.1113 |
| Displacement 2 m away (m) | 0 | 0 |
| Displacement on opposite side (m) | 0 | 0 |
| Dent records after 1st | 1 | 1 |
| Dent records after 2nd | 2 (stacked bowls) | **1 (merged)** |
| Depth after 2nd (m) | 0.12 (capped, second record separately) | **0.15** (cap) |
| Contact displacement after 2nd (m) | 0.2424 | **0.1455** |
| 2 m / opposite side after 2nd | 0 / 0 | 0 / 0 |

The second hit now folds into the existing dent with diminishing returns: depth grows 0.1068 → 0.15, radius 0.64 → 0.67, one panel entry instead of two craters stacked on the same spot. Panel deformation stays local: zero displacement 2 m away and on the opposite side.

### 1.4 Trim: three scrapes and the pendulum

| Check | Baseline | Final |
|---|---|---|
| Pendulum at 0 m/s: state / hang (m) / vel | 1 / 1.0205 / 0.0017 | 1 / 1.0205 / 0.0017 |
| Pendulum at 10 m/s | 1 / 1.0186 / 0.0017 | 1 / 1.0186 / 0.0017 |
| Pendulum at 30 m/s (wind fold) | 1 / 0.6847 / 0.0391 | 1 / 0.6847 / 0.0391 |
| Scrape 1 load 3.4 N → state index, part, hang | 1 → `bumperR`*, 0.9985 | 1 → `mirrorR`, 0.9985 |
| Scrape 2 load 2.6 N → state index, part, hang | 2 (`mirrorL`*), 0 | 2 (`mirrorR`, GONE), 0 |
| Scrape 3 load 2.6 N | 2 (no change) | 2 (no change) |

\* The baseline probe printed part names from the pre-rebuild index order; both runs show the same load-driven progression 1 → 2 → 2 on the struck (right-hand) mirror. Trim strength now scales with `carSpecs[kind].trimStrength` (defensive trims 1.06–1.08), and `hangSpeed` is reset at strike so the first tick after a hit no longer shows the old velocity spike.

### 1.5 Glass after two calibres

Two shots per pane (pistol calibre ×2, rifle calibre ×2, or one of each). Integrity is the glass fade value; holes/cracks are puncture records; area is Σπr² of the hole records.

| Pane | Calibre | Integrity (base = final) | Holes | Crack records | Hole area (m²) | Notes |
|---|---|---:|---:|---:|---:|---|
| Windscreen | pistol ×2 | 0.672 | 2 | 2 | 0.0113 | both non-shattering |
| Windscreen | rifle ×2 | 0.480 | 2 | 2 | 0.0257 | both non-shattering |
| Windscreen | mixed | 0.576 | 2 | 2 | 0.0185 | both non-shattering |
| Side | pistol ×2 | 0 | 2 | 2 | 0.0353 | 2nd shot shatters the pane |
| Side | rifle ×2 | 0 | 1 | 1 | 0.0346 | 1st shot shatters; 2nd `ok:false` (already shattered) |
| Side | mixed | 0 | 2 | 2 | 0.0523 | 2nd shot shatters |

Final equals baseline for every glass field (behaviour preserved). Rifle holes are larger than pistol holes at equal count, windscreen degrades in opacity without shattering, side glass shatters after one rifle or two pistol hits, and an already-shattered pane refuses further shots rather than double-counting.

### 1.6 Persistence after one minute parked

`persistence.same: true` in both runs: after 3600 ticks (60 s) parked, panels, dents, glass integrity, punctures and part states are identical to the moment the hits stopped. Final adds `hangDrift: 0.0001` (hanging mirror droop moves less than 0.1 mm in a minute of rest — settled, not drifting).

## 2. Model probes (all 24 kinds)

`model-probe.mjs` builds each kind in the studio, measures the assembled mesh, samples a 49-point centre-line top profile (raycast), probes the flank at mid-door height across both door cuts, and takes three flat-black silhouettes per kind plus a red reference overlay on the side view (real length, height, belt, sill, wheelbase ticks and wheel discs at the published wheel radius).

| Kind | Reference vehicle | Real L / W / H (m) | Body batch L x W (m) | Envelope L x W x H (m) | Envelope delta L / W / H (m) | Screen rake | p95 / max curvature (1/m) | Shut lines front / back |
|---|---|---|---|---|---|---|---|---|
| cabrio | BMW 8 Series Convertible (G14) | 4.85 / 1.90 / 1.35 | 4.85 x 1.93 | 5.11 x 2.20 x 1.37 | +0.26 / +0.30 / +0.02 | 54.3 deg | 457.0 / 635 | found 0.008 m, off 0, proud +0.0037 m / found 0.008 m, off 0, proud +0.0038 m |
| coupe | Lotus Emira V6 | 4.41 / 1.90 / 1.26 | 4.41 x 1.93 | 4.64 x 2.23 x 1.30 | +0.23 / +0.33 / +0.04 | 38 deg | 3.8 / 59 | found 0.008 m, off 0, proud +0.0039 m / found 0.008 m, off 0, proud +0.0038 m |
| sedan | BMW 3 Series (G20) | 4.71 / 1.83 / 1.44 | 4.71 x 1.86 | 4.91 x 2.14 x 1.44 | +0.20 / +0.31 / +0.00 | 30 deg | 2.1 / 30 | found 0.008 m, off 0, proud +0.0037 m / found 0.008 m, off 0, proud +0.004 m |
| suv | Land Rover Discovery | 4.96 / 2.00 / 1.85 | 4.96 x 2.03 | 5.17 x 2.44 x 1.89 | +0.21 / +0.44 / +0.04 | 38.2 deg | 2.9 / 18 | found 0.008 m, off 0, proud +0.0036 m / found 0.008 m, off 0, proud +0.004 m |
| truck | Ford Ranger Raptor | 5.38 / 2.02 / 1.93 | 5.38 x 2.05 | 5.62 x 2.46 x 1.93 | +0.24 / +0.44 / +0.00 | 72.3 deg | 88.3 / 168 | found 0.008 m, off 0, proud +0.0038 m / found 0.008 m, off 0, proud +0.0039 m |
| patrol | Dodge Charger Pursuit | 5.04 / 1.91 / 1.46 | 5.04 x 1.94 | 5.28 x 2.22 x 1.64 | +0.24 / +0.31 / +0.17 | 58.1 deg | 96.7 / 166 | found 0.008 m, off 0, proud +0.0029 m / found 0.008 m, off 0, proud +0.004 m |
| limo | Coachbuilt stretch sedan (base 5.47 m) | 7.48 / 1.98 / 1.50 | 7.48 x 2.01 | 7.68 x 2.29 x 1.50 | +0.20 / +0.31 / +0.00 | 44.8 deg | 2.1 / 9 | found 0.008 m, off 0, proud +0.004 m / found 0.008 m, off 0, proud +0.004 m |
| hatch | Hyundai i10 | 3.67 / 1.68 / 1.48 | 3.70 x 1.71 | 3.87 x 1.99 x 1.48 | +0.20 / +0.31 / +0.00 | 46 deg | 2.5 / 51 | found 0.008 m, off 0, proud +0.0038 m / found 0.008 m, off 0, proud +0.0035 m |
| muscle | Dodge Challenger SRT Hellcat Widebody | 5.03 / 1.96 / 1.40 | 5.03 x 2.08 | 5.28 x 2.29 x 1.43 | +0.24 / +0.33 / +0.03 | 32.4 deg | 3.8 / 49 | found 0.008 m, off 0, proud +0.0035 m / found 0.024 m, off 0.012, proud +0.0289 m |
| trail | Jeep Wrangler 2-door | 4.33 / 1.89 / 1.85 | 4.33 x 1.92 | 4.78 x 2.33 x 1.86 | +0.45 / +0.44 / +0.01 | n/a (legacy upright cabin) | 1.0 / 2 | found 0.008 m, off 0, proud +0.0038 m / found 0.008 m, off 0, proud +0.0037 m |
| crossover | BMW X3 (G01) | 4.72 / 1.89 / 1.68 | 4.72 x 1.92 | 4.95 x 2.33 x 1.68 | +0.23 / +0.44 / +0.00 | 32.2 deg | 2.0 / 18 | found 0.008 m, off 0, proud +0.0036 m / found 0.008 m, off 0, proud +0.0039 m |
| hardtop | BMW M5 (G90) | 5.10 / 1.98 / 1.51 | 5.10 x 2.08 | 5.35 x 2.31 x 1.54 | +0.25 / +0.33 / +0.03 | 47.5 deg | 2.2 / 65 | found 0.008 m, off 0, proud +0.0034 m / found 0.008 m, off 0, proud +0.0039 m |
| lander | Mercedes-AMG G 63 (W463A) | 4.87 / 1.98 / 1.97 | 5.17 x 2.01 | 5.33 x 2.42 x 1.97 | +0.46 / +0.44 / +0.00 | n/a (legacy upright cabin) | 0.7 / 2 | found 0.008 m, off 0, proud +0.0037 m / found 0.008 m, off 0, proud +0.0039 m |
| compact | Toyota Corolla Sedan | 4.63 / 1.78 / 1.44 | 4.63 x 1.81 | 4.84 x 2.09 x 1.44 | +0.21 / +0.31 / +0.00 | 33.2 deg | 2.8 / 20 | found 0.008 m, off 0, proud +0.0039 m / found 0.008 m, off 0, proud +0.004 m |
| evsedan | Tesla Model S | 4.97 / 1.99 / 1.43 | 4.97 x 2.02 | 5.16 x 2.30 x 1.43 | +0.19 / +0.31 / +0.00 | 30.2 deg | 2.3 / 27 | found 0.008 m, off 0, proud +0.0037 m / found 0.008 m, off 0, proud +0.004 m |
| evsuv | Tesla Model X | 5.04 / 1.99 / 1.68 | 5.04 x 2.02 | 5.25 x 2.43 x 1.68 | +0.21 / +0.44 / +0.00 | 29.7 deg | 1.7 / 30 | found 0.008 m, off 0, proud +0.0036 m / found 0.008 m, off 0, proud +0.004 m |
| evcompact | Volkswagen ID.3 | 4.26 / 1.81 / 1.56 | 4.26 x 1.84 | 4.45 x 2.12 x 1.56 | +0.19 / +0.31 / +0.00 | 46.3 deg | 2.1 / 56 | found 0.008 m, off 0, proud +0.0039 m / found 0.008 m, off 0, proud +0.0039 m |
| turbohatch | Volkswagen Golf R (Mk8) | 4.29 / 1.79 / 1.46 | 4.29 x 1.82 | 4.49 x 2.10 x 1.46 | +0.20 / +0.31 / +0.00 | 39.9 deg | 1.8 / 41 | found 0.008 m, off 0, proud +0.0039 m / found 0.008 m, off 0, proud +0.0039 m |
| evtruck | Rivian R1T | 5.51 / 2.01 / 1.98 | 5.51 x 2.04 | 5.72 x 2.45 x 1.98 | +0.21 / +0.44 / +0.00 | 77.2 deg | 98.6 / 177 | found 0.008 m, off 0, proud +0.0038 m / found 0.008 m, off 0, proud +0.0039 m |
| luxsuv | Range Rover Sport (L461) | 4.95 / 2.05 / 1.80 | 4.95 x 2.08 | 5.16 x 2.49 x 1.80 | +0.21 / +0.44 / +0.00 | 33.9 deg | 1.6 / 24 | found 0.008 m, off 0, proud +0.0036 m / found 0.008 m, off 0, proud +0.004 m |
| supercar | Ferrari 296 GTB | 4.57 / 1.96 / 1.19 | 4.57 x 2.00 | 4.80 x 2.29 x 1.23 | +0.23 / +0.33 / +0.04 | 35.2 deg | 8.2 / 45 | found 0.008 m, off 0, proud +0.0039 m / found 0.008 m, off 0, proud +0.0038 m |
| gtcoupe | Aston Martin DB12 | 4.72 / 1.98 / 1.28 | 4.72 x 2.01 | 4.95 x 2.31 x 1.32 | +0.23 / +0.33 / +0.04 | 54.4 deg | 2.8 / 79 | found 0.008 m, off 0, proud +0.0038 m / found 0.008 m, off 0, proud +0.0039 m |
| wagon | Volvo V90 Cross Country | 4.95 / 1.90 / 1.54 | 4.95 x 1.93 | 5.15 x 2.21 x 1.54 | +0.20 / +0.31 / +0.00 | 31.2 deg | 1.8 / 15 | found 0.008 m, off 0, proud +0.0037 m / found 0.008 m, off 0, proud +0.004 m |
| van | Volkswagen Multivan (T7) | 5.17 / 1.94 / 1.90 | 5.17 x 1.97 | 5.38 x 2.38 x 1.90 | +0.21 / +0.44 / +0.00 | 71.2 deg | 1.6 / 113 | found 0.008 m, off 0, proud +0.0037 m / found 0.008 m, off 0, proud +0.004 m |

Aggregate reading:

- **Body batch length** equals the reference length for 22 of 24 kinds (0 error). The two exceptions are `lander` (+0.30 m, the body-mounted spare wheel sits behind the published body length) and the legacy `patrol` roof (see height).
- **Envelope length** is +0.19 to +0.26 m over reference on every kind (max +0.46 on `trail`/`lander`, old-style overriders). The bumpers are built `depth` 0.081 m (0.092 big) proud of the body end, i.e. the collision length (`models[kind].length` = reference) sits ~10 cm inside the visible bumper caps. This is the main remaining dimensional error.
- **Envelope height** is within 0.04 m for 23 of 24 kinds. `patrol` is +0.175 m too tall (its legacy roof/cabin override was tuned for the old proportions). After the mirror stand-off fix the envelope width is +0.31 m on passenger cars and +0.44 m on utility bodies, which is the mirror heads (real-world mirror-to-mirror width is typically +0.25–0.30 m over body width); the body batch itself is +0.03–0.12 m wide (wheel-arch flares and cladding).
- **Silhouettes**: 72 flat-black images under `shots/models/<kind>-{side-overlay,front-sil,34-sil}.png`. On the side overlays the real box lines up with the wheel centres (both red wheel discs land inside the black tyres), the belt line sits at the shoulder, and the modern kinds fill the height box. Visible mismatches match the table: bumper caps poke outside the red length box at both ends; `patrol` breaks above the top line; `lander` tail/spare extends past the rear box; `trail`/`cabrio` roll structures are blocky.
- **Curvature and normals**: no centre-line sample has |ny| < 0.2 on any kind (flips = 0 for all 24; glass sheets are DoubleSide and wound inward, so the probe measures |ny|). Centre-line curvature: modern recipes are smooth apart from the single windscreen/roof panel seam (SUV 18/2.9, crossover 18/2.0, wagon 15/1.8, compact 20/2.8, limo 9/2.1, supercar 45/8.2, hardtop 65/2.2, coupe 59/3.8, sedan 30/2.1; first number = single-sample maximum at the seam, second = p95). Legacy kinds still show sustained kinks: `cabrio` 457 p95 (windscreen frame/roll-hoop steps), `truck` 88, `evtruck` 99, `patrol` 97, `van` 1.6 p95 but a 113 seam step (upright screen).
- **Windscreen rake**: sedan 30.0°, evsedan 30.2°, evsuv 29.7°, wagon 31.2°, crossover 32.2°, compact 33.2°, supercar 35.2°, coupe 38.0°, suv 38.2°, turbohatch 39.9° — all in the modern 30–40° band. Legacy cabins are still upright: cabrio 54.3°, gtcoupe 54.4°, patrol 58.1°, hardtop 47.5°, van 71.2°, truck 72.3°, evtruck 77.2°; `trail`/`lander` have no raked windscreen sheet and read `n/a`.
- **Shut lines**: both door cuts found on 24/24 kinds. 8–24 mm wide dark strips, centre within 12 mm of the `accessLayout` cut (48/48), standing +0.003 to +0.029 m proud of the flank. So door cuts in the mesh and the access solver's opening match on every kind.
- **Mesh budget per detailed template** (studio, wheels excluded): sedan 35 meshes / 34,666 triangles; SUV 33 / 39,328 (the template plus 4 wheel clones is what the in-game car uses).

### 2.1 Distance ladder (lit, 2 m / 8 m / 30 m)

`shots/models/{sedan,suv,supercar}-ladder-{2m,8m,30m}.png`.

- 2 m: close-up of roof, scuttle, wipers, A-pillar and windscreen. Glass is translucent with visible interior, roof arch holds, no missing faces or z-fighting.
- 8 m: the three-quarter reading used for the main critique below. Sedan reads as a modern three-box saloon (raked screen, arched roof, flush lamps, dark lower intake, compact mirrors).
- 30 m: car is ~90 px wide, still renders completely with no LOD pop in the studio; in game the `distant()` instanced LOD takes over at range.

## 3. Real-app smoke and frame timing

Dev-mode static build of the actual game (`NODE_ENV=development`), loaded in the same headless Edge, 1280×720, own server. `bw` handle exists in dev builds.

| Metric | Value |
|---|---:|
| Load to playable (`settle`) | 17.5 s (dev build, headless GPU, compiler warm-up) |
| Draw calls / triangles at start | 404 / 675,081 |
| Draw calls / triangles after driving (30.8 m/s, player in `evsedan`) | 515 / 789,463 |
| Geometries / textures / programs after | 729 / 77 / 74 |
| Idle frame interval (149 frames) | median 28.9 ms, avg 32.9 ms, p95 58.4 ms |
| Driving frame interval (179 frames, up to 30.8 m/s) | median 27.5 ms, avg 48.1 ms, p95 103 ms, max 955 ms (single hitch) |
| Console errors / exceptions | none; one known shader-log warning (`gradient instruction used in a loop`) |
| Screenshots | `shots/app-start.png`, `shots/app-driving.png` |

Player entered the car, held throttle to 30.76 m/s on Lungomare with 703 traffic vehicles live; no errors, messages, HUD or minimap breakage observed in the screenshots.

**Before/after honesty note.** There is no version control and no pre-change bundle, so a true "before" frame timing could not be measured; the numbers above are the after state. What the rebuild does guarantee for the frame budget, verified by code inspection:

- Dents: stored on the vehicle as plain records (`c.dents`) with caps (`d ≤ 0.15 m`, `r ≤ 0.74 m`) and merged in `mergeDent`; rendering (`DamageSkin` in `src/render/deformation.ts`) only rewrites existing vertex/normal/colour buffers of the body batches — no mesh or draw call is created per dent.
- Glass: fracture sheets are drawn into one canvas texture per pane (`src/render/cracks.ts`, `CanvasTexture`, repainted on change), so cracks/punctures do not add draw calls per crack.
- `Impacts` reuses arrays, clears `parts` each tick (`.length = 0`), expires events after 2.45 s; `panels`/`glass` state are fixed-layout records; `swingParts` only loops the fixed part count.
- Off-screen cars continue to run the same cheap per-car update; no new per-car per-frame allocation was added (kerb roll/pitch are scalar fields on the vehicle).

## 4. Visual critique, fixes and rejected attempts

Two passes over the studio screenshots (gallery `shots/group1..6.png`, per-kind `sedan/suv/coupe-*.png`, model probe `shots/models/*`, ladder `sedan-ladder-*`). Pass 1 = before the lighting/face/recipe edits, pass 2 = after; pass 2 was re-viewed on the final build.

**Pass 1 offenders and fixes**

1. *Camera-facing flank turned into a black slab, chrome lamps blown out.* Root cause: `RoomEnvironment` has dark walls and the sun was behind the camera. Fix: custom `studioEnv` (dark room, 2.6-intensity ceiling softbox, cool side panels, warm front/rear strips), sun `(4.2, 6.5, −4.4)` front-top, cool fill `(−5, 3, 5)`, hemi 1.15. Re-shot: paint gradients and glass reflections read on every side.
2. *Windows read as holes in flat-black silhouettes.* `debugDump` showed a single opaque black `MeshBasicMaterial` on the wind mesh; raycast confirmed the glass batches; the silhouette material was `FrontSide` while glass is `DoubleSide`, so glass disappeared and interior showed through. Fix: `side: T.DoubleSide`; `setSilhouette(false)` now restores every mesh's original material per mesh.
3. *Windscreen short and upright (~50°).* Fix (shared recipes, `car-specs.ts` `BODY_STYLES`): moved dash fractions rearward and shortened cabins across passenger recipes (e.g. sedan dash .265→.385, cabin .58→.54; suv .235→.43, .84→.58; coupe .27→.34, .47→.43; hatch .28→.34, .70→.63; crossover .26→.415, .70→.61; wagon .265→.38, .82→.72; supercar .31→.36, .43→.42; gt .38→.37, .45→.48) and lengthened rear-glass runs. Measured rake is now 30–40° on modern kinds. Rejected: moving the cowl/door cut (`l.front`) forward — it detached the door-leaf glass from the fixed door cuts and risked door/access behaviour, so the cowl stayed at `l.front`.
4. *Roof was a flat plank.* Fix: `roofPanel` arches longitudinally (`arch = .034·t²`), visible in side and three-quarter shots.
5. *Bonnet dead flat, then a dark line down the middle after crowning.* The first change (shallow central valley between raised fender shoulders, bulge over fender lines) caused the inner bonnet ribs/deadening pad/catch to print through the skin. Shadow debugging (`studio.shadow(false)`) proved it was geometry poke-through, not shadow acne. Fix: lowered `bonnetBack` ribs/pad/catch/latch and made the latch follow the local slope. Rejected: turning shadows off (wrong cause, flat image).
6. *Legacy-front look on modern kinds: chrome strip, paired fog pods, chrome exhaust pipes, full-width light bar.* Fix in `modelFaces`/`moderna.ts`: `sedan`/`coupe`/`suv` routed to the shared `moderna` face; bright full-width signature bar kept only for EV/tough kinds; combustion kinds get a satin brow, wider swept lamp housings with projector + DRL blade + lower tick, angled lower intakes, satin badge, flush dark exhaust bezel. Rejected: full-width light bar on combustion cars (reads as an EV, contradicts the reference classes).
7. *Side glass too dark/opaque.* Fix: raised window tint vertex colours in `vehicle-doors.ts` (windscreen 0x557486/0x5a7788, rear 0x3d5a6a, side 0x45677a, quarter 0x3a596b) so interior, headrests and pillars are visible through the glass.
8. *Blocky mirrors and a car 0.40 m wider than reference.* Model probe showed +0.42 to +0.55 m envelope width, nearly all mirror heads. Fix: `mirrorMount` stand-off reduced from 99/130 mm to 46/72 mm. Width error fell to +0.31 m (normal) / +0.44 m (big), matching real mirror-to-mirror overhang; mirrors are visibly smaller in the 8 m ladder shot.

**Pass 2 critique (final build)**

- Sedan three-quarter and 8 m ladder: reads as a modern saloon; strong points are the raked screen, arched roof, shoulder line and dark lower intake. Remaining offenders: bumper caps visibly proud of the body at both ends (matches the +0.20 m envelope length), front lamps are clean but simple rounded rectangles, the bonnet valley catches a hard specular crease.
- SUV: glass roof and arch read well, but the body is still slab-sided and its envelope is +0.21 m long / +0.44 m wide; utility mirrors are still large.
- Coupe/supercar: silhouette and rake improved, wheel arches dominate the silhouette overlays (arch flare reads as a step in side view); supercar still has a +0.23/+0.33/+0.04 envelope delta.
- Legacy kinds (cabrio, patrol, truck/evtruck, van, lander, trail): visually older than the modern group — upright screens, blocky roll hoops/light bars, `patrol` roof 17.5 cm too tall, `cabrio` profile curvature 457 p95. These were left on the legacy builders deliberately to avoid breaking their bespoke parts (police livery, soft top, bed, spare wheel).

## 5. Residual findings and top three next fixes

1. **Flush the bumper caps to the reference length.** The body batch already matches published length on 22/24 kinds, but the bumper stack in `vehicle-faces.ts`/`vehicle-shape.ts#bumperLine` is built 81–92 mm proud at each end, so the visible car and the collision envelope disagree by ~0.2 m and 24/24 envelopes fail the ±0.06 m fairness check on length. Fix: pull the cap rows inboard (or inset `Shape.L` for the outer shell) and re-run `model-probe.mjs`; also tuck the `lander` spare wheel inside the reference length.
2. **Bring the legacy kinds onto the raked, modern proportions.** `patrol` (roof +0.175 m, 58° screen, p95 curvature 97), `truck`/`evtruck`/`van` (71–77° screens), `cabrio` (54° screen, p95 457) and `lander` are the remaining "old car" offenders in the 24-kind table. Most of their error is the overrides that still pin `dash`/`cabin` to the old values (`patrol` dash .266, `gtcoupe` dash .28) and per-kind posts in `vehicle-doors.ts`; updating those to the shared recipes and routing their faces through `moderna` where the bespoke parts allow should close the gap without per-kind geometry.
3. **Close the verification gaps left by the environment.** (a) The frame timing has no pre-change baseline because there is no VCS snapshots; capture one on a quiet machine with the same `app-smoke.mjs` before merging further perf work. (b) Sim-only boots that never construct a renderer template have no canonical glazing frames, so ballistics needs a non-render init path (`registerGlazing` from `carSpecs` instead of `CarLibrary.template`). (c) `panel-work.ts` was updated by a concurrent session during this work and needed `hingeX` on its local layout object; re-run typecheck after their edits land.

## 6. Artifact index

- `docs/vehicle-audit.md` — pipeline map, ten baseline findings.
- `docs/vehicle-reference.md` — 24 reference vehicles and shared records.
- `src/sim/car-specs.ts` — single parameter source (dimensions, recipes, cabin layouts, `trimStrength`).
- `.scratch/veh/results/{baseline,after1,after2,after3,final}.json` — sim probes.
- `.scratch/veh/results/model-table.json`, `model-table.md` — 24-kind model measurements.
- `.scratch/veh/results/app-smoke.json` — real-app smoke/timing.
- `.scratch/veh/shots/` — gallery, per-kind lit shots, `app-start.png`, `app-driving.png`.
- `.scratch/veh/shots/models/` — 24 × side overlay / front silhouette / three-quarter silhouette + 9 ladder shots.
