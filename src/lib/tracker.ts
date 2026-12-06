// Pure logic for the Audio Dataset & Experiment Tracker (no React, no DOM): records, persistence, CSV, statistics,
// SNR matching and run orchestration. Audio files are never stored here; only small JSON metadata and results.
import type {AttackResponse,EmbedResponse,ExtractResponse,Method,MethodParams} from '../api/client'

export const CATEGORIES=['ambient','pop','guitar','piano','speech'] as const
export type Category=typeof CATEGORIES[number]
export const CATEGORY_LABEL:Record<Category,string>={ambient:'Ambient / environmental',pop:'Pop music',guitar:'Guitar',piano:'Piano',speech:'Human speech'}

export interface ClipMeta{durationSec:number;sampleRate:number;channels:number;samples:number}
export interface Clip{id:string;category:Category;fileName:string;sizeBytes:number;sha256:string;addedAt:string;
  sourceFormat:string;convertedToWav:boolean;status:'ready'|'unprocessable'|'unchecked';problem?:string;meta:ClipMeta|null}
export interface TransformSpec{kind:string;params:Record<string,number|string>}
export interface TransformOutcome{kind:string;params:Record<string,number|string>;status:'completed'|'failed'|'not_run';error?:string;
  extractionStatus?:string;messageMatch?:boolean|null;bitErrorRate?:number|null;
  qualityMeasured:boolean;identical:boolean;snrDb:number|null;rmse:number|null;nrmse:number|null;newLength?:number}
export type SettingsMode='defaults'|'sweep'|'matched_snr'|'custom'
export interface Run{id:string;experimentId:string;createdAt:string;
  clipId:string;category:Category;fileName:string;clipMeta:ClipMeta|null;sourceFormat:string;sizeBytes:number;
  method:Method;params:MethodParams;settingsMode:SettingsMode;targetSnrDb?:number;
  message:string;messageBytes:number;
  status:'completed'|'failed'|'incomplete';failedStage?:'embed'|'extract';error?:string;
  embed?:{snrDb:number|null;identical:boolean;rmse:number;nrmse:number;payloadBits:number;framedBits:number;capacityBits:number;usedFraction:number};
  extraction?:{status:string;match:boolean|null;bitErrorRate:number|null};
  transforms:TransformOutcome[]}
export interface Store{version:1;clips:Clip[];runs:Run[];counters:Record<string,number>}

export const emptyStore=():Store=>({version:1,clips:[],runs:[],counters:{}})
export const STORE_KEY='echoveil.tracker.v1'

export function loadStore(st:Pick<Storage,'getItem'>):{store:Store;warning?:string}{
  let raw:string|null=null
  try{raw=st.getItem(STORE_KEY)}catch{return{store:emptyStore(),warning:'Browser storage is unavailable; results will not survive a refresh.'}}
  if(!raw)return{store:emptyStore()}
  try{const j=JSON.parse(raw)
    if(j&&j.version===1&&Array.isArray(j.clips)&&Array.isArray(j.runs))return{store:{version:1,clips:j.clips,runs:j.runs,counters:j.counters&&typeof j.counters==='object'?j.counters:{}}}
  }catch{/* fall through */}
  return{store:emptyStore(),warning:'Saved tracker data could not be read and was ignored (it has not been deleted until you save new data).'}}
export function saveStore(st:Pick<Storage,'setItem'>,s:Store):string|null{
  try{st.setItem(STORE_KEY,JSON.stringify(s));return null}catch{return'Could not save to browser storage (full or blocked). Export CSV to keep these results.'}}

export const newId=(prefix:string)=>`${prefix}-${(globalThis.crypto?.randomUUID?.()??`${Date.now().toString(36)}${Math.random().toString(36).slice(2,10)}`).slice(0,13)}`
export function nextClipId(s:Store,c:Category):{id:string;counters:Record<string,number>}{
  const n=(s.counters[c]??0)+1;return{id:`${c}-${String(n).padStart(2,'0')}`,counters:{...s.counters,[c]:n}}}
export const removeClip=(s:Store,id:string):Store=>({...s,clips:s.clips.filter(c=>c.id!==id)})   // run history is kept on purpose

