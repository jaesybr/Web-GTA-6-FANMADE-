import {PI,translate} from '../core/math'
import type {Marker} from '../sim/director'

export type Preference='city'|'express'|'comfort'
function stop(x:number,z:number,h:number,place:string,name:string,seed:number,preference:Preference,line:string){
  const center={x,z}
  const curb=translate(center,h,0,9.65)
  const post=translate(curb,h,4.8,-.8)
  const base=translate(center,h,0,4.18)
  const pickup:Marker={...base,radius:9.1,color:'blue',symbol:'V',key:'sunline-'+seed,label:'Vesper Line · '+place}
  const drop:Marker={...base,radius:9.1,color:'blue',symbol:'V',key:'arrival-'+seed,label:place}
  return {curb,post,h,name,seed,preference,line,place,pickup,drop}
}

// Stay clear of the permanent parked cars, trees and shop furniture. Each drop
// is the next pickup. Order is part of the save format via the completed count.
export const stops=[
  stop(0,85,0,'Vespera Grand','Noa',5,'city','Lume Pier, please. They’re saving me the last seat on the wheel.'),
  stop(0,-169,0,'Lume Pier','Leon',2,'express','Kestrel Point. My brother’s about to take the boat out without me.'),
  stop(393,-375,0,'Kestrel Point','Ines',8,'comfort','Over the bridge to The Heights. I’ve got a cake on my lap, so easy on the turns.'),
  stop(672,-245,PI,'The Heights','Ari',4,'city','Canal Bank, by the water. I’m meeting someone I haven’t seen in years.'),
  stop(584,79,PI,'Canal Bank','Jo',1,'express','Meridian Avenue. My band goes on in five and I’m the drummer.'),
  stop(780,201,PI,'Meridian Avenue','Max',10,'comfort','Porto Lume, please. The last driver took the corners on two wheels.'),
  stop(672,432,PI,'Porto Lume','Rae',3,'city','Gull’s End. The sunset from that bridge is worth the trip.'),
  stop(393,426,0,'Gull’s End','Vic',6,'express','Bastion Avenue, as fast as you can. I’ve got the keys to the whole shop.'),
  stop(188,309,0,'Bastion Avenue','Luz',11,'comfort','Palmera Avenue. Let’s take it easy. I’ve been on the water all day.'),
  stop(90,196,0,'Palmera Avenue','Sam',0,'city','Back to the Vespera Grand, please. Best little stretch of beach in Vespera.')
]
export type Stop=typeof stops[number]
