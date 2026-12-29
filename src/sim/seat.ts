import {clamp,DEG,max} from '../core/math'

/** The driver's own seating position. Five values read by the rig, the eye and
 * the cockpit hardware together, so one adjustment moves all three in step.
 * Metres for the seat travel, radians for the angles. */
export interface SeatSetup {height:number;recline:number;slide:number;tilt:number;reach:number}
export type SeatField=keyof SeatSetup
export const seatFields:SeatField[]=['height','recline','slide','tilt','reach']
export const restSeat=():SeatSetup=>({height:0,recline:0,slide:0,tilt:0,reach:0})

/** Live position. Written by the cockpit controls, read by every consumer. */
export const seat:SeatSetup=restSeat()

/** Travel from the rest position, before the car's own stops narrow it. */
export const seatSpan:Record<SeatField,number>={height:.09,recline:14*DEG,slide:.14,tilt:10*DEG,reach:.09}
/** Ratchet pitch. The seat levers click from notch to notch, the wheel controls move smooth. */
export const seatPitch:Record<SeatField,number>={height:.018,recline:0,slide:.02,tilt:0,reach:0}
/** Pointer travel in css pixels across the whole range of each control. */
export const seatDrag:Record<SeatField,number>={height:180,recline:230,slide:200,tilt:230,reach:160}
/** One notch of a keyboard hold or a gamepad flick. */
export const seatKey:Record<SeatField,number>={height:.006,recline:1.1*DEG,slide:.007,tilt:1.1*DEG,reach:.005}
export const seatUnits:Record<SeatField,'cm'|'°'>={height:'cm',recline:'°',slide:'cm',tilt:'°',reach:'cm'}
/** The word for each end of a control's travel, shown in the cockpit label. */
export const seatWords:Record<SeatField,[string,string]>={
  height:['up','down'],recline:['back','upright'],slide:['back','forward'],
  tilt:['low','high'],reach:['in','out'],
}
/** Metres or degrees per unit of the stored value, for the readout. */
export const seatScale:Record<SeatField,number>={height:100,recline:1/DEG,slide:100,tilt:1/DEG,reach:100}

/* Sub-notch travel held between requests. A drag arrives as a fraction of a
 * millimetre per frame, and rounding each frame from the settled value alone never
 * crosses the half-notch that makes the lever click. */
const carry:Record<SeatField,number>={height:0,recline:0,slide:0,tilt:0,reach:0}

const notched=(f:SeatField,v:number)=>{
  const p=seatPitch[f]
  return p?Math.round(v/p)*p:v
}

/** Move one control by a raw delta. Reports when the request was refused at a
 * stop so the caller can show resistance rather than clamping silently. */
export function nudgeSeat(f:SeatField,from:number,delta:number,allowed:(v:number)=>boolean) {
  const raw=from+delta+carry[f],span=seatSpan[f]
  const want=clamp(raw,-span,span)
  const asked=notched(f,want)
  carry[f]=want-asked
  // Still inside the current notch: the click has not arrived, so nothing resisted.
  // Pushing past the end of the travel is the opposite, and has to say so.
  if(asked===from)return {value:from,blocked:Math.abs(raw)>span+1e-9}
  if(allowed(asked))return {value:asked,blocked:false}
  // Step back toward the rest position until the car accepts the pose.
  carry[f]=0
  const p=seatPitch[f]||want*.25
  for(let k=1;k<=4;k++){
    const v=notched(f,want*(1-p*k/max(Math.abs(want),1e-6)))
    // The notch the driver already occupies is the answer: hold there and resist,
    // rather than sliding them back a step they never asked for.
    if(v===from)return {value:from,blocked:true}
    if(allowed(v))return {value:v,blocked:true}
  }
  return {value:from,blocked:true}
}

/** Walk every control back toward the rest position until the pose is legal.
 * Used when a save or a car change leaves the driver inside the bodywork. */
export function settleSeat(from:SeatSetup,legal:(s:SeatSetup)=>boolean) {
  const out={...from}
  if(legal(out))return out
  for(const f of seatFields){
    for(let k=1;k<=12;k++){
      const v=out[f]*(1-k/12)
      const trial={...out,[f]:v}
      if(legal(trial)){out[f]=v;break}
      if(k===12)out[f]=0
    }
  }
  return legal(out)?out:restSeat()
}

/** Clamp a stored value into its travel. Anything unusable becomes the rest position. */
export function readSeat(v:unknown):SeatSetup {
  const out=restSeat()
  if(!v||typeof v!=='object')return out
  const o=v as Record<string,unknown>
  for(const f of seatFields){
    const n=o[f]
    if(typeof n==='number'&&Number.isFinite(n))out[f]=clamp(n,-seatSpan[f],seatSpan[f])
  }
  return out
}

export function applySeat(s:SeatSetup){for(const f of seatFields){seat[f]=s[f];carry[f]=0}}
export const copySeat=():SeatSetup=>({...seat})
export const seatResting=()=>seatFields.every(f=>Math.abs(seat[f])<1e-4)
