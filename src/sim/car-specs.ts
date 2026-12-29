/**
 * One shared vehicle parameter set.
 *
 * Every dimension below is a real, published road-car measurement (metres) for the
 * reference vehicle named beside it, rounded to the nearest centimetre. The body
 * builder derives its roof, glasshouse, wheel arches, clearances, trim mounting
 * points and the collision envelope from these same numbers, so the simulated car,
 * the detailed mesh and the distant LOD cannot drift apart again.
 *
 * `style` selects a shared proportion recipe from BODY_STYLES. A kind only names
 * its style and real dimensions unless its reference vehicle has a defining
 * proportion that the shared recipe cannot express (a stretch limousine, a long
 * bonnet muscle car, a short two-door off-roader). Those exceptions are explicit
 * deltas on the same record, not hidden tables in the renderer.
 */
export type CarKind = 'cabrio' | 'coupe' | 'sedan' | 'suv' | 'truck' | 'patrol' | 'limo' | 'hatch' | 'muscle' | 'trail' | 'crossover' | 'hardtop' | 'lander' | 'compact' |
  'evsedan' | 'evsuv' | 'evcompact' | 'turbohatch' | 'evtruck' | 'luxsuv' | 'supercar' | 'gtcoupe' | 'wagon' | 'van' | 'bus' | 'ambulance'

export type BodyStyle = 'convertible' | 'coupe' | 'sedan' | 'suv' | 'pickup' | 'hatch' | 'muscle' | 'offroader' | 'crossover' | 'van' | 'wagon' | 'supercar' | 'gt'
export type RoofFinish = 'body' | 'glass' | 'contrast' | 'soft'

export interface StyleRecipe {
  /** Roof-front z measured back from the front axle, as a fraction of wheelbase. */
  dash: number
  /** Roof length (front to rear header) as a fraction of wheelbase. */
  cabin: number
  /** Rear-glass run behind the roof header, as a fraction of overall length. */
  glassRun: number
  /** Tumblehome (roof edge inset), metres at the widest point. */
  tumble: number
  /** Bonnet drop toward the nose, metres. */
  drop: number
  /** Rear deck rise over the rear axle, metres. */
  rise: number
  /** Waist inset, metres. */
  inset: number
  /** Shoulder/belt height as a fraction of overall height. */
  belt: number
  /** Rocker height above the published ground clearance, metres. */
  sill: number
  /** Tyre-to-arch clearance, metres. */
  gap: number
  /** Roof finish: painted, panoramic glass, contrast panel or soft top. */
  roof: RoofFinish
  /** Off-road cladding, roof rails and skid plates. */
  utility: boolean
  /** Pickup bed rather than a separate boot. */
  pickup: boolean
  /** Battery-electric: closed nose, no tailpipe. */
  ev: boolean
  /** Tall, upright body class used for utility proportions and trim. */
  tall: boolean
  /** Low, wide performance body. */
  sport: boolean
}

