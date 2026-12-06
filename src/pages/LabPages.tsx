import {useEffect,useState} from 'react'
import {Shell,FilePick,Badge,Empty,RunState,useRun,useBackend,card,fmt} from '../components/Lab'
import {api,ApiError,AudioMeta,AnalyzeResponse,AttackResponse,DctParams,DwtParams,Method,MethodParams,EmbedResponse,ExtractResponse,b64ToFile,session} from '../api/client'
import {methods} from '../content'
export const H=({children}:{children:React.ReactNode})=><h2 className="mb-3 font-display text-xl">{children}</h2>
export const Btn=({children,disabled,onClick}:{children:React.ReactNode;disabled:boolean;onClick:()=>void})=><button type="button" disabled={disabled} onClick={onClick} className="rounded-full bg-cobalt px-6 py-3 font-semibold text-paper disabled:opacity-40">{children}</button>
export const Row=({k,v}:{k:string;v:React.ReactNode})=><tr><th scope="row" className="p-2 text-left font-semibold">{k}</th><td className="p-2">{v}</td></tr>
const base:DctParams={frameSize:1024,bandStart:40,bandCount:8,delta:60}
const Delta=({v,set}:{v:number;set:(n:number)=>void})=><label className="block text-sm font-semibold">Embedding strength (delta): {v}<input type="range" min={10} max={400} step={10} value={v} onChange={e=>set(+e.target.value)} className="block w-full"/></label>
export const UseLast=({k,onUse}:{k:'stego'|'original';onUse:(f:File)=>void})=>session[k]?<button type="button" onClick={()=>onUse(session[k]!)} className="mt-2 rounded-full border-2 border-ink px-3 py-1 text-sm font-semibold">Use the last {k==='stego'?'embedded (stego)':'original'} file from this session</button>:null
const dwtBase:DwtParams={wavelet:'haar',level:3,stride:4,delta:40}
export function useMethodSettings(){
 const [method,setMethod]=useState<Method>('dct'),[dct,setDct]=useState<DctParams>(base),[dwt,setDwt]=useState<DwtParams>(dwtBase)
 const params:MethodParams=method==='dct'?dct:dwt
 const panel=<div><fieldset><legend className="sr-only">Method</legend>{([['dct','DCT'],['dwt','DWT (Haar wavelet)'],['mdct','MDCT'],['hybrid','Hybrid frequency-domain method']] as const).map(([k,n])=>{const ok=k==='dct'||k==='dwt';return <label key={k} className={`mb-2 flex items-center gap-2 ${ok?'':'opacity-60'}`}><input type="radio" name="method" checked={method===k} disabled={!ok} onChange={()=>setMethod(k as Method)}/>{n} <Badge s={ok?'Implemented':'Planned'}/></label>})}</fieldset>
  {method==='dct'?<><p className="mt-2 text-sm">DCT: cuts channel 0 into 1024-sample frames, transforms each to cosine coefficients, and hides one bit in each of coefficients 40 to 47 (quantisation index modulation).</p><div className="mt-3"><Delta v={dct.delta} set={n=>setDct({...dct,delta:n})}/></div><p className="text-xs text-muted">Fixed: frame 1024, coefficients 40 to 47, channel 0 only.</p></>
  :<><p className="mt-2 text-sm">DWT: splits channel 0 into approximation and detail coefficients (Haar wavelet), hides one bit in every stride-th detail coefficient of the chosen level (quantisation index modulation), then rebuilds the audio.</p>
   <label className="mt-3 block text-sm font-semibold">Decomposition level<select value={dwt.level} onChange={e=>setDwt({...dwt,level:+e.target.value})} className="mt-1 block w-full rounded-xl border-2 border-ink bg-paper p-2">{[1,2,3,4,5,6].map(l=><option key={l} value={l}>{l}</option>)}</select></label>
   <label className="mt-3 block text-sm font-semibold">Stride (use every n-th coefficient)<input type="number" min={1} max={64} value={dwt.stride} onChange={e=>setDwt({...dwt,stride:Math.min(64,Math.max(1,+e.target.value||1))})} className="mt-1 block w-full rounded-xl border-2 border-ink bg-paper p-2"/></label>
   <div className="mt-3"><Delta v={dwt.delta} set={n=>setDwt({...dwt,delta:n})}/></div><p className="text-xs text-muted">Fixed: Haar wavelet, channel 0 only. A smaller stride gives more capacity; a higher level uses a lower frequency band.</p></>}</div>
 return {method,params,key:method+JSON.stringify(params),panel,apply:(m:Method,p:MethodParams)=>{setMethod(m);if(m==='dct')setDct(p as DctParams);else setDwt(p as DwtParams)}}}