// ---- formatting ----
export const measured=(v:number|null|undefined,d=2)=>v==null||!Number.isFinite(v)?'Not measured':v.toFixed(d)
export const canonical=(o:object)=>JSON.stringify(Object.fromEntries(Object.entries(o).sort(([a],[b])=>a<b?-1:a>b?1:0)))

// ---- statistics ----
export interface Summary{n:number;mean:number|null;sd:number|null;min:number|null;max:number|null}
export function summarize(v:(number|null|undefined)[]):Summary{
  const x=v.filter((a):a is number=>typeof a==='number'&&Number.isFinite(a)),n=x.length
  if(!n)return{n:0,mean:null,sd:null,min:null,max:null}
  const mean=x.reduce((a,b)=>a+b,0)/n
  return{n,mean,sd:n>1?Math.sqrt(x.reduce((a,b)=>a+(b-mean)**2,0)/(n-1)):null,min:Math.min(...x),max:Math.max(...x)}}

export const conditionKey=(r:Run)=>`${r.method}|${canonical(r.params)}|${r.message}`
export interface Group{category:Category;method:Method;key:string;settings:string;messageBytes:number;
  completed:number;failed:number;incomplete:number;recovered:number;recoveryTested:number;clips:number;snr:Summary;rmse:Summary;runs:Run[]}
/** Groups runs only when category, method, exact settings and message are identical. Runs whose embedding failed contribute no measurements. */
export function aggregate(runs:Run[]):Group[]{
  const m=new Map<string,Group>()
  for(const r of runs){const k=`${r.category}|${conditionKey(r)}`
    let g=m.get(k);if(!g){g={category:r.category,method:r.method,key:k,settings:canonical(r.params),messageBytes:r.messageBytes,completed:0,failed:0,incomplete:0,recovered:0,recoveryTested:0,clips:0,snr:summarize([]),rmse:summarize([]),runs:[]};m.set(k,g)}
    g.runs.push(r);g[r.status]++
    if(r.extraction){g.recoveryTested++;if(r.extraction.match===true)g.recovered++}}
  for(const g of m.values()){const ok=g.runs.filter(r=>r.embed)
    g.snr=summarize(ok.map(r=>r.embed!.snrDb));g.rmse=summarize(ok.map(r=>r.embed!.rmse));g.clips=new Set(g.runs.map(r=>r.clipId)).size}
  return[...m.values()]}
export interface Pair{experimentId:string;clipId:string;category:Category;fileName:string;settingsMode:SettingsMode;targetSnrDb?:number;message:string;createdAt:string;dct?:Run;dwt?:Run}
export function pairs(runs:Run[]):Pair[]{
  const m=new Map<string,Pair>()
  for(const r of runs){let p=m.get(r.experimentId)
    if(!p){p={experimentId:r.experimentId,clipId:r.clipId,category:r.category,fileName:r.fileName,settingsMode:r.settingsMode,targetSnrDb:r.targetSnrDb,message:r.message,createdAt:r.createdAt};m.set(r.experimentId,p)}
    p[r.method]=r}
  return[...m.values()]}

// ---- SNR matching: find the delta whose measured whole-file SNR is closest to a target (SNR falls as delta grows) ----
export async function matchDeltaForSnr(probe:(delta:number)=>Promise<number|null>,target:number,lo=10,hi=2000,maxProbes=12){
  const seen:{delta:number;snrDb:number}[]=[]
  let a=lo,b=hi
  for(let i=0;i<maxProbes&&b-a>1;i++){
    const d=Math.round(Math.sqrt(a*b));if(d<=a||d>=b)break
    let s:number|null=null;try{s=await probe(d)}catch{s=null}
    if(s==null){b=d;continue}               // failed or identical: treat as "too strong", search lower
    seen.push({delta:d,snrDb:s});if(s>target)a=d;else b=d}
  const best=seen.reduce<{delta:number;snrDb:number}|null>((x,y)=>!x||Math.abs(y.snrDb-target)<Math.abs(x.snrDb-target)?y:x,null)
  return{delta:best?.delta??null,snrDb:best?.snrDb??null,probes:seen}}