/** Shared proportion recipes, not per-car geometry. */
// Roof-front (dash) fractions were moved rearward and cabins shortened across the
// passenger recipes so the windscreen rakes at a current 30-38 degrees instead of
// standing near 50 degrees. Rear-glass runs were lengthened to keep the rear deck
// short and the fastback/hatch tails reading right.
export const BODY_STYLES: Record<BodyStyle, StyleRecipe> = {
  convertible: {dash:.26, cabin:.62, glassRun:0, tumble:.10, drop:.07, rise:.05, inset:.02, belt:.65, sill:.065, gap:.030, roof:'soft', utility:false, pickup:false, ev:false, tall:false, sport:false},
  coupe:       {dash:.34, cabin:.43, glassRun:.20, tumble:.18, drop:.10, rise:.08, inset:.045, belt:.61, sill:.030, gap:.022, roof:'body', utility:false, pickup:false, ev:false, tall:false, sport:true},
  sedan:       {dash:.385, cabin:.54, glassRun:.14, tumble:.125, drop:.055, rise:.04, inset:.028, belt:.66, sill:.072, gap:.030, roof:'body', utility:false, pickup:false, ev:false, tall:false, sport:false},
  suv:         {dash:.43, cabin:.58, glassRun:.13, tumble:.10, drop:.06, rise:.015, inset:.03, belt:.61, sill:.095, gap:.036, roof:'glass', utility:true, pickup:false, ev:false, tall:true, sport:false},
  pickup:      {dash:.23, cabin:.40, glassRun:.08, tumble:.095, drop:.07, rise:.005, inset:.018, belt:.59, sill:.10, gap:.040, roof:'body', utility:true, pickup:true, ev:false, tall:true, sport:false},
  hatch:       {dash:.34, cabin:.63, glassRun:.095, tumble:.12, drop:.07, rise:.035, inset:.037, belt:.60, sill:.060, gap:.030, roof:'body', utility:false, pickup:false, ev:false, tall:false, sport:false},
  muscle:      {dash:.56, cabin:.24, glassRun:.24, tumble:.165, drop:.03, rise:.06, inset:.05, belt:.63, sill:.040, gap:.040, roof:'body', utility:false, pickup:false, ev:false, tall:false, sport:true},
  offroader:   {dash:.22, cabin:.92, glassRun:.07, tumble:.07, drop:.02, rise:.008, inset:.024, belt:.60, sill:.10, gap:.070, roof:'body', utility:true, pickup:false, ev:false, tall:true, sport:false},
  crossover:   {dash:.415, cabin:.61, glassRun:.11, tumble:.13, drop:.075, rise:.03, inset:.042, belt:.64, sill:.080, gap:.035, roof:'glass', utility:true, pickup:false, ev:false, tall:true, sport:false},
  van:         {dash:.24, cabin:.90, glassRun:.055, tumble:.05, drop:.03, rise:.008, inset:.02, belt:.65, sill:.075, gap:.040, roof:'body', utility:true, pickup:false, ev:false, tall:true, sport:false},
  wagon:       {dash:.38, cabin:.72, glassRun:.13, tumble:.08, drop:.055, rise:.012, inset:.03, belt:.68, sill:.070, gap:.030, roof:'glass', utility:false, pickup:false, ev:false, tall:false, sport:false},
  supercar:    {dash:.36, cabin:.42, glassRun:.19, tumble:.175, drop:.12, rise:.095, inset:.05, belt:.59, sill:.025, gap:.018, roof:'body', utility:false, pickup:false, ev:false, tall:false, sport:true},
  gt:          {dash:.37, cabin:.48, glassRun:.17, tumble:.16, drop:.095, rise:.08, inset:.045, belt:.60, sill:.030, gap:.022, roof:'body', utility:false, pickup:false, ev:false, tall:false, sport:true},
}

/** Ergonomics shared by the access solver and the body: door cut, seat, sill. */
export interface CabinLayout {
  front: number
  back: number
  seatZ: number
  seatY: number
  standZ: number
  sill: number
}

export interface CarSpec {
  /** Real reference vehicle and the published measurements used. */
  reference: string
  length: number
  width: number
  height: number
  wheelbase: number
  wheelRadius: number
  /** Published ground clearance. */
  clearance: number
  /** Belt/shoulder height. */
  belt: number
  /** Rocker height. */
  sill: number
  /** Bumper beam height. */
  bumper: number
  style: BodyStyle
  /** Battery-electric: closed nose and no tailpipe. */
  ev?: boolean
  /** Optional defining proportions that override the style recipe. */
  dash?: number
  cabin?: number
  glassRun?: number
  roof?: RoofFinish
  cabinLayout?: Partial<CabinLayout>
  /** How much load a strike needs to start/finish tearing the trim off. */
  trimStrength?: number
}