export function Embed(){
 const {state}=useBackend()
 const [f,setF]=useState<File|null>(null),[msg,setMsg]=useState(''),ms=useMethodSettings()
 const [meta,setMeta]=useState<AudioMeta|null>(null),[metaErr,setMetaErr]=useState('')
 const p=ms.params,bytes=new TextEncoder().encode(msg).length,r=useRun<EmbedResponse>()
 useEffect(()=>{setMeta(null);setMetaErr('');if(!f||state!=='up')return;let live=true
  api.validate(f,ms.method,p).then(m=>live&&setMeta(m)).catch(e=>live&&setMetaErr(e instanceof ApiError?e.message:'Could not validate (backend problem).'));return()=>{live=false}},[f,state,ms.key])// eslint-disable-line
 const fits=!!meta&&bytes>0&&bytes<=meta.capacity.maxPayloadBytes
 const out=r.data,[outFile,setOut]=useState<File|null>(null),[outUrl,setOutUrl]=useState('')
 useEffect(()=>{if(!out){setOut(null);return}setOut(b64ToFile(out.stegoWavB64,'stego.wav'))},[out])
 useEffect(()=>{if(!outFile){setOutUrl('');return}const u=URL.createObjectURL(outFile);setOutUrl(u);return()=>URL.revokeObjectURL(u)},[outFile])
 const go=()=>r.run(async()=>{const e=await api.embed(f!,msg,ms.method,p);session.stego=b64ToFile(e.stegoWavB64,'stego.wav');session.original=f!;session.message=msg;session.params=e.params;session.method=ms.method;return e})
 return <Shell title="Embed Studio" blurb="A workbench: cover audio and message on the left, method on the right, result at the bottom.">
 <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]"><div className="space-y-5">
  <section className={card}><H>1 · Cover audio</H><FilePick label="Cover audio (WAV)" file={f} onFile={x=>{setF(x);r.reset()}} preview/>
   {metaErr&&<p role="alert" className="mt-2 text-sm font-semibold" style={{color:'var(--err)'}}>⚠ {metaErr}</p>}
   {meta&&<p className="mt-2 text-sm">{meta.durationSec.toFixed(2)} s · {meta.sampleRate} Hz · {meta.channels} ch · {meta.samples} samples</p>}
   {f&&state!=='up'&&<p className="mt-2 text-sm text-muted">Start the backend to read duration and capacity.</p>}</section>
  <section className={card}><H>2 · Secret message</H><label className="sr-only" htmlFor="msg">Secret message</label><textarea id="msg" value={msg} onChange={e=>setMsg(e.target.value)} rows={4} className="w-full rounded-xl border-2 border-ink bg-paper p-3" placeholder="A short message"/>
   <p className="mt-2 text-sm">Payload: <b>{bytes} bytes</b> ({bytes*8} bits) + {meta?.capacity.overheadBytes??9} bytes framing.{meta&&<> This audio can hold up to <b>{meta.capacity.maxPayloadBytes} bytes</b> with these settings ({meta.capacity.bits} bits from {meta.capacity.frames} {meta.capacity.unit}).</>}</p>
   {meta&&bytes>meta.capacity.maxPayloadBytes&&<p role="alert" className="text-sm font-semibold" style={{color:'var(--err)'}}>⚠ Message too long for this file. Shorten it or use longer audio.</p>}</section></div>
  <section className={card}><H>3 · Method and settings</H>{ms.panel}<p className="mt-2 text-xs text-muted">Keep these settings: extraction needs the same method and values.</p></section></div>
 <section className={`${card} mt-5`}><H>4 · Stego audio and measurements</H>
  <Btn disabled={state!=='up'||!f||!fits||r.st==='processing'} onClick={go}>{r.st==='processing'?'Embedding…':'Embed message'}</Btn>
  <p className="mt-1 text-xs text-muted">{state!=='up'?'Enabled when the backend is reachable.':!f?'Choose a cover WAV.':bytes===0?'Enter a message.':!fits?'Message does not fit.':'Ready.'}</p><RunState r={r}/>
  {out?<div className="mt-3 space-y-3"><p className="font-semibold">✓ Embedded. The backend re-extracted the message from the rounded output before returning it.</p>
   <audio controls src={outUrl} className="w-full"/><a href={outUrl} download="stego.wav" className="inline-block rounded-full border-2 border-ink px-4 py-1 font-semibold">Download stego WAV</a>
   <div className="overflow-x-auto"><table className="text-sm"><tbody><Row k="Method" v={out.method.toUpperCase()}/><Row k="SNR (dB)" v={fmt(out.metrics.snrDb)}/><Row k="RMSE (16-bit units)" v={fmt(out.metrics.rmse,3)}/><Row k="Normalised RMSE (÷32768)" v={out.metrics.nrmse.toExponential(2)}/>
    <Row k="Payload / framed bits" v={`${out.embedding.payloadBits} / ${out.embedding.framedBits}`}/><Row k="Capacity used" v={`${(out.embedding.usedFraction*100).toFixed(1)}% of ${out.embedding.capacity.bits} bits`}/><Row k="Capacity rate" v={`${fmt(out.embedding.capacity.bitsPerSecond,1)} bits/s`}/><Row k="Settings" v={JSON.stringify(out.params)}/></tbody></table></div>
   <p className="text-sm text-muted">{out.notes} Objective metrics do not replace listening: play the original and the stego file. Keep the settings above, because extraction needs them.</p></div>
  :<div className="mt-3"><Empty>No result yet. Nothing has been embedded.</Empty></div>}</section></Shell>}