// ---- run orchestration (API injected so it can be tested without a backend) ----
export interface Deps{
  embed(f:File,msg:string,m:Method,p:MethodParams):Promise<EmbedResponse>
  extract(f:File,m:Method,p:MethodParams,expected:string):Promise<ExtractResponse&{messageMatch?:boolean|null;bitErrorRate?:number|null}>
  attack(f:File,kind:string,params:Record<string,number|string>,m:Method,p:MethodParams,expected:string):Promise<AttackResponse>
  toFile(b64:string,name:string):File}
export interface RunInput{clip:Clip;file:File;message:string;method:Method;params:MethodParams;settingsMode:SettingsMode;targetSnrDb?:number;
  experimentId:string;transforms:TransformSpec[];isCancelled?:()=>boolean;now?:()=>Date;id?:()=>string}
const errText=(e:unknown)=>e instanceof Error?e.message:String(e)
function skeleton(i:RunInput):Run{
  return{id:i.id?.()??newId('run'),experimentId:i.experimentId,createdAt:(i.now?.()??new Date()).toISOString(),
    clipId:i.clip.id,category:i.clip.category,fileName:i.clip.fileName,clipMeta:i.clip.meta,sourceFormat:i.clip.sourceFormat,sizeBytes:i.clip.sizeBytes,
    method:i.method,params:JSON.parse(JSON.stringify(i.params)),settingsMode:i.settingsMode,targetSnrDb:i.targetSnrDb,
    message:i.message,messageBytes:new TextEncoder().encode(i.message).length,status:'incomplete',
    transforms:i.transforms.map(t=>({kind:t.kind,params:{...t.params},status:'not_run' as const,qualityMeasured:false,identical:false,snrDb:null,rmse:null,nrmse:null}))}}
/** A run that could not start (for example no delta reaches the target SNR). Recorded as failed, with no measurements. */
export function failedRun(i:RunInput,error:string):Run{
  const r=skeleton(i);r.status='failed';r.failedStage='embed';r.error=error;r.transforms.forEach(t=>t.error='Not run: embedding did not happen.');return r}
export async function executeRun(d:Deps,i:RunInput):Promise<Run>{
  const run=skeleton(i)
  let emb:EmbedResponse
  try{emb=await d.embed(i.file,i.message,i.method,i.params)}
  catch(e){run.status='failed';run.failedStage='embed';run.error=errText(e);run.transforms.forEach(t=>t.error='Not run: embedding failed.');return run}
  run.embed={snrDb:emb.metrics.snrDb,identical:emb.metrics.identical,rmse:emb.metrics.rmse,nrmse:emb.metrics.nrmse,payloadBits:emb.embedding.payloadBits,framedBits:emb.embedding.framedBits,capacityBits:emb.embedding.capacity.bits,usedFraction:emb.embedding.usedFraction}
  const stego=d.toFile(emb.stegoWavB64,'stego.wav')
  try{const x=await d.extract(stego,i.method,i.params,i.message)
    run.extraction={status:x.status,match:x.found?(x.messageMatch??x.message===i.message):null,bitErrorRate:x.bitErrorRate??null}}
  catch(e){run.failedStage='extract';run.error=errText(e);run.transforms.forEach(t=>t.error='Not run: extraction failed.');return run}
  for(const t of run.transforms){
    if(i.isCancelled?.()){t.error='Not run: cancelled by user.';continue}
    try{const r=await d.attack(stego,t.kind,t.params,i.method,i.params,i.message)
      t.status='completed';t.extractionStatus=r.extractionStatus;t.messageMatch=r.messageMatch;t.bitErrorRate=r.bitErrorRate;t.newLength=r.newLength
      if(r.quality){t.qualityMeasured=true;t.identical=r.quality.identical;t.snrDb=r.quality.snrDb;t.rmse=r.quality.rmse;t.nrmse=r.quality.nrmse}}
    catch(e){t.status='failed';t.error=errText(e)}}
  run.status=run.transforms.every(t=>t.status==='completed')?'completed':'incomplete'
  if(run.status==='incomplete'&&!run.error)run.error=run.transforms.filter(t=>t.status!=='completed').map(t=>`${t.kind}: ${t.error??t.status}`).join('; ')
  return run}