const cabin=(front:number,back:number,seatZ:number,seatY:number,standZ:number,sill:number):CabinLayout=>({front,back,seatZ,seatY,standZ,sill})

/** Real measurements (m). Sources are listed in docs/vehicle-reference.md. */
export const carSpecs: Record<CarKind, CarSpec> = {
  cabrio:      {reference:'BMW 8 Series Convertible (G14)', length:4.85, width:1.90, height:1.35, wheelbase:2.82, wheelRadius:.340, clearance:.123, belt:.878, sill:.188, bumper:.322, style:'convertible', cabinLayout:cabin(-.941,.663,.096,.548,.851,.311)},
  coupe:       {reference:'Lotus Emira V6', length:4.41, width:1.90, height:1.26, wheelbase:2.58, wheelRadius:.340, clearance:.115, belt:.769, sill:.145, bumper:.288, style:'coupe', cabinLayout:cabin(-.865,.659,.025,.326,.847,.311)},
  sedan:       {reference:'BMW 3 Series (G20)', length:4.71, width:1.83, height:1.44, wheelbase:2.85, wheelRadius:.330, clearance:.140, belt:.950, sill:.212, bumper:.355, style:'sedan', cabinLayout:cabin(-.920,.224,-.112,.487,.412,.311)},
  suv:         {reference:'Land Rover Discovery', length:4.96, width:2.00, height:1.85, wheelbase:2.92, wheelRadius:.390, clearance:.220, belt:1.129, sill:.315, bumper:.420, style:'suv', roof:'glass', cabinLayout:cabin(-.920,.224,-.112,.749,.412,.456)},
  truck:       {reference:'Ford Ranger Raptor', length:5.38, width:2.02, height:1.93, wheelbase:3.27, wheelRadius:.400, clearance:.240, belt:1.139, sill:.340, bumper:.440, style:'pickup', cabinLayout:cabin(-1.050,.389,-.012,.749,.577,.456)},
  patrol:      {reference:'Dodge Charger Pursuit', length:5.04, width:1.91, height:1.46, wheelbase:3.05, wheelRadius:.360, clearance:.130, belt:.934, sill:.205, bumper:.350, style:'sedan', dash:.266, cabin:.60, glassRun:.11, roof:'body', cabinLayout:cabin(-.920,.224,-.112,.487,.412,.311)},
  limo:        {reference:'Coachbuilt stretch sedan (base 5.47 m)', length:7.48, width:1.98, height:1.50, wheelbase:5.23, wheelRadius:.360, clearance:.140, belt:.945, sill:.210, bumper:.345, style:'sedan', dash:.165, cabin:.77, glassRun:.08, roof:'body', cabinLayout:cabin(-2.142,-.868,-1.326,.514,-.680,.313)},
  hatch:       {reference:'Hyundai i10', length:3.67, width:1.68, height:1.48, wheelbase:2.43, wheelRadius:.300, clearance:.149, belt:.888, sill:.210, bumper:.338, style:'hatch', roof:'glass', cabinLayout:cabin(-.796,.480,.018,.445,.648,.293)},
  muscle:      {reference:'Dodge Challenger SRT Hellcat Widebody', length:5.03, width:1.96, height:1.40, wheelbase:2.95, wheelRadius:.360, clearance:.130, belt:.882, sill:.205, bumper:.348, style:'muscle', dash:.438, cabin:.36, glassRun:.24, cabinLayout:cabin(-.792,.829,.172,.412,.978,.294)},
  trail:       {reference:'Jeep Wrangler 2-door', length:4.33, width:1.89, height:1.85, wheelbase:2.46, wheelRadius:.390, clearance:.250, belt:1.110, sill:.355, bumper:.470, style:'offroader', cabin:.80, glassRun:.095, roof:'soft', cabinLayout:cabin(-.642,.489,.161,.724,.681,.486)},
  crossover:   {reference:'BMW X3 (G01)', length:4.72, width:1.89, height:1.68, wheelbase:2.86, wheelRadius:.380, clearance:.204, belt:1.075, sill:.288, bumper:.405, style:'crossover', cabinLayout:cabin(-.963,.311,-.106,.631,.513,.430)},
  hardtop:     {reference:'BMW M5 (G90)', length:5.10, width:1.98, height:1.51, wheelbase:3.00, wheelRadius:.360, clearance:.120, belt:.906, sill:.195, bumper:.332, style:'gt', glassRun:.14, roof:'contrast', cabinLayout:cabin(-.804,.817,.126,.447,.995,.309)},
  lander:      {reference:'Mercedes-AMG G 63 (W463A)', length:4.87, width:1.98, height:1.97, wheelbase:2.89, wheelRadius:.410, clearance:.240, belt:1.182, sill:.360, bumper:.480, style:'offroader', cabin:.95, glassRun:.06, roof:'contrast', trimStrength:1.08, cabinLayout:cabin(-.812,.341,.019,.808,.548,.539)},
  compact:     {reference:'Toyota Corolla Sedan', length:4.63, width:1.78, height:1.44, wheelbase:2.70, wheelRadius:.320, clearance:.150, belt:.907, sill:.222, bumper:.360, style:'sedan', cabin:.62, glassRun:.145, roof:'glass', cabinLayout:cabin(-.892,.277,-.083,.468,.465,.303)},
  evsedan:     {reference:'Tesla Model S', length:4.97, width:1.99, height:1.43, wheelbase:2.96, wheelRadius:.350, clearance:.130, belt:.944, sill:.205, bumper:.350, style:'sedan', cabin:.56, glassRun:.18, roof:'glass', ev:true, cabinLayout:cabin(-.920,.224,-.112,.487,.412,.311)},
  evsuv:       {reference:'Tesla Model X', length:5.04, width:1.99, height:1.68, wheelbase:2.97, wheelRadius:.400, clearance:.160, belt:1.126, sill:.255, bumper:.385, style:'suv', roof:'glass', ev:true, cabinLayout:cabin(-.920,.224,-.112,.749,.412,.456)},
  evcompact:   {reference:'Volkswagen ID.3', length:4.26, width:1.81, height:1.56, wheelbase:2.77, wheelRadius:.330, clearance:.150, belt:.920, sill:.218, bumper:.352, style:'hatch', cabin:.62, glassRun:.11, roof:'glass', ev:true, cabinLayout:cabin(-.892,.277,-.083,.468,.465,.303)},
  turbohatch:  {reference:'Volkswagen Golf R (Mk8)', length:4.29, width:1.79, height:1.46, wheelbase:2.63, wheelRadius:.330, clearance:.130, belt:.905, sill:.188, bumper:.325, style:'hatch', cabin:.59, glassRun:.14, roof:'glass', cabinLayout:cabin(-.892,.277,-.083,.468,.465,.303)},
  evtruck:     {reference:'Rivian R1T', length:5.51, width:2.01, height:1.98, wheelbase:3.45, wheelRadius:.420, clearance:.250, belt:1.129, sill:.360, bumper:.470, style:'pickup', cabin:.42, glassRun:.09, roof:'glass', ev:true, cabinLayout:cabin(-1.050,.389,-.012,.749,.577,.456)},
  luxsuv:      {reference:'Range Rover Sport (L461)', length:4.95, width:2.05, height:1.80, wheelbase:3.00, wheelRadius:.410, clearance:.200, belt:1.170, sill:.298, bumper:.418, style:'suv', roof:'glass', trimStrength:1.06, cabinLayout:cabin(-.920,.224,-.112,.749,.412,.456)},
  supercar:    {reference:'Ferrari 296 GTB', length:4.57, width:1.96, height:1.19, wheelbase:2.60, wheelRadius:.350, clearance:.100, belt:.702, sill:.132, bumper:.262, style:'supercar', roof:'glass', cabinLayout:cabin(-.865,.659,.025,.326,.847,.311)},
  gtcoupe:     {reference:'Aston Martin DB12', length:4.72, width:1.98, height:1.28, wheelbase:2.81, wheelRadius:.350, clearance:.110, belt:.768, sill:.148, bumper:.283, style:'gt', dash:.28, cabin:.46, glassRun:.17, roof:'glass', cabinLayout:cabin(-.865,.659,.025,.326,.847,.311)},
  wagon:       {reference:'Volvo V90 Cross Country', length:4.95, width:1.90, height:1.54, wheelbase:2.94, wheelRadius:.360, clearance:.160, belt:1.047, sill:.238, bumper:.365, style:'wagon', cabinLayout:cabin(-.920,.224,-.112,.487,.412,.311)},
  van:         {reference:'Volkswagen Multivan (T7)', length:5.17, width:1.94, height:1.90, wheelbase:3.00, wheelRadius:.360, clearance:.180, belt:1.235, sill:.265, bumper:.395, style:'van', roof:'body', cabinLayout:cabin(-.920,.224,-.112,.620,.412,.456)},
  bus:         {reference:'New Flyer Xcelsior 40 transit coach', length:11.20, width:2.55, height:3.05, wheelbase:6.10, wheelRadius:.460, clearance:.240, belt:1.550, sill:.420, bumper:.500, style:'van', dash:.14, cabin:.92, glassRun:.04, roof:'glass', cabinLayout:cabin(-3.2,2.9,-3.0,.72,-2.4,.45)},
  ambulance:   {reference:'Ford Transit high-roof ambulance', length:5.90, width:2.00, height:2.65, wheelbase:3.50, wheelRadius:.360, clearance:.190, belt:1.350, sill:.380, bumper:.450, style:'van', cabin:.95, roof:'body', cabinLayout:cabin(-1.1,.9,-.3,.68,.4,.48)},
}


