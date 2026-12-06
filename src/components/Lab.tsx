import {createContext,useCallback,useContext,useEffect,useRef,useState} from 'react'
import {Link} from 'react-router-dom'
import {ArrowLeft} from 'lucide-react'
import {api,BackendUnavailable,Health} from '../api/client'
export const card='rounded-2xl border-2 border-ink bg-sheet p-5'
export type Status='Implemented'|'Planned'|'Experimental'
export const Badge=({s}:{s:Status})=><span className="rounded-full border-2 border-ink px-2 py-0.5 text-xs font-semibold" style={s==='Implemented'?{background:'var(--mint)',color:'var(--ink)'}:{background:'var(--warnbg)',color:'var(--warnfg)'}}>{s}</span>
type BState={state:'checking'|'up'|'down';health:Health|null;recheck:()=>void}
const Ctx=createContext<BState>({state:'checking',health:null,recheck:()=>{}})
export const useBackend=()=>useContext(Ctx)
export function BackendProvider({children}:{children:React.ReactNode}){
 const [st,setSt]=useState<{state:BState['state'];health:Health|null}>({state:'checking',health:null})
 const recheck=useCallback(()=>{setSt(s=>({...s,state:'checking'}));api.health().then(h=>setSt({state:'up',health:h})).catch(()=>setSt({state:'down',health:null}))},[])
 useEffect(recheck,[recheck])
 return <Ctx.Provider value={{...st,recheck}}>{children}</Ctx.Provider>}
export function Shell({title,blurb,children}:{title:string;blurb:string;children:React.ReactNode}){
 const {state,recheck}=useBackend()
 return <main className="mx-auto max-w-6xl px-5 py-8">
  <nav aria-label="Breadcrumb" className="mb-5 flex flex-wrap items-center gap-2 text-sm"><Link to="/labs" className="inline-flex items-center gap-1 rounded-full border-2 border-ink px-3 py-1 font-semibold"><ArrowLeft size={16} aria-hidden="true"/>Explore Labs</Link><span aria-hidden="true">/</span><span aria-current="page">{title}</span><Link to="/algorithms" className="ml-auto underline">Algorithms &amp; research</Link></nav>
  <h1 className="font-display text-4xl">{title}</h1><p className="mt-2 max-w-2xl text-muted">{blurb}</p>
  <div role="status" className={`${card} mt-5`} style={{background:'var(--warnbg)',color:'var(--warnfg)'}}>
   <b>{state==='checking'?'… Checking for backend':state==='up'?'● Backend reachable (DCT and DWT)':'⚠ Backend unavailable'}</b>
   {state==='down'&&<p className="text-sm">No processing has run and no results are shown. Start the FastAPI server in a second terminal (see README.md): <code>cd backend; uvicorn app.main:app --port 8000</code></p>}
   {state!=='checking'&&<button onClick={recheck} className="mt-2 rounded-full border-2 px-3 py-0.5 text-sm font-semibold" style={{borderColor:'currentColor'}}>Check again</button>}</div>
  <div className="mt-6">{children}</div></main>}
export function FilePick({label,file,onFile,preview}:{label:string;file:File|null;onFile:(f:File|null)=>void;preview?:boolean}){
 const ref=useRef<HTMLInputElement>(null),[err,setErr]=useState(''),[url,setUrl]=useState('')
 useEffect(()=>{if(!file){setUrl('');return}const u=URL.createObjectURL(file);setUrl(u);return()=>URL.revokeObjectURL(u)},[file])
 const clear=()=>{if(ref.current)ref.current.value=''}
 const pick=(x?:File)=>{clear();if(!x)return
  if(!/\.wave?$/i.test(x.name)){setErr('Unsupported file type. Choose a .wav file (16-bit PCM).');return}
  if(x.size===0||x.size>25*2**20){setErr(x.size?'File is larger than 25 MB.':'File is empty.');return}
  setErr('');onFile(x)}
 return <div className="rounded-2xl border-2 border-dashed border-ink p-4"><label className="block font-semibold">{label}<input ref={ref} type="file" accept=".wav,audio/wav" className="mt-2 block w-full text-sm" onChange={e=>pick(e.target.files?.[0])}/></label>
  <p className="mt-1 text-xs text-muted">{file?'Choose another file to replace the current one.':'WAV, 16-bit PCM, mono or stereo, up to 25 MB.'}</p>
  {err&&<p role="alert" className="mt-2 text-sm font-semibold" style={{color:'var(--err)'}}>⚠ {err}{file?' Your previous file is still selected.':''}</p>}
  {file&&<div className="mt-2 flex flex-wrap items-center gap-3 text-sm"><span>{file.name} · {(file.size/1024).toFixed(1)} KB</span><button type="button" onClick={()=>{onFile(null);setErr('');clear()}} className="rounded-full border-2 border-ink px-3 py-0.5 font-semibold">Remove audio</button></div>}
  {file&&preview&&<audio controls src={url} className="mt-2 w-full"/>}</div>}
export type Run<T>={st:'idle'|'processing'|'completed'|'failed';data?:T;err?:string;down?:boolean}
export function useRun<T>(){
 const [s,setS]=useState<Run<T>>({st:'idle'}),busy=useRef(false)
 const run=async(fn:()=>Promise<T>)=>{if(busy.current)return;busy.current=true;setS({st:'processing'})
  try{setS({st:'completed',data:await fn()})}catch(e){setS({st:'failed',err:e instanceof Error?e.message:String(e),down:e instanceof BackendUnavailable})}finally{busy.current=false}}
 return {...s,run,reset:()=>setS({st:'idle'})}}
export const RunState=({r}:{r:Run<unknown>})=>r.st==='processing'?<p role="status" className="mt-2 text-sm font-semibold">Processing… please wait.</p>:r.st==='failed'?<p role="alert" className="mt-2 text-sm font-semibold" style={{color:'var(--err)'}}>⚠ {r.down?'Backend problem: ':''}{r.err}</p>:null
export const Empty=({children}:{children:React.ReactNode})=><p className="rounded-xl border-2 border-dashed border-ink p-4 text-sm text-muted">{children}</p>
export const fmt=(v:number|null|undefined,d=2)=>v==null?'n/a':v.toFixed(d)
