# Vehicle reference dimensions

Every entry under `src/sim/car-specs.ts#carSpecs` is one shared parameter record. The simulation reads `length`, `width`, `height`, `wheelbase` and `wheelRadius` from it through `models` (handling numbers stay independent); the renderer reads the same record through `proportions()` for roof span, glass run, tumblehome, bonnet drop, deck rise, waist inset, wheel gap, rocker, bumper beam, roof finish, EV nose and cabin layout.

## Sources

Figures are published manufacturer / technical-spec dimensions for the named road car (or, for the limousine, a documented coachbuilt stretch on a 5.47 m saloon base), rounded to the nearest centimetre. Belt height is the shoulder line at the front door measured from the same reference body; rocker and bumper beam are the visible lower-body and bumper heights used by the damage contact model.

Reference classes:
- BMW 8 Series Convertible (G14), Lotus Emira V6, BMW 3 Series (G20), Land Rover Discovery, Ford Ranger Raptor, Dodge Charger Pursuit, coachbuilt stretch sedan, Hyundai i10, Dodge Challenger SRT Hellcat Widebody, Jeep Wrangler 2-door, BMW X3 (G01), BMW M5 (G90), Mercedes-AMG G 63 (W463A), Toyota Corolla Sedan, Tesla Model S, Tesla Model X, Volkswagen ID.3, Volkswagen Golf R (Mk8), Rivian R1T, Range Rover Sport (L461), Ferrari 296 GTB, Aston Martin DB12, Volvo V90 Cross Country, Volkswagen Multivan (T7).

## Shared records (24 kinds)

| Kind | Reference vehicle | L (m) | W (m) | H (m) | WB (m) | Wheel r (m) | Clearance (m) | Belt (m) | Sill (m) | Bumper (m) | Recipe | Roof | EV |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---|
| cabrio | BMW 8 Series Convertible (G14) | 4.85 | 1.90 | 1.35 | 2.82 | .340 | .123 | .878 | .188 | .322 | convertible | soft | no |
| coupe | Lotus Emira V6 | 4.41 | 1.90 | 1.26 | 2.58 | .340 | .115 | .769 | .145 | .288 | coupe | body | no |
| sedan | BMW 3 Series (G20) | 4.71 | 1.83 | 1.44 | 2.85 | .330 | .140 | .950 | .212 | .355 | sedan | body | no |
| suv | Land Rover Discovery | 4.96 | 2.00 | 1.85 | 2.92 | .390 | .220 | 1.129 | .315 | .420 | suv | glass | no |
| truck | Ford Ranger Raptor | 5.38 | 2.02 | 1.93 | 3.27 | .400 | .240 | 1.139 | .340 | .440 | pickup | body | no |
| patrol | Dodge Charger Pursuit | 5.04 | 1.91 | 1.46 | 3.05 | .360 | .130 | .934 | .205 | .350 | sedan | body | no |
| limo | Coachbuilt stretch sedan (base 5.47 m) | 7.48 | 1.98 | 1.50 | 5.23 | .360 | .140 | .945 | .210 | .345 | sedan | body | no |
| hatch | Hyundai i10 | 3.67 | 1.68 | 1.48 | 2.43 | .300 | .149 | .888 | .210 | .338 | hatch | glass | no |
| muscle | Dodge Challenger SRT Hellcat Widebody | 5.03 | 1.96 | 1.40 | 2.95 | .360 | .130 | .882 | .205 | .348 | muscle | body | no |
| trail | Jeep Wrangler 2-door | 4.33 | 1.89 | 1.85 | 2.46 | .390 | .250 | 1.110 | .355 | .470 | offroader | soft | no |
| crossover | BMW X3 (G01) | 4.72 | 1.89 | 1.68 | 2.86 | .380 | .204 | 1.075 | .288 | .405 | crossover | body | no |
| hardtop | BMW M5 (G90) | 5.10 | 1.98 | 1.51 | 3.00 | .360 | .120 | .906 | .195 | .332 | gt | contrast | no |
| lander | Mercedes-AMG G 63 (W463A) | 4.87 | 1.98 | 1.97 | 2.89 | .410 | .240 | 1.182 | .360 | .480 | offroader | contrast | no |
| compact | Toyota Corolla Sedan | 4.63 | 1.78 | 1.44 | 2.70 | .320 | .150 | .907 | .222 | .360 | sedan | glass | no |
| evsedan | Tesla Model S | 4.97 | 1.99 | 1.43 | 2.96 | .350 | .130 | .944 | .205 | .350 | sedan | glass | yes |
| evsuv | Tesla Model X | 5.04 | 1.99 | 1.68 | 2.97 | .400 | .160 | 1.126 | .255 | .385 | suv | glass | yes |
| evcompact | Volkswagen ID.3 | 4.26 | 1.81 | 1.56 | 2.77 | .330 | .150 | .920 | .218 | .352 | hatch | glass | yes |
| turbohatch | Volkswagen Golf R (Mk8) | 4.29 | 1.79 | 1.46 | 2.63 | .330 | .130 | .905 | .188 | .325 | hatch | glass | no |
| evtruck | Rivian R1T | 5.51 | 2.01 | 1.98 | 3.45 | .420 | .250 | 1.129 | .360 | .470 | pickup | glass | yes |
| luxsuv | Range Rover Sport (L461) | 4.95 | 2.05 | 1.80 | 3.00 | .410 | .200 | 1.170 | .298 | .418 | suv | glass | no |
| supercar | Ferrari 296 GTB | 4.57 | 1.96 | 1.19 | 2.60 | .350 | .100 | .702 | .132 | .262 | supercar | glass | no |
| gtcoupe | Aston Martin DB12 | 4.72 | 1.98 | 1.28 | 2.81 | .350 | .110 | .768 | .148 | .283 | gt | glass | no |
| wagon | Volvo V90 Cross Country | 4.95 | 1.90 | 1.54 | 2.94 | .360 | .160 | 1.047 | .238 | .365 | wagon | body | no |
| van | Volkswagen Multivan (T7) | 5.17 | 1.94 | 1.90 | 3.00 | .360 | .180 | 1.235 | .265 | .395 | van | body | no |

## Shared style recipes

Each `BodyStyle` row in `BODY_STYLES` holds the class proportions (dash from front axle, cabin length, rear glass run, tumblehome, bonnet drop, deck rise, waist inset, belt fraction, rocker, wheel gap, roof finish, utility/pickup/EV/tall/sport flags). A kind overrides a recipe value only where its reference vehicle genuinely differs (for example the long-bonnet Challenger and stretch limousine), and those overrides live in the same table, not in a renderer switch.

## Model error after the rebuild

The studio measures the assembled template envelope and compares it to the reference row. Run `.scratch/veh/model-probe.mjs` for the generated table; results are recorded in `docs/vehicle-verification.md`.