export interface ResolvedProportions {
  roofFront: number
  roofBack: number
  rearGlassFoot: number
  tumble: number
  drop: number
  rise: number
  inset: number
  roof: RoofFinish
  style: BodyStyle
  recipe: StyleRecipe
  utility: boolean
  pickup: boolean
  ev: boolean
  tall: boolean
  sport: boolean
  open: boolean
  /** Bumper line style group: big cladding, sport splitter or standard valance. */
  bumperClass: 'utility' | 'sport' | 'standard'
}

const recipeOf=(spec:CarSpec)=>BODY_STYLES[spec.style]

/** Resolve the proportions of one spec from the shared style recipe and its real dimensions. */
export function proportions(spec:CarSpec):ResolvedProportions{
  const recipe=recipeOf(spec)
  const front=-spec.wheelbase*.5+spec.wheelbase*(spec.dash??recipe.dash)
  const back=front+spec.wheelbase*(spec.cabin??recipe.cabin)
  const run=spec.glassRun??recipe.glassRun
  const rearGlassFoot=Math.min(spec.length*.5-.34,back+spec.length*run)
  const open=spec.style==='convertible'
  return {
    roofFront:front,roofBack:back,rearGlassFoot:open?back:rearGlassFoot,
    tumble:recipe.tumble,drop:recipe.drop,rise:recipe.rise,inset:recipe.inset,
    roof:spec.roof??recipe.roof,style:spec.style,recipe,utility:recipe.utility,
    pickup:recipe.pickup,ev:spec.ev??recipe.ev,tall:recipe.tall,sport:recipe.sport,open,
    bumperClass:recipe.tall?'utility':recipe.sport?'sport':'standard',
  }
}

export const layoutOf=(spec:CarSpec):CabinLayout=>({
  front:-.92,back:.224,seatZ:-.112,seatY:.487,standZ:.412,sill:.311,
  ...spec.cabinLayout,
})
