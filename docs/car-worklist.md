# Fleet worklist — real-reference cars, boots and interiors

Every kind in `sim/car-specs.ts` is a real published car; dimensions there are
its real measurements. This list tracks the boot/cargo rebuild per kind.
Geometry is parametric by body style (`render/coachwork.ts` bootWell), so a
style fix lands on every car using it; per-kind notes call out exceptions.

## Boot/cargo system (all kinds)

- **Notchback styles** (sedan/coupe/gt/muscle/supercar/compact/convertible):
  deep carpeted well (~0.42–0.48 m below the decklid), full-height seatback
  bulkhead with ski-hatch outline, false floor board over the spare well,
  parcel shelf under the rear glass with speaker grilles + high brake light,
  arch intrusions at the rear axle, rubber deck seal, scuff plate.
- **Tailgate styles** (hatch/crossover/suv/wagon/van/offroader + Model S
  liftback): flat load floor (~0.52–0.62 m deep) running from the tailgate
  lip to the rear seatbacks — no fixed parcel shelf blocking the bay;
  seatback trim panel with fold seams + ISOFIX points, rolled cargo cover
  stowed at the seatbacks, D-rings, side trim pockets, interior light,
  arch boxes at the rear axle.
- **Pickup** (truck, evtruck): open bed from the body builder, not a boot.
- **Limo**: sedan well stretched over the long rear overhang, plus the long
  car's extra case box.
- **Supercar** (Ferrari 296 GTB, mid-engine): shallow deck (0.26 m) — the
  space under that lid is engine bay on the real car; kept shallow on purpose.

## The fleet

| Kind | Reference | Style | Boot | Cargo depth target | Status |
|---|---|---|---|---|---|
| cabrio | BMW 8 Series Convertible | convertible | notchback well (soft-top stowage) | 0.32 m | rebuilt |
| coupe | Lotus Emira V6 | coupe | deep well, frunk is the real front trunk | 0.42 m | rebuilt |
| sedan | BMW 3 Series (G20) | sedan | deep well + false floor + spare | 0.48 m | rebuilt |
| suv | Land Rover Discovery | suv | full bay to 2nd-row seatbacks | 0.60 m | rebuilt |
| truck | Ford Ranger Raptor | pickup | open bed | bed (builder) | n/a |
| patrol | Dodge Charger Pursuit | sedan | deep well (police kit space) | 0.48 m | rebuilt |
| limo | Coachbuilt stretch sedan | sedan | long well + case box | 0.48 m | rebuilt |
| hatch | Hyundai i10 | hatch | bay to seatbacks, tiny-car dims | 0.50 m | rebuilt |
| muscle | Challenger SRT Hellcat | muscle | deep well | 0.44 m | rebuilt |
| trail | Jeep Wrangler 2-door | offroader | bay to seatbacks, upright tailgate | 0.58 m | rebuilt |
| crossover | BMW X3 (G01) | crossover | bay to seatbacks | 0.55 m | rebuilt |
| hardtop | BMW M5 (G90) | gt | deep well + false floor | 0.48 m | rebuilt |
| lander | Mercedes-AMG G 63 | offroader | upright tailgate bay | 0.60 m | rebuilt |
| compact | Toyota Corolla Sedan | sedan | deep well | 0.46 m | rebuilt |
| evsedan | Tesla Model S | sedan (liftback) | full liftback bay to seatbacks | 0.52 m | rebuilt |
| evsuv | Tesla Model X | suv | bay, falcon-wing doors unaffected | 0.60 m | rebuilt |
| evcompact | Volkswagen ID.3 | hatch | bay to seatbacks | 0.50 m | rebuilt |
| turbohatch | VW Golf R (Mk8) | hatch | bay to seatbacks | 0.50 m | rebuilt |
| evtruck | Rivian R1T | pickup | open bed + gear tunnel in cab | bed (builder) | n/a |
| luxsuv | Range Rover Sport (L461) | suv | bay to seatbacks | 0.60 m | rebuilt |
| supercar | Ferrari 296 GTB | supercar | shallow deck (engine below) | 0.26 m | rebuilt |
| gtcoupe | Aston Martin DB12 | gt | deep well | 0.44 m | rebuilt |
| wagon | Volvo V90 Cross Country | wagon | long flat bay to seatbacks | 0.58 m | rebuilt |
| van | VW Multivan (T7) | van | deep bay behind row 2 | 0.62 m | rebuilt |

## Interior notes (all kinds)

- Front cabin (driver POV) already carries dash, cluster, seats and trim from
  the same spec dimensions (`render/vehicle-cabin.ts`); rear bench with
  headrests is built for every closed kind and is what you see through an
  open tailgate — the cargo bulkhead trim now stops below the headrests so
  they read over the bay like the reference photos.
- Not yet per-car bespoke: wheel/trim colours and dash layouts still follow
  the shared style recipes. Per-kind interior kits (specific wheel, screen
  layout, seat stitching) are future work on top of this dimensional base.