const STAT:Record<string,[string,string]>={ok:['✓ Message recovered','The header was found and the integrity check passed.'],no_payload:['No valid payload found','No EchoVeil header was found. The file may contain no message, or the method or settings do not match, or the audio was changed.'],truncated:['Payload truncated','A header was found, but the audio is too short for the message it declares.'],corrupted:['Payload corrupted','A header was found, but the integrity check failed. The audio was probably modified after embedding.']}
export function Recover(){
 const {state}=useBackend()
 const [f,setF]=useState<File|null>(null),r=useRun<ExtractResponse>(),ms=useMethodSettings(),p=ms.params
 const d=r.data
 return <Shell title="Message Recovery" blurb="Not every audio file contains a hidden message, and failing to recover one does not prove none exists.">
 <div className="mx-auto max-w-3xl space-y-5">
  <div><FilePick label="Stego audio (WAV)" file={f} onFile={x=>{setF(x);r.reset()}} preview/><UseLast k="stego" onUse={x=>{setF(x);r.reset();if(session.params&&session.method)ms.apply(session.method,session.params)}}/></div>
  <section className={card}><H>Extraction method and settings</H>{ms.panel}<p className="mt-2 text-xs text-muted">Method and settings must match those used when embedding.</p></section>
  <div><Btn disabled={state!=='up'||!f||r.st==='processing'} onClick={()=>r.run(()=>api.extract(f!,ms.method,p))}>{r.st==='processing'?'Extracting…':'Attempt recovery'}</Btn><RunState r={r}/></div>
  <section aria-live="polite" className="rounded-3xl border-4 border-ink p-6" style={{background:'var(--mint)',color:'var(--ink)'}}><p className="font-hand text-2xl">Recovered message</p>
   {d?.status==='ok'?<p className="mt-2 whitespace-pre-wrap break-words font-display text-3xl">{d.message}</p>:<p className="mt-2 font-display text-3xl">—</p>}
   <p className="mt-2 text-sm">{d?`${STAT[d.status][0]}. ${d.detail}`:'Nothing recovered. No extraction has run.'}</p></section>
  <section className={card}><H>Diagnostics</H><table className="text-sm"><tbody><Row k="Status" v={d?STAT[d.status][0]:'Not run'}/><Row k="Explanation" v={d?STAT[d.status][1]:'—'}/><Row k="Method" v={d?d.method.toUpperCase():'—'}/><Row k="Settings used" v={d?JSON.stringify(d.params):'—'}/></tbody></table></section>
  <details className={card}><summary className="cursor-pointer font-semibold">Why recovery can fail</summary><ul className="mt-2 list-disc pl-5 text-sm"><li>The file never contained a message.</li><li>Different delta or method than at embedding time.</li><li>Compression, resampling, noise or trimming changed the carrier.</li><li>Unsupported or invalid audio (shown as an error, not as a status).</li></ul><p className="mt-2 text-sm">Recovering a message does not show it was undetectable.</p></details></div></Shell>}
