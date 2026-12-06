import {useMemo,useRef,useState} from 'react'
import {Shell,Empty,useBackend,card} from '../components/Lab'
import {api,ApiError,b64ToFile,DctParams,DwtParams,Method,MethodParams} from '../api/client'
import {Btn,H} from './LabPages'
import {aggregate,CATEGORIES,CATEGORY_LABEL,Category,Clip,Deps,executeRun,failedRun,loadStore,matchDeltaForSnr,measured,nextClipId,newId,pairs,removeClip,Run,RunInput,saveStore,SettingsMode,Store,summarize,Summary,toCsv,TransformSpec,canonical} from '../lib/tracker'

const DCT0:DctParams={frameSize:1024,bandStart:40,bandCount:8,delta:60},DWT0:DwtParams={wavelet:'haar',level:3,stride:4,delta:40}   // same defaults as the backend
const TF:{k:string;n:string;p:string;v:number;extra?:Record<string,string>}[]=[{k:'noise',n:'Additive noise (target SNR, dB)',p:'snrDb',v:30},{k:'gain',n:'Gain change (factor)',p:'factor',v:0.5},{k:'resample',n:'Resampling (intermediate rate, Hz)',p:'targetRate',v:16000},{k:'crop',n:'Crop from start (ms)',p:'ms',v:10,extra:{where:'start'}},{k:'lossy',n:'MP3 compression (kbps)',p:'bitrateKbps',v:128}]
const inp='mt-1 w-full rounded-xl border-2 border-ink bg-paper p-2'
const MAX=25*2**20
const deps:Deps={embed:api.embed,extract:api.extract,attack:api.attack,toFile:b64ToFile}
async function sha256(f:File){try{const h=await crypto.subtle.digest('SHA-256',await f.arrayBuffer());return[...new Uint8Array(h)].map(x=>x.toString(16).padStart(2,'0')).join('')}catch{return`size${f.size}-mod${f.lastModified}`}}
const ms=(s:Summary,d=2)=>s.n===0?'Not measured':`${s.mean!.toFixed(d)}${s.sd==null?' (SD n/a, n=1)':` ± ${s.sd.toFixed(d)}`} (n=${s.n})`
const setStr=(m:Method,p:MethodParams)=>m==='dct'?`δ ${(p as DctParams).delta}, frame ${(p as DctParams).frameSize}, coeff ${(p as DctParams).bandStart}–${(p as DctParams).bandStart+(p as DctParams).bandCount-1}`:`δ ${(p as DwtParams).delta}, level ${(p as DwtParams).level}, stride ${(p as DwtParams).stride}, ${(p as DwtParams).wavelet}`
const errMsg=(e:unknown)=>e instanceof Error?e.message:String(e)

