export function niceTicks(lo:number,hi:number,n=5):number[]{
  const span=hi-lo;if(!(span>0))return[lo]
  const raw=span/n,p=10**Math.floor(Math.log10(raw)),f=raw/p,step=(f<1.5?1:f<3?2:f<7?5:10)*p,out:number[]=[]
  for(let v=Math.ceil(lo/step-1e-9)*step;v<=hi+step*1e-9;v+=step)out.push(+v.toPrecision(12))
  return out}
export function logTicks(lo:number,hi:number):number[]{
  const out:number[]=[]
  if(!(lo>0)||!(hi>lo))return out
  for(let e=Math.floor(Math.log10(lo));e<=Math.ceil(Math.log10(hi));e++)for(const m of[1,2,5]){const v=m*10**e;if(v>=lo*(1-1e-9)&&v<=hi*(1+1e-9))out.push(+v.toPrecision(12))}
  return out}
export const fmtTick=(v:number)=>{const a=Math.abs(v);return a!==0&&(a>=1e5||a<1e-3)?v.toExponential(0):String(+v.toPrecision(4))}
/** Index of the value in sorted `xs` nearest to `x`. */
export function nearest(xs:number[],x:number):number{
  let lo=0,hi=xs.length-1
  while(hi-lo>1){const m=(lo+hi)>>1;if(xs[m]<x)lo=m;else hi=m}
  return Math.abs(xs[lo]-x)<=Math.abs(xs[hi]-x)?lo:hi}