// ---- CSV ----
const FORMULA=/^[=+\-@\t\r]/
/** RFC 4180 quoting. Free-text cells that start with = + - @ are prefixed with ' so spreadsheets do not run them as formulas. */
export function csvCell(v:unknown,text=false):string{
  if(v==null)return''
  let s=typeof v==='string'?v:typeof v==='boolean'||typeof v==='number'?String(v):JSON.stringify(v)
  if(text&&FORMULA.test(s))s="'"+s
  return/[",\r\n]/.test(s)?`"${s.replace(/"/g,'""')}"`:s}
type Col=[string,(r:Run,t:TransformOutcome|null)=>unknown,boolean?]
const P=(r:Run,k:string)=>(r.params as unknown as Record<string,unknown>)[k]
export const CSV_COLUMNS:Col[]=[
 ['experiment_id',r=>r.experimentId],['run_id',r=>r.id],['created_at_utc',r=>r.createdAt],
 ['clip_id',r=>r.clipId],['category',r=>r.category],['file_name',r=>r.fileName,true],['source_format',r=>r.sourceFormat],
 ['duration_s',r=>r.clipMeta?.durationSec],['sample_rate_hz',r=>r.clipMeta?.sampleRate],['channels',r=>r.clipMeta?.channels],['sample_count',r=>r.clipMeta?.samples],['file_size_bytes',r=>r.sizeBytes],
 ['method',r=>r.method],['settings_mode',r=>r.settingsMode],['target_snr_db',r=>r.targetSnrDb],['delta_coefficient_units',r=>P(r,'delta')],
 ['dct_frame_size_samples',r=>r.method==='dct'?P(r,'frameSize'):null],['dct_band_start_index',r=>r.method==='dct'?P(r,'bandStart'):null],['dct_band_count',r=>r.method==='dct'?P(r,'bandCount'):null],
 ['dwt_wavelet',r=>r.method==='dwt'?P(r,'wavelet'):null],['dwt_level',r=>r.method==='dwt'?P(r,'level'):null],['dwt_stride_coefficients',r=>r.method==='dwt'?P(r,'stride'):null],
 ['settings_json',r=>canonical(r.params)],
 ['message_text',r=>r.message,true],['message_bytes_utf8',r=>r.messageBytes],['framed_bits',r=>r.embed?.framedBits],['capacity_bits',r=>r.embed?.capacityBits],['capacity_used_fraction',r=>r.embed?.usedFraction],
 ['run_status',r=>r.status],['failed_stage',r=>r.failedStage],['error',r=>r.error,true],
 ['condition',(_r,t)=>t?t.kind:'none (direct extraction)'],['condition_params_json',(_r,t)=>t?canonical(t.params):null],['condition_status',(r,t)=>t?t.status:r.extraction?'completed':'not_run'],
 ['extraction_status',(r,t)=>t?t.extractionStatus:r.extraction?.status],['message_match',(r,t)=>t?t.messageMatch:r.extraction?.match],['bit_error_rate_fraction',(r,t)=>t?t.bitErrorRate:r.extraction?.bitErrorRate],
 ['quality_reference',(r,t)=>t?(t.qualityMeasured?'stego_vs_transformed':null):r.embed?'cover_vs_stego':null],
 ['snr_db',(r,t)=>t?t.snrDb:r.embed?.snrDb],['rmse_16bit_units',(r,t)=>t?t.rmse:r.embed?.rmse],['nrmse_fraction_of_full_scale',(r,t)=>t?t.nrmse:r.embed?.nrmse],
 ['quality_note',(r,t)=>t?(!t.qualityMeasured&&t.status==='completed'?'not measured: length changed':t.identical?'identical to baseline (SNR undefined)':null):r.embed?.identical?'identical to cover (SNR undefined)':null,true]]
/** UTF-8 with BOM (so Excel reads Unicode), CRLF line ends. Empty cell = not measured / not applicable (never 0). */
export function toCsv(runs:Run[]):string{
  const lines=[CSV_COLUMNS.map(c=>c[0]).join(',')]
  for(const r of runs)for(const t of [null,...r.transforms])lines.push(CSV_COLUMNS.map(([,f,text])=>csvCell(f(r,t),!!text)).join(','))
  return'\uFEFF'+lines.join('\r\n')+'\r\n'}