export default function Tracker(){
  const {state,health}=useBackend()
  const init=useMemo(()=>loadStore(localStorage),[])
  const [store,setStore]=useState<Store>(init.store),[saveErr,setSaveErr]=useState(init.warning??''),files=useRef(new Map<string,File>()),[,bump]=useState(0)
  const update=(fn:(s:Store)=>Store)=>setStore(s=>{const n=fn(s);const e=saveStore(localStorage,n);setSaveErr(e??'');return n})
  // dataset
  const [cat,setCat]=useState<Category>('piano'),[note,setNote]=useState(''),[adding,setAdding]=useState(false)
  // experiment setup
  const [message,setMessage]=useState(''),[mode,setMode]=useState<SettingsMode>('defaults'),[dct,setDct]=useState(DCT0),[dwt,setDwt]=useState(DWT0),[sweep,setSweep]=useState('30, 60, 120'),[target,setTarget]=useState(40)
  const [tsel,setTsel]=useState<Record<string,{on:boolean;v:number}>>(Object.fromEntries(TF.map(t=>[t.k,{on:false,v:t.v}]))),[sel,setSel]=useState<Set<string>>(new Set())
  const [prog,setProg]=useState<{done:number;total:number;msg:string}|null>(null),cancel=useRef(false)
  // filters
  const [fc,setFc]=useState('all'),[fm,setFm]=useState('all'),[fs,setFs]=useState('all')

  const addFiles=async(list:FileList|null)=>{
    if(!list?.length)return;setAdding(true);const notes:string[]=[];let cur=store
    for(const f of Array.from(list)){
      const hash=await sha256(f)
      if(cur.clips.some(c=>c.sha256===hash)){notes.push(`${f.name}: already in the dataset (identical content); not added again.`);continue}
      const {id,counters}=nextClipId(cur,cat)
      const clip:Clip={id,category:cat,fileName:f.name,sizeBytes:f.size,sha256:hash,addedAt:new Date().toISOString(),sourceFormat:(f.name.split('.').pop()||'').toLowerCase(),convertedToWav:false,status:'unchecked',meta:null}
      if(f.size===0||f.size>MAX){clip.status='unprocessable';clip.problem=f.size?'File is larger than 25 MB.':'File is empty.'}
      else if(state!=='up'){clip.problem='Backend not reachable: duration and format were not checked. Use “Re-check” once it is running.'}
      else Object.assign(clip,await check(f,clip))
      if(clip.status==='ready')files.current.set(id,(clip as Clip&{_f?:File})._f??f);delete (clip as Clip&{_f?:File})._f
      cur={...cur,clips:[...cur.clips,clip],counters};
    }
    update(()=>cur);setNote(notes.join(' '));setAdding(false);bump(x=>x+1)}
  /** Validate with the backend; decode through FFmpeg when it is not a plain 16-bit WAV. Returns clip fields (+ the working file). */
  async function check(f:File,clip:Clip):Promise<Partial<Clip>&{_f?:File}>{
    const isWav=/\.wave?$/i.test(f.name)
    const validate=async(w:File)=>api.validate(w,'dct',DCT0)
    const asMeta=(m:Awaited<ReturnType<typeof validate>>)=>({durationSec:m.durationSec,sampleRate:m.sampleRate,channels:m.channels,samples:m.samples})
    try{
      if(isWav){try{return{status:'ready' as const,meta:asMeta(await validate(f)),problem:undefined,_f:f}}
        catch(e){if(!(e instanceof ApiError&&['invalid_audio','unsupported_format'].includes(e.code)&&health?.decode?.ffmpeg))throw e}}
      else if(!health?.decode?.ffmpeg)return{status:'unprocessable' as const,problem:'Only 16-bit PCM WAV can be read directly, and FFmpeg was not found on the backend, so this format cannot be converted.'}
      const c=await api.convert(f),meta=asMeta(await validate(c.file))
      return{status:'ready' as const,meta,problem:undefined,sourceFormat:c.sourceFormat,convertedToWav:true,_f:c.file}}
    catch(e){return e instanceof ApiError?{status:'unprocessable' as const,problem:e.message}:{status:'unchecked' as const,problem:'Backend problem while checking: '+errMsg(e)}}}
  const recheck=async(c:Clip,f:File)=>{
    const r=await check(f,c);const {_f,...rest}=r;if(_f&&rest.status==='ready')files.current.set(c.id,_f)
    update(s=>({...s,clips:s.clips.map(x=>x.id===c.id?{...x,...rest}:x)}));bump(x=>x+1)}
  const reattach=async(c:Clip,f?:File)=>{if(!f)return;if(await sha256(f)!==c.sha256){setNote(`${f.name} does not match the recorded content of ${c.id}; it was not attached.`);return}setNote('');await recheck(c,f)}

  const probe=(f:File,m:Method,base:MethodParams)=>async(delta:number)=>{const r=await api.embed(f,message,m,{...base,delta} as MethodParams);return r.metrics.identical?null:r.metrics.snrDb}
  const transforms:TransformSpec[]=TF.filter(t=>tsel[t.k].on).map(t=>({kind:t.k,params:{[t.p]:tsel[t.k].v,...(t.extra??{})}}))
  const ready=store.clips.filter(c=>c.status==='ready'&&files.current.has(c.id))
  const deltas=sweep.split(/[,\s]+/).map(Number).filter(n=>Number.isFinite(n)&&n>=10&&n<=2000)
  const canRun=state==='up'&&message.trim()!==''&&sel.size>0&&!prog&&(mode!=='sweep'||deltas.length>0)
  const go=async()=>{
    cancel.current=false;const chosen=ready.filter(c=>sel.has(c.id));const jobs:{clip:Clip;exp:string;delta?:[number,number];t?:number}[]=[]
    for(const c of chosen){if(mode==='sweep')for(const d of deltas)jobs.push({clip:c,exp:newId('exp'),delta:[d,d]});else jobs.push({clip:c,exp:newId('exp'),t:mode==='matched_snr'?target:undefined})}
    let done=0;const total=jobs.length*2;setProg({done,total,msg:'Starting…'})
    for(const j of jobs){
      const file=files.current.get(j.clip.id)!
      const params=async(m:Method):Promise<{p:MethodParams|null;why?:string}>=>{
        const base=m==='dct'?(mode==='defaults'?DCT0:dct):(mode==='defaults'?DWT0:dwt)
        if(mode==='sweep')return{p:{...base,delta:m==='dct'?j.delta![0]:j.delta![1]} as MethodParams}
        if(mode!=='matched_snr')return{p:base}
        const r=await matchDeltaForSnr(probe(file,m,base),target)
        return r.delta==null?{p:null,why:`No delta between 10 and 2000 produced a measurable SNR near ${target} dB for this clip and message (embedding failed or was identical).`}:{p:{...base,delta:r.delta} as MethodParams}}
      for(const m of ['dct','dwt'] as Method[]){
        if(cancel.current)break
        setProg({done,total,msg:`${j.clip.id} · ${m.toUpperCase()}${mode==='matched_snr'?' (searching delta)':''}`})
        const pr=await params(m)
        const input:RunInput={clip:j.clip,file,message,method:m,params:pr.p??(m==='dct'?DCT0:DWT0),settingsMode:mode,targetSnrDb:j.t,experimentId:j.exp,transforms,isCancelled:()=>cancel.current}
        const run:Run=pr.p?await executeRun(deps,input):failedRun(input,pr.why!)
        update(s=>({...s,runs:[...s.runs,run]}));done++;setProg({done,total,msg:''})}
      if(cancel.current)break}
    setProg(null)}

  const runs=store.runs.filter(r=>(fc==='all'||r.category===fc)&&(fm==='all'||r.method===fm)&&(fs==='all'||r.status===fs))
  const groups=aggregate(runs),prs=pairs(runs).filter(p=>p.dct&&p.dwt)
  const count=(s:Run['status'])=>runs.filter(r=>r.status===s).length
  const rec=runs.filter(r=>r.extraction)
  const download=()=>{const u=URL.createObjectURL(new Blob([toCsv(store.runs)],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=u;a.download=`echoveil-experiments-${new Date().toISOString().slice(0,16).replace(/[:T]/g,'-')}.csv`;a.click();URL.revokeObjectURL(u)}
  const sel2='mt-1 rounded-xl border-2 border-ink bg-paper p-2'

  return <Shell title="Audio Dataset & Experiment Tracker" blurb="An experimental workspace, not another embedding engine: it runs the existing DCT and DWT endpoints on your own clips and records exactly what came back.">
    {(saveErr||init.warning)&&<p role="alert" className="mb-4 rounded-xl border-2 border-ink p-3 text-sm font-semibold" style={{background:'var(--warnbg)',color:'var(--warnfg)'}}>⚠ {saveErr||init.warning}</p>}
    <details className={`${card} mb-5`}><summary className="cursor-pointer font-semibold">How to prepare a useful test dataset</summary><ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
      <li>Use several clips per category (ambient, pop, guitar, piano, speech): one clip never represents a category.</li><li>Record each clip’s duration and properties (this page does it for you) and prefer clips of similar length so capacity use is comparable.</li>
      <li>Keep the message and the transformations the same across everything you want to compare.</li><li>Test more than one setting: default settings, a strength sweep, and matched SNR answer different questions.</li>
      <li>Equal parameter values are not equal experiments: DCT delta and DWT delta act on different coefficients. “Matched SNR” compares at similar measured signal change instead.</li>
      <li>Treat results as evidence about the tested recordings, not about every recording in a category. Averages are shown next to every individual run so failures stay visible.</li>
      <li>Audio never leaves this browser except to your own backend for processing. Only small metadata and results are saved in this browser; the audio itself is not stored, so after a refresh you re-attach a file (checked by content hash) to run new experiments on it.</li></ul></details>

    <section className={card}><H>1 · Dataset</H>
      <div className="flex flex-wrap items-end gap-3"><label className="block text-sm font-semibold">Category for the files you add<select value={cat} onChange={e=>setCat(e.target.value as Category)} className={`${sel2} block`}>{CATEGORIES.map(c=><option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</select></label>
        <label className="block text-sm font-semibold">Add audio files<input type="file" multiple accept="audio/*,.wav,.mp3,.flac,.ogg,.m4a,.aac,.aiff,.mka,.webm" disabled={adding} onChange={e=>{addFiles(e.target.files);e.target.value=''}} className="mt-1 block text-sm"/></label>{adding&&<span role="status" className="text-sm font-semibold">Checking files…</span>}</div>
      <p className="mt-1 text-xs text-muted">WAV (16-bit PCM) directly; other formats (MP3, FLAC, OGG, M4A, AIFF) are decoded to 16-bit WAV by the backend if FFmpeg is installed{health?.decode?.ffmpeg?' (found)':state==='up'?' (not found on this backend)':''}. Conversion changes the cover audio; that is recorded. Up to 25 MB and 120 s each.</p>
      {note&&<p role="status" className="mt-2 text-sm font-semibold">{note}</p>}
      {store.clips.length?<div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['Clip','Category','File','Duration','Rate','Ch','Samples','Status',''].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead>
        <tbody>{store.clips.map(c=><tr key={c.id} className="align-top"><td className="p-2 font-semibold">{c.id}</td><td className="p-2">{CATEGORY_LABEL[c.category]}</td><td className="p-2 break-all">{c.fileName}<div className="text-xs text-muted">{(c.sizeBytes/1024).toFixed(0)} KB{c.convertedToWav?` · converted from ${c.sourceFormat} to WAV`:''}</div></td>
          <td className="p-2">{c.meta?`${c.meta.durationSec.toFixed(2)} s`:'Not measured'}</td><td className="p-2">{c.meta?`${c.meta.sampleRate} Hz`:'Not measured'}</td><td className="p-2">{c.meta?.channels??'Not measured'}</td><td className="p-2">{c.meta?.samples??'Not measured'}</td>
          <td className="p-2">{c.status==='ready'?(files.current.has(c.id)?'✓ ready':'Audio not loaded'):c.status==='unprocessable'?'✗ cannot be processed':'Not checked'}{c.problem&&<div role={c.status==='unprocessable'?'alert':undefined} className="text-xs" style={{color:c.status==='unprocessable'?'var(--err)':undefined}}>{c.problem}</div>}</td>
          <td className="p-2 whitespace-nowrap">{c.status!=='unprocessable'&&!files.current.has(c.id)&&<label className="mr-2 cursor-pointer rounded-full border-2 border-ink px-2 py-0.5 text-xs font-semibold">{c.meta?'Re-attach file':'Attach file to re-check'}<input type="file" className="sr-only" accept="audio/*,.wav" onChange={e=>{reattach(c,e.target.files?.[0]);e.target.value=''}}/></label>}
            <button type="button" onClick={()=>{files.current.delete(c.id);setSel(s=>{const n=new Set(s);n.delete(c.id);return n});update(s=>removeClip(s,c.id));bump(x=>x+1)}} className="rounded-full border-2 border-ink px-2 py-0.5 text-xs font-semibold" aria-label={`Remove ${c.id} from the dataset`}>Remove</button></td></tr>)}</tbody></table>
        <p className="mt-1 text-xs text-muted">Removing a clip keeps the results already recorded for it.</p></div>:<div className="mt-3"><Empty>No clips yet. Add your own recordings; nothing is downloaded or preloaded.</Empty></div>}</section>

    <section className={`${card} mt-5`}><H>2 · Experiment</H>
      <label className="block text-sm font-semibold">Message (the same message is used for every method and clip in a batch)<textarea value={message} onChange={e=>setMessage(e.target.value)} rows={2} className={inp} placeholder="A short message"/></label>
      <p className="mt-1 text-xs text-muted">{new TextEncoder().encode(message).length} bytes. A message that does not fit a clip is recorded as a failed run for that clip, not skipped silently.</p>
      <fieldset className="mt-4"><legend className="text-sm font-semibold">Settings mode</legend>{([['defaults','Default settings of each method (DCT delta 60; DWT level 3, stride 4, delta 40)'],['sweep','Strength sweep: the listed delta values, same value for both methods (a convenience, not an equivalence)'],['matched_snr','Matched signal quality: per clip, search for each method’s delta that gives a whole-file SNR near the target'],['custom','Custom settings below']] as const).map(([k,l])=><label key={k} className="mb-1 flex items-start gap-2 text-sm"><input type="radio" name="mode" className="mt-1" checked={mode===k} onChange={()=>setMode(k)}/>{l}</label>)}</fieldset>
      {mode==='sweep'&&<label className="mt-2 block text-sm font-semibold">Delta values (10–2000, comma separated)<input value={sweep} onChange={e=>setSweep(e.target.value)} className={inp}/></label>}
      {mode==='matched_snr'&&<label className="mt-2 block text-sm font-semibold">Target SNR (dB)<input type="number" value={target} min={5} max={90} onChange={e=>setTarget(+e.target.value)} className={`${inp} w-32`}/></label>}
      {mode!=='defaults'&&<div className="mt-3 grid gap-3 md:grid-cols-2"><div className="rounded-xl border-2 border-ink p-3"><p className="font-semibold">DCT</p><p className="text-xs text-muted">Frame 1024, coefficients 40–47. {mode==='custom'?'':'Delta comes from the mode above.'}</p>{mode==='custom'&&<label className="block text-sm font-semibold">Delta<input type="number" min={10} max={2000} value={dct.delta} onChange={e=>setDct({...dct,delta:+e.target.value})} className={inp}/></label>}</div>
        <div className="rounded-xl border-2 border-ink p-3"><p className="font-semibold">DWT (Haar)</p><div className="grid grid-cols-3 gap-2"><label className="text-sm font-semibold">Level<select value={dwt.level} onChange={e=>setDwt({...dwt,level:+e.target.value})} className={`${sel2} w-full`}>{[1,2,3,4,5,6].map(l=><option key={l}>{l}</option>)}</select></label><label className="text-sm font-semibold">Stride<input type="number" min={1} max={64} value={dwt.stride} onChange={e=>setDwt({...dwt,stride:Math.min(64,Math.max(1,+e.target.value||1))})} className={inp}/></label>{mode==='custom'&&<label className="text-sm font-semibold">Delta<input type="number" min={10} max={2000} value={dwt.delta} onChange={e=>setDwt({...dwt,delta:+e.target.value})} className={inp}/></label>}</div></div></div>}
      <fieldset className="mt-4"><legend className="text-sm font-semibold">Transformations applied to each stego file (optional; existing attack functions)</legend><div className="grid gap-2 md:grid-cols-2">{TF.map(t=>{const off=t.k==='lossy'&&!health?.transforms.lossy;return <div key={t.k} className={`flex items-center gap-2 text-sm ${off?'opacity-60':''}`}><label className="flex items-center gap-2"><input type="checkbox" disabled={off} checked={tsel[t.k].on&&!off} onChange={e=>setTsel({...tsel,[t.k]:{...tsel[t.k],on:e.target.checked}})}/>{t.n}</label><input aria-label={`${t.n} value`} type="number" value={tsel[t.k].v} onChange={e=>setTsel({...tsel,[t.k]:{...tsel[t.k],v:+e.target.value}})} className="w-24 rounded-lg border-2 border-ink bg-paper p-1"/>{off&&state==='up'&&<span className="text-xs">unavailable (no FFmpeg/libmp3lame)</span>}</div>})}</div></fieldset>
      <fieldset className="mt-4"><legend className="text-sm font-semibold">Clips to run (the original cover file is used unchanged for every method)</legend>
        {ready.length?<><div className="mb-1 flex gap-2 text-xs"><button type="button" className="underline" onClick={()=>setSel(new Set(ready.map(c=>c.id)))}>Select all</button><button type="button" className="underline" onClick={()=>setSel(new Set())}>Select none</button></div>
          <div className="grid gap-1 md:grid-cols-2">{ready.map(c=><label key={c.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sel.has(c.id)} onChange={e=>setSel(s=>{const n=new Set(s);e.target.checked?n.add(c.id):n.delete(c.id);return n})}/>{c.id} · {c.fileName}</label>)}</div></>:<Empty>No clip with loaded audio is ready. Add clips, or re-attach files after a refresh.</Empty>}</fieldset>
      <div className="mt-4 flex flex-wrap items-center gap-3"><Btn disabled={!canRun} onClick={go}>{prog?'Running…':`Run DCT and DWT on ${sel.size} clip${sel.size===1?'':'s'}`}</Btn>{prog&&<button type="button" onClick={()=>{cancel.current=true}} className="rounded-full border-2 border-ink px-4 py-2 font-semibold">Cancel</button>}</div>
      <p className="mt-1 text-xs text-muted">{state!=='up'?'Enabled when the backend is reachable.':!message.trim()?'Enter a message.':!sel.size?'Select at least one clip.':mode==='sweep'&&!deltas.length?'Enter at least one valid delta.':'Ready.'}</p>
      {prog&&<p role="status" className="mt-2 text-sm font-semibold">{prog.done} of {prog.total} method runs finished. {prog.msg}</p>}</section>

    <section className={`${card} mt-5`}><H>3 · Results</H>
      {!store.runs.length?<Empty>No experiments recorded yet. Rows appear only after real runs; nothing here is example data.</Empty>:<>
        <div className="flex flex-wrap items-end gap-3 text-sm"><label className="font-semibold">Category<select value={fc} onChange={e=>setFc(e.target.value)} className={`${sel2} block`}><option value="all">All</option>{CATEGORIES.map(c=><option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</select></label>
          <label className="font-semibold">Method<select value={fm} onChange={e=>setFm(e.target.value)} className={`${sel2} block`}><option value="all">Both</option><option value="dct">DCT</option><option value="dwt">DWT</option></select></label>
          <label className="font-semibold">Run status<select value={fs} onChange={e=>setFs(e.target.value)} className={`${sel2} block`}><option value="all">All</option><option value="completed">Completed</option><option value="incomplete">Incomplete</option><option value="failed">Failed</option></select></label>
          <button type="button" onClick={download} className="rounded-full bg-cobalt px-4 py-2 font-semibold text-paper">Download CSV (all {store.runs.length} saved runs)</button>
          <button type="button" onClick={()=>{if(confirm('Delete all saved experiment results from this browser? Export a CSV first if you need them.'))update(s=>({...s,runs:[]}))}} className="rounded-full border-2 border-ink px-4 py-2 font-semibold">Clear all results</button></div>
        <p className="mt-3 text-sm" aria-live="polite"><b>{runs.length}</b> runs shown: <b>{count('completed')}</b> completed, <b>{count('incomplete')}</b> incomplete, <b>{count('failed')}</b> failed. Message recovered by direct extraction in <b>{rec.filter(r=>r.extraction!.match===true).length}</b> of {rec.length} runs that reached extraction. “Completed” means every step ran; it does not mean the message was recovered or that the result is good.</p>

        <h3 className="mt-5 font-display text-lg">Summary by category, method and exact conditions</h3>
        <p className="text-xs text-muted">Runs are grouped only when category, method, every setting and the message are identical. Values are mean ± sample SD of per-clip results, with n. Averages can hide failures and variation: use the per-run table below.</p>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['Category','Method','Settings','Message bytes','Clips','Completed / incomplete / failed','Recovered','SNR (dB)','RMSE (16-bit units)'].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead>
          <tbody>{groups.map(g=><tr key={g.key} className="align-top"><td className="p-2">{CATEGORY_LABEL[g.category]}</td><td className="p-2">{g.method.toUpperCase()}</td><td className="p-2 text-xs">{g.settings}</td><td className="p-2">{g.messageBytes}</td><td className="p-2">{g.clips}</td><td className="p-2">{g.completed} / {g.incomplete} / {g.failed}</td><td className="p-2">{g.recoveryTested?`${g.recovered} of ${g.recoveryTested}`:'Not measured'}</td><td className="p-2">{ms(g.snr)}</td><td className="p-2">{ms(g.rmse)}</td></tr>)}</tbody></table></div>

        <h3 className="mt-5 font-display text-lg">DCT versus DWT, same clip, same message</h3>
        <p className="text-xs text-muted">Each row is one experiment: one cover clip, one message, the listed settings mode and transformations, run through both methods. Different parameterisations: compare the measured SNR and outcome, not the parameter values.</p>
        {prs.length?<div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['Clip','Conditions','DCT settings','DCT SNR / RMSE','DCT capacity used','DCT recovered','DWT settings','DWT SNR / RMSE','DWT capacity used','DWT recovered','Note'].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead>
          <tbody>{prs.map(p=>{const d=p.dct!,w=p.dwt!,gap=d.embed?.snrDb!=null&&w.embed?.snrDb!=null?Math.abs(d.embed.snrDb-w.embed.snrDb):null
            const cell=(r:Run)=>[r.embed?`${measured(r.embed.snrDb)} dB / ${measured(r.embed.rmse)}`:'Not measured',r.embed?`${(r.embed.usedFraction*100).toFixed(1)}%`:'Not measured',r.status==='failed'?`Run failed: ${r.error}`:r.extraction?(r.extraction.match===true?'Yes':'No ('+r.extraction.status+')'):'Not measured']
            const [a,b]=[cell(d),cell(w)];return <tr key={p.experimentId} className="align-top"><td className="p-2 font-semibold">{p.clipId}<div className="text-xs font-normal text-muted">{CATEGORY_LABEL[p.category]}</div></td><td className="p-2 text-xs">{p.settingsMode}{p.targetSnrDb!=null?` (target ${p.targetSnrDb} dB)`:''} · {d.messageBytes} B · {d.transforms.length?d.transforms.map(t=>t.kind).join(', '):'no transformation'}</td>
              <td className="p-2 text-xs">{setStr('dct',d.params)}</td><td className="p-2">{a[0]}</td><td className="p-2">{a[1]}</td><td className="p-2">{a[2]}</td><td className="p-2 text-xs">{setStr('dwt',w.params)}</td><td className="p-2">{b[0]}</td><td className="p-2">{b[1]}</td><td className="p-2">{b[2]}</td>
              <td className="p-2 text-xs">{p.settingsMode==='matched_snr'?(gap==null?'SNR match not verified':gap>1?`Achieved SNRs differ by ${gap.toFixed(1)} dB: not closely matched`:`Achieved SNRs within ${gap.toFixed(1)} dB`):''}</td></tr>})}</tbody></table></div>:<Empty>No experiment has both a DCT and a DWT run under the current filters.</Empty>}

        <h3 className="mt-5 font-display text-lg">Every run</h3>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{['Time (local)','Clip','Method','Status','SNR (dB)','RMSE','Direct extraction','Bit-error rate','Transformations','Settings used'].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead>
          <tbody>{[...runs].reverse().map(r=><tr key={r.id} className="align-top"><td className="p-2 whitespace-nowrap">{new Date(r.createdAt).toLocaleString()}</td><td className="p-2">{r.clipId}</td><td className="p-2">{r.method.toUpperCase()}</td>
            <td className="p-2">{r.status==='completed'?'✓ completed':r.status==='failed'?'✗ failed':'◐ incomplete'}{r.error&&<div className="max-w-xs text-xs" style={{color:'var(--err)'}}>{r.failedStage?`${r.failedStage}: `:''}{r.error}</div>}</td>
            <td className="p-2">{r.embed?measured(r.embed.snrDb):'Not measured'}</td><td className="p-2">{r.embed?measured(r.embed.rmse):'Not measured'}</td><td className="p-2">{r.extraction?(r.extraction.match===true?'✓ recovered':`✗ ${r.extraction.status}`):'Not measured'}</td><td className="p-2">{r.extraction?.bitErrorRate!=null?(r.extraction.bitErrorRate*100).toFixed(1)+'%':'Not measured'}</td>
            <td className="p-2">{r.transforms.length?<details><summary className="cursor-pointer">{r.transforms.filter(t=>t.status==='completed'&&t.extractionStatus==='ok').length} of {r.transforms.length} recovered</summary><ul className="mt-1 text-xs">{r.transforms.map(t=><li key={t.kind}>{t.kind} {canonical(t.params)}: {t.status==='completed'?`${t.extractionStatus}, BER ${t.bitErrorRate!=null?(t.bitErrorRate*100).toFixed(1)+'%':'Not measured'}, SNR vs stego ${t.qualityMeasured?measured(t.snrDb):'Not measured'}`:`${t.status}${t.error?` (${t.error})`:''}`}</li>)}</ul></details>:'None'}</td>
            <td className="p-2 text-xs">{setStr(r.method,r.params)}</td></tr>)}</tbody></table></div></>}
      <p className="mt-4 text-xs text-muted">Evidence about the tested recordings only. Recovery after one transformation is not general robustness; SNR and RMSE are not listening tests; a missing value means it was not measured, never zero. CSV: UTF-8, one row per run and condition, empty cell = not measured; text cells starting with = + - @ get a leading apostrophe so spreadsheets do not execute them.</p></section></Shell>}
