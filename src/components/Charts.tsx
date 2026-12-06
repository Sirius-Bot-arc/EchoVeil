import {useId,useMemo,useState} from 'react'
import {fmtTick,logTicks,nearest,niceTicks} from '../lib/ticks'

export type Cls='orig'|'stego'|'diff'|'err'
export interface Series{name:string;x:number[];y:(number|null)[];cls:Cls}
const STYLE:Record<Cls,{c:string;dash?:string}>={orig:{c:'var(--c-orig)'},stego:{c:'var(--c-stego)',dash:'7 4'},diff:{c:'var(--c-diff)'},err:{c:'var(--c-err)',dash:'2 3'}}
const W=640,L=68,R=14,T=12,B=50

export function Term({t,d}:{t:string;d:string}){return <span tabIndex={0} title={d} aria-label={`${t}: ${d}`} className="cursor-help underline decoration-dotted underline-offset-2">{t}</span>}

export function ChartCard({title,what,suggests,cannot,terms,controls,children}:{title:string;what:React.ReactNode;suggests:React.ReactNode;cannot:string;terms?:[string,string][];controls?:React.ReactNode;children:React.ReactNode}){
  return <section className="rounded-2xl border-2 border-ink bg-sheet p-5" aria-label={title}>
    <h3 className="font-display text-xl">{title}</h3>
    <p className="mt-1 text-sm"><b>What am I looking at?</b> <span className="text-muted">{what}</span></p>
    {controls&&<div className="mt-3 flex flex-wrap items-end gap-3 text-sm">{controls}</div>}
    <div className="mt-3">{children}</div>
    <p className="mt-3 text-sm"><b>What does this result suggest?</b> <span className="text-muted">{suggests}</span></p>
    <p className="mt-1 text-sm"><b>What this cannot prove.</b> <span className="text-muted">{cannot}</span></p>
    {terms&&<details className="mt-2 text-sm"><summary className="cursor-pointer font-semibold">Terms used</summary><dl className="mt-1 space-y-1">{terms.map(([k,v])=><div key={k}><dt className="inline font-semibold">{k}: </dt><dd className="inline text-muted">{v}</dd></div>)}</dl></details>}
  </section>}

export function Legend({series}:{series:Series[]}){
  return <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs" aria-label="Legend">{series.map(s=><li key={s.name} className="flex items-center gap-2">
    <svg width="34" height="10" aria-hidden="true"><line x1="1" x2="33" y1="5" y2="5" stroke={STYLE[s.cls].c} strokeWidth="3" strokeDasharray={STYLE[s.cls].dash}/></svg>{s.name}</li>)}</ul>}

interface PlotProps{series:Series[];xLabel:string;yLabel:string;xDomain?:[number,number];xLog?:boolean;yLog?:boolean;zero?:boolean;bars?:boolean;height?:number;
  xFmt?:(v:number)=>string;yFmt?:(v:number)=>string;label:string;marker?:{x0:number;x1:number;name:string}}