type F={k:string;l:string;min:number;max:number;step:number;v:number}
const T:Record<string,{n:string;f:F[];what:string}>={
 noise:{n:'Additive noise',what:'Adds seeded Gaussian noise at a target SNR (reproducible).',f:[{k:'snrDb',l:'Target SNR (dB)',min:0,max:60,step:1,v:30}]},
 gain:{n:'Gain change',what:'Multiplies amplitude by a factor (clips if above full scale).',f:[{k:'factor',l:'Gain factor',min:0.1,max:2,step:0.1,v:0.5}]},
 resample:{n:'Resampling',what:'Converts to another rate and back; output keeps the original rate.',f:[{k:'targetRate',l:'Intermediate rate (Hz)',min:8000,max:48000,step:1000,v:16000}]},
 crop:{n:'Cropping',what:'Removes audio from the start or end, which can shift frame alignment.',f:[{k:'ms',l:'Removed (ms)',min:1,max:2000,step:1,v:10}]},
 lossy:{n:'Lossy compression (MP3)',what:'MP3 encode then decode through FFmpeg. Only available if FFmpeg with libmp3lame is installed on the backend machine.',f:[{k:'bitrateKbps',l:'Bitrate (kbps)',min:64,max:320,step:32,v:128}]}}
type Rec={method:Method;n:number;kind:string;params:Record<string,number|string>;res:AttackResponse}
export function Robustness(){
 const {state,health}=useBackend()
 const [f,setF]=useState<File|null>(null),[msg,setMsg]=useState(''),[kind,setKind]=useState('noise'),[prm,setPrm]=useState<Record<string,number|string>>({snrDb:30}),[where,setWhere]=useState('start')
 const [log,setLog]=useState<Rec[]>([]),r=useRun<AttackResponse>(),ms=useMethodSettings(),p=ms.params,t=T[kind]
 const avail=(k:string)=>!!health?.transforms[k]
 const pick=(k:string)=>{setKind(k);setPrm(Object.fromEntries(T[k].f.map(x=>[x.k,x.v])));r.reset()}
 const last=log[log.length-1]?.res,[url,setUrl]=useState('')
 useEffect(()=>{if(!last){setUrl('');return}const u=URL.createObjectURL(b64ToFile(last.transformedWavB64,'t.wav'));setUrl(u);return()=>URL.revokeObjectURL(u)},[last])
 const go=()=>r.run(async()=>{const params=kind==='crop'?{...prm,where}:{...prm};const res=await api.attack(f!,kind,params,ms.method,p,msg);setLog(l=>[...l,{n:l.length+1,method:ms.method,kind,params,res}]);return res})
 return <Shell title="Robustness & Attack Lab" blurb="Controlled stress tests, not malicious attacks: change the audio, then check whether recovery still works. One run is one condition.">
 <ol className="mb-6 grid gap-2 sm:grid-cols-4">{['Baseline stego audio','Transformation','Recovery attempt','Compare results'].map((s,i)=><li key={s} className="rounded-xl border-2 border-ink p-3 text-sm font-semibold" style={{background:i%2?'var(--blue)':'var(--mint)',color:'var(--ink)'}}>{i+1}. {s}</li>)}</ol>
 <div className="grid gap-5 lg:grid-cols-[1fr_1.2fr]"><div className="space-y-5">
  <div><FilePick label="Baseline stego audio (WAV)" file={f} onFile={setF} preview/><UseLast k="stego" onUse={x=>{setF(x);if(session.message)setMsg(session.message);if(session.params&&session.method)ms.apply(session.method,session.params)}}/></div>
  <section className={card}><label className="block text-sm font-semibold">Original message (optional, enables bit-error rate)<input value={msg} onChange={e=>setMsg(e.target.value)} className="mt-1 w-full rounded-xl border-2 border-ink bg-paper p-2"/></label></section><section className={card}><H>Method and settings</H>{ms.panel}<p className="mt-2 text-xs text-muted">Must match the settings used to embed the baseline file.</p></section>
  <fieldset className={card}><legend className="font-display text-xl">Transformation</legend>{Object.entries(T).map(([k,x])=><label key={k} className={`mb-2 flex items-center gap-2 ${avail(k)?'':'opacity-60'}`}><input type="radio" name="t" checked={kind===k} disabled={!avail(k)} onChange={()=>pick(k)}/>{x.n} <Badge s={k==='lossy'?'Experimental':'Implemented'}/>{state==='up'&&!avail(k)&&<span className="text-xs">(unavailable: FFmpeg not found)</span>}</label>)}</fieldset></div>
 <section className={card}><H>{t.n}</H><p className="text-sm">{t.what}</p>
  <div className="mt-3 space-y-3">{t.f.map(x=><label key={x.k} className="block text-sm font-semibold">{x.l}<input type="number" min={x.min} max={x.max} step={x.step} value={prm[x.k]??x.v} onChange={e=>setPrm({...prm,[x.k]:+e.target.value})} className="mt-1 block w-full rounded-xl border-2 border-ink bg-paper p-2"/></label>)}
   {kind==='crop'&&<label className="block text-sm font-semibold">Remove from<select value={where} onChange={e=>setWhere(e.target.value)} className="mt-1 block w-full rounded-xl border-2 border-ink bg-paper p-2"><option value="start">start</option><option value="end">end</option></select></label>}</div>
  <div className="mt-4"><Btn disabled={state!=='up'||!f||!avail(kind)||r.st==='processing'} onClick={go}>{r.st==='processing'?'Running…':'Run experiment'}</Btn><RunState r={r}/></div>
  {last&&<div className="mt-4 space-y-2"><p className="text-sm font-semibold">Last run: {last.extractionStatus==='ok'?'✓ recovered':'✗ not recovered ('+last.extractionStatus+')'}</p><p className="text-sm">{last.detail}</p><audio controls src={url} className="w-full"/><p className="text-xs text-muted">Transformed audio. {last.limitations}</p></div>}</section></div>
 <section className={`${card} mt-5`}><H>Experiment matrix (your runs only)</H>{log.length?<div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['#','Method','Transformation','Parameters','Extraction','Message match','Bit-error rate','SNR vs baseline (dB)'].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead><tbody>{log.map(x=><tr key={x.n}><td className="p-2">{x.n}</td><td className="p-2">{x.method.toUpperCase()}</td><td className="p-2">{T[x.kind].n}</td><td className="p-2">{JSON.stringify(x.params)}</td><td className="p-2">{x.res.extractionStatus}</td><td className="p-2">{x.res.messageMatch==null?'n/a':x.res.messageMatch?'yes':'no'}</td><td className="p-2">{x.res.bitErrorRate==null?'n/a (no message entered)':(x.res.bitErrorRate*100).toFixed(1)+'%'}</td><td className="p-2">{x.res.quality?fmt(x.res.quality.snrDb):'n/a (length changed)'}</td></tr>)}</tbody></table></div>:<Empty>No experiments run yet. Rows appear only after real runs.</Empty>}
  <p className="mt-2 text-sm text-muted">Robustness depends on the method, settings, audio content and transformation strength. One passing run does not show survival under other conditions.</p></section></Shell>}