/** Line or bar chart with labelled axes, grid, optional zero line, legend, pointer and keyboard tooltip. */
export function Plot({series,xLabel,yLabel,xDomain,xLog,yLog,zero,bars,height=270,xFmt=fmtTick,yFmt=fmtTick,label,marker}:PlotProps){
  const id=useId(),H=height,[cur,setCur]=useState<number|null>(null)
  const g=useMemo(()=>{
    const vis=series.map(s=>{const idx:number[]=[];s.x.forEach((x,i)=>{if((!xDomain||(x>=xDomain[0]&&x<=xDomain[1]))&&(!xLog||x>0))idx.push(i)});return idx})
    const xs=series.flatMap((s,k)=>vis[k].map(i=>s.x[i])),ys=series.flatMap((s,k)=>vis[k].map(i=>s.y[i]).filter((v):v is number=>v!=null&&Number.isFinite(v)&&(!yLog||v>0)))
    if(!xs.length||!ys.length)return null
    const bw=bars&&series[0].x.length>1?Math.abs(series[0].x[1]-series[0].x[0]):0
    let x0=xDomain?xDomain[0]:Math.min(...xs)-bw/2,x1=xDomain?xDomain[1]:Math.max(...xs)+bw/2
    let y0=Math.min(...ys),y1=Math.max(...ys)
    if(zero&&!yLog){y0=Math.min(y0,0);y1=Math.max(y1,0)}
    if(yLog){y0=10**Math.floor(Math.log10(y0));y1=10**Math.ceil(Math.log10(y1));if(y1<=y0)y1=y0*10}
    else{if(y1===y0){y0-=1;y1+=1}const p=(y1-y0)*.06;y0-=y0===0&&!zero?0:p;y1+=p}
    if(x1===x0){x0-=1;x1+=1}
    const fx=xLog?(v:number)=>Math.log10(v):(v:number)=>v,fy=yLog?(v:number)=>Math.log10(v):(v:number)=>v
    const px=(v:number)=>L+(fx(v)-fx(x0))/(fx(x1)-fx(x0))*(W-L-R),py=(v:number)=>H-B-(fy(v)-fy(y0))/(fy(y1)-fy(y0))*(H-B-T)
    return{vis,x0,x1,y0,y1,px,py,bw,xt:xLog?logTicks(x0,x1):niceTicks(x0,x1,6),yt:yLog?logTicks(y0,y1).filter(v=>[1,10].includes(+(v/10**Math.floor(Math.log10(v))).toFixed(6))):niceTicks(y0,y1,5)}
  },[series,xDomain,xLog,yLog,zero,bars,H])
  if(!g)return <p className="rounded-xl border-2 border-dashed border-ink p-4 text-sm text-muted">Not measured: no data points fall in this range.</p>
  const s0=series[0],v0=g.vis[0],ci=cur==null?null:Math.min(cur,v0.length-1)
  const path=(k:number)=>{let d='',pen=false;for(const i of g.vis[k]){const y=series[k].y[i];if(y==null||!Number.isFinite(y)||(yLog&&y<=0)){pen=false;continue}d+=`${pen?'L':'M'}${g.px(series[k].x[i]).toFixed(1)},${g.py(y).toFixed(1)}`;pen=true}return d}
  const at=(k:number,x:number)=>{const xs=g.vis[k].map(i=>series[k].x[i]);return xs.length?g.vis[k][nearest(xs,x)]:-1}
  const move=(e:React.PointerEvent<SVGSVGElement>)=>{const r=e.currentTarget.getBoundingClientRect(),vx=(e.clientX-r.left)/r.width*W;if(vx<L||vx>W-R)return
    const f=(vx-L)/(W-L-R),x=xLog?10**(Math.log10(g.x0)+f*(Math.log10(g.x1)-Math.log10(g.x0))):g.x0+f*(g.x1-g.x0);setCur(nearest(v0.map(i=>s0.x[i]),x))}
  const key=(e:React.KeyboardEvent)=>{const n=v0.length;if(e.key==='ArrowRight'){setCur(Math.min(n-1,(ci??-1)+1));e.preventDefault()}else if(e.key==='ArrowLeft'){setCur(Math.max(0,(ci??1)-1));e.preventDefault()}else if(e.key==='Escape')setCur(null)}
  const cx=ci==null?null:s0.x[v0[ci]]
  const rows=cx==null?[]:series.map((s,k)=>{const i=at(k,cx);return{name:s.name,cls:s.cls,x:s.x[i],y:i<0?null:s.y[i]}})
  const live=cx==null?'':`${xLabel}: ${xFmt(cx)}. ${rows.map(r=>`${r.name}: ${r.y==null?'not measured':yFmt(r.y)}`).join('; ')}`
  const tx=cx==null?0:g.px(cx),right=tx>W*.6,bx=right?tx-212:tx+10
  return <figure>
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y" role="img" aria-label={label} tabIndex={0} aria-describedby={`${id}-live`} onPointerMove={move} onPointerLeave={()=>setCur(null)} onKeyDown={key} onBlur={()=>setCur(null)}>
      <rect x={L} y={T} width={W-L-R} height={H-B-T} fill="none" stroke="var(--grid)"/>
      {g.xt.map(v=><g key={'x'+v}><line x1={g.px(v)} x2={g.px(v)} y1={T} y2={H-B} stroke="var(--grid)"/><text x={g.px(v)} y={H-B+15} fontSize="11" textAnchor="middle" fill="currentColor">{xFmt(v)}</text></g>)}
      {g.yt.map(v=><g key={'y'+v}><line x1={L} x2={W-R} y1={g.py(v)} y2={g.py(v)} stroke="var(--grid)"/><text x={L-6} y={g.py(v)+4} fontSize="11" textAnchor="end" fill="currentColor">{yFmt(v)}</text></g>)}
      {zero&&!yLog&&g.y0<0&&g.y1>0&&<g><line x1={L} x2={W-R} y1={g.py(0)} y2={g.py(0)} stroke="currentColor" strokeWidth="1.5"/><text x={W-R-2} y={g.py(0)-4} fontSize="10" textAnchor="end" fill="currentColor">zero reference</text></g>}
      {marker&&<rect x={Math.max(L,g.px(marker.x0))} width={Math.max(2,Math.min(W-R,g.px(marker.x1))-Math.max(L,g.px(marker.x0)))} y={T} height={H-B-T} fill="var(--c-stego)" opacity=".18"><title>{marker.name}</title></rect>}
      {bars?series[0].x.map((x,i)=>{const y=series[0].y[i];if(y==null||x<g.x0||x>g.x1)return null;const w=Math.max(1,g.px(x+g.bw/2)-g.px(x-g.bw/2)-1),y0=g.py(0);return <rect key={i} x={g.px(x)-w/2} width={w} y={Math.min(y0,g.py(y))} height={Math.abs(g.py(y)-y0)} fill={STYLE[series[0].cls].c}/>})
       :series.map((s,k)=><path key={s.name} d={path(k)} fill="none" stroke={STYLE[s.cls].c} strokeWidth="2" strokeDasharray={STYLE[s.cls].dash} strokeLinejoin="round"/>)}
      <text x={L+(W-L-R)/2} y={H-6} fontSize="12" textAnchor="middle" fill="currentColor" fontWeight="600">{xLabel}</text>
      <text transform={`translate(14 ${T+(H-B-T)/2}) rotate(-90)`} fontSize="12" textAnchor="middle" fill="currentColor" fontWeight="600">{yLabel}</text>
      {cx!=null&&<g pointerEvents="none"><line x1={tx} x2={tx} y1={T} y2={H-B} stroke="currentColor" strokeDasharray="3 3"/>
        {rows.map(r=>r.y!=null&&<circle key={r.name} cx={g.px(r.x)} cy={g.py(r.y)} r="4" fill="var(--sheet)" stroke={STYLE[r.cls].c} strokeWidth="2"/>)}
        <rect x={bx} y={T+4} width="202" height={18+rows.length*15} rx="6" fill="var(--sheet)" stroke="currentColor"/>
        <text x={bx+8} y={T+18} fontSize="11" fontWeight="700" fill="currentColor">{xFmt(cx)}</text>
        {rows.map((r,i)=><text key={r.name} x={bx+8} y={T+33+i*15} fontSize="11" fill="currentColor">{r.name.length>20?r.name.slice(0,19)+'…':r.name}: {r.y==null?'not measured':yFmt(r.y)}</text>)}</g>}
    </svg>
    <div id={`${id}-live`} aria-live="polite" className="sr-only-live">{live}</div>
    {!bars&&<Legend series={series}/>}
    <figcaption className="mt-1 text-xs text-muted">Hover, touch, or focus the chart and use ← → to read exact values.</figcaption>
  </figure>}
