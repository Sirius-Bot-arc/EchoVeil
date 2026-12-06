// Run with: npm test   (Node 22.6+; uses Node's built-in test runner, no extra dependencies)
import test from 'node:test'
import assert from 'node:assert/strict'
import {aggregate,failedRun,csvCell,CSV_COLUMNS,emptyStore,executeRun,loadStore,matchDeltaForSnr,nextClipId,pairs,removeClip,saveStore,STORE_KEY,summarize,toCsv} from './tracker.ts'
import type {Clip,Deps,Run} from './tracker.ts'

const clip=(id:string,category:Clip['category']='piano'):Clip=>({id,category,fileName:`${id}.wav`,sizeBytes:1000,sha256:'x',addedAt:'2026-01-01T00:00:00Z',sourceFormat:'wav',convertedToWav:false,status:'ready',meta:{durationSec:5,sampleRate:22050,channels:1,samples:110250}})
const DCT={frameSize:1024,bandStart:40,bandCount:8,delta:60},DWT={wavelet:'haar',level:3,stride:4,delta:40}
// A fake backend: records calls, can be told to fail. Results depend on the file it was handed.
function fake(opts:{failEmbed?:string[];failAttack?:string[];failExtract?:boolean}={}){
  const calls:string[]=[]
  const d:Deps={
    async embed(f,msg,m,p){calls.push(`embed:${f.name}:${m}`);if(opts.failEmbed?.includes(m))throw new Error('capacity_exceeded: too long')
      return{method:m,params:p,stegoWavB64:btoa(`${f.name}|${m}`),metrics:{snrDb:m==='dct'?41.5:38.25,rmse:3.1,nrmse:9e-5,identical:false,definitions:''},sampleRate:22050,channels:1,notes:'',
        embedding:{payloadBytes:new TextEncoder().encode(msg).length,payloadBits:8*new TextEncoder().encode(msg).length,framedBits:200,capacity:{frames:100,bits:800,bytes:100,overheadBytes:9,maxPayloadBytes:91,bitsPerSecond:1,embeddedChannel:0,unit:'frames'},usedFraction:.25,untouchedChannels:[]}}},
    async extract(f,m,p,exp){calls.push(`extract:${f.name}`);if(opts.failExtract)throw new Error('backend down');return{status:'ok',found:true,message:exp,detail:'',method:m,params:p,messageMatch:true,bitErrorRate:0}},
    async attack(f,kind,prm,m){calls.push(`attack:${kind}:${f.name}`);if(opts.failAttack?.includes(kind))throw new Error('FFmpeg not found')
      return{method:m,ran:true,transform:kind,params:prm,extractionStatus:'corrupted',found:false,message:null,detail:'',messageMatch:null,bitErrorRate:.31,quality:kind==='crop'?null:{snrDb:20,rmse:50,nrmse:.0015,identical:false,definitions:''},newLength:100,sampleRate:22050,limitations:'',transformedWavB64:''}},
    toFile:(b64)=>new File([],atob(b64))}   // file name carries the origin: '<cover>|<method>'
  return{d,calls}}
const base=(c:Clip,method:'dct'|'dwt',extra={})=>({clip:c,file:new File(['a'],`${c.id}.wav`),message:'café ☕, "quoted"',method,params:method==='dct'?DCT:DWT,settingsMode:'defaults' as const,experimentId:'exp-1',transforms:[{kind:'noise',params:{snrDb:30}}],...extra})

test('run keeps its own settings, clip and message',async()=>{
  const{d}=fake();const r=await executeRun(d,base(clip('piano-01'),'dwt',{params:{...DWT,level:5,delta:77}}))
  assert.equal(r.status,'completed');assert.equal(r.method,'dwt');assert.deepEqual(r.params,{...DWT,level:5,delta:77})
  assert.equal(r.clipId,'piano-01');assert.equal(r.category,'piano');assert.equal(r.message,'café ☕, "quoted"');assert.equal(r.messageBytes,new TextEncoder().encode('café ☕, "quoted"').length)})
test('mutating the caller settings afterwards does not change the saved run',async()=>{
  const p={...DCT};const{d}=fake();const r=await executeRun(d,base(clip('a-01'),'dct',{params:p}));p.delta=999;assert.equal((r.params as {delta:number}).delta,60)})
test('DCT and DWT results are tied to the right clip and method; cover file is what is embedded',async()=>{
  const{d,calls}=fake();const c1=clip('guitar-01','guitar'),c2=clip('speech-02','speech')
  const a=await executeRun(d,base(c1,'dct')),b=await executeRun(d,base(c2,'dwt'))
  assert.deepEqual([a.clipId,a.method,a.embed!.snrDb],['guitar-01','dct',41.5]);assert.deepEqual([b.clipId,b.method,b.embed!.snrDb],['speech-02','dwt',38.25])
  assert.ok(calls.includes('embed:guitar-01.wav:dct')&&calls.includes('embed:speech-02.wav:dwt'))
  assert.ok(calls.includes('attack:noise:guitar-01.wav|dct'))})   // attack ran on the stego made from that same clip and method
test('embed failure is recorded as failed, with no measurements and nothing run afterwards',async()=>{
  const{d,calls}=fake({failEmbed:['dwt']});const r=await executeRun(d,base(clip('pop-01','pop'),'dwt'))
  assert.equal(r.status,'failed');assert.equal(r.failedStage,'embed');assert.match(r.error!,/capacity/);assert.equal(r.embed,undefined);assert.equal(r.extraction,undefined)
  assert.ok(!calls.some(c=>c.startsWith('extract')||c.startsWith('attack')));assert.ok(r.transforms.every(t=>t.status==='not_run'))})
test('failed extraction or transformation makes the run incomplete, never completed',async()=>{
  let r=await executeRun(fake({failExtract:true}).d,base(clip('a-01'),'dct'));assert.equal(r.status,'incomplete');assert.equal(r.failedStage,'extract');assert.equal(r.extraction,undefined)
  r=await executeRun(fake({failAttack:['noise']}).d,base(clip('a-01'),'dct'));assert.equal(r.status,'incomplete');assert.equal(r.transforms[0].status,'failed');assert.match(r.error!,/FFmpeg/);assert.ok(r.embed)})
test('cancelled run leaves remaining transforms not_run and is incomplete',async()=>{
  const r=await executeRun(fake().d,base(clip('a-01'),'dct',{transforms:[{kind:'noise',params:{}},{kind:'gain',params:{}}],isCancelled:()=>true}))
  assert.equal(r.status,'incomplete');assert.ok(r.transforms.every(t=>t.status==='not_run'))})
test('unmeasurable quality stays null, not zero',async()=>{
  const r=await executeRun(fake().d,base(clip('a-01'),'dct',{transforms:[{kind:'crop',params:{ms:10}}]}))
  const t=r.transforms[0];assert.equal(t.qualityMeasured,false);assert.equal(t.snrDb,null);assert.equal(t.rmse,null)})

test('storage round trip, bad data and failures',()=>{
  const mem:Record<string,string>={};const st={getItem:(k:string)=>mem[k]??null,setItem:(k:string,v:string)=>{mem[k]=v}}
  const s=emptyStore();s.clips.push(clip('piano-01'));assert.equal(saveStore(st,s),null);assert.deepEqual(loadStore(st).store.clips[0].id,'piano-01')
  mem[STORE_KEY]='{not json';const l=loadStore(st);assert.equal(l.store.clips.length,0);assert.ok(l.warning)
  assert.ok(saveStore({setItem:()=>{throw new Error('quota')}},s))
  assert.ok(!JSON.stringify(s).includes('base64'))})
test('clip ids are per category, never reused after removal',()=>{
  let s=emptyStore();const a=nextClipId(s,'piano');s={...s,counters:a.counters,clips:[clip(a.id)]};s=removeClip(s,a.id);assert.equal(nextClipId(s,'piano').id,'piano-02');assert.equal(nextClipId(s,'pop').id,'pop-01')})
test('removing a clip keeps run history',async()=>{
  const r=await executeRun(fake().d,base(clip('piano-01'),'dct'));const s=removeClip({...emptyStore(),clips:[clip('piano-01')],runs:[r]},'piano-01');assert.equal(s.runs.length,1);assert.equal(s.clips.length,0)})

test('csv: quoting, unicode, formula neutralisation, empty = not measured',async()=>{
  assert.equal(csvCell('a,b'),'"a,b"');assert.equal(csvCell('say "hi"'),'"say ""hi"""');assert.equal(csvCell('l1\nl2'),'"l1\nl2"');assert.equal(csvCell(null),'');assert.equal(csvCell(false),'false')
  assert.equal(csvCell('=SUM(A1)',true),"'=SUM(A1)");assert.equal(csvCell('=SUM(A1)'),'=SUM(A1)');assert.equal(csvCell('café ☕',true),'café ☕')
  const ok=await executeRun(fake().d,base(clip('speech-01','speech'),'dct',{transforms:[{kind:'crop',params:{ms:10}},{kind:'noise',params:{snrDb:30}}]}))
  const bad=await executeRun(fake({failEmbed:['dwt']}).d,base(clip('pop-01','pop'),'dwt'))
  const csv=toCsv([ok,bad]);assert.ok(csv.startsWith('\uFEFF'))
  // parse back with a small RFC4180 reader
  const rows:string[][]=[];let cur:string[]=[],f='',q=false;const t=csv.slice(1)
  for(let i=0;i<t.length;i++){const c=t[i];if(q){if(c==='"'){if(t[i+1]==='"'){f+='"';i++}else q=false}else f+=c}else if(c==='"')q=true;else if(c===','){cur.push(f);f=''}else if(c==='\r'){}else if(c==='\n'){cur.push(f);rows.push(cur);cur=[];f=''}else f+=c}
  const h=rows[0],col=(n:string)=>h.indexOf(n);assert.deepEqual(h,CSV_COLUMNS.map(c=>c[0]));assert.equal(rows.length,1+3+2)   // header + ok baseline + 2 transforms + failed baseline + its not_run transform
  assert.ok(rows.every(r=>r.length===h.length))
  assert.equal(rows[1][col('message_text')],'café ☕, "quoted"');assert.equal(rows[1][col('snr_db')],'41.5');assert.equal(rows[1][col('quality_reference')],'cover_vs_stego')
  assert.equal(rows[2][col('condition')],'crop');assert.equal(rows[2][col('snr_db')],'');assert.equal(rows[2][col('quality_note')],'not measured: length changed')
  assert.equal(rows[3][col('snr_db')],'20');assert.equal(rows[3][col('quality_reference')],'stego_vs_transformed')
  assert.equal(rows[4][col('run_status')],'failed');assert.equal(rows[4][col('snr_db')],'');assert.equal(rows[4][col('method')],'dwt');assert.equal(rows[4][col('dwt_level')],'3');assert.equal(rows[4][col('dct_frame_size_samples')],'');assert.equal(rows[5][col('condition_status')],'not_run')})
test('csv of no runs has only a header (no invented rows)',()=>{assert.equal(toCsv([]).split('\r\n').filter(Boolean).length,1)})

test('summary stats and aggregation only combine identical conditions',async()=>{
  assert.deepEqual(summarize([]),{n:0,mean:null,sd:null,min:null,max:null});assert.equal(summarize([5,null,NaN]).n,1);assert.equal(summarize([5]).sd,null)
  const s=summarize([2,4,6]);assert.deepEqual([s.n,s.mean,s.sd,s.min,s.max],[3,4,2,2,6])
  const mk=async(id:string,m:'dct'|'dwt',p={},msg='hello')=>executeRun(fake().d,base(clip(id),m,{message:msg,params:{...(m==='dct'?DCT:DWT),...p}}))
  const runs:Run[]=[await mk('piano-01','dct'),await mk('piano-02','dct'),await mk('piano-03','dct',{delta:90}),await mk('piano-04','dct',{},'other msg'),await mk('piano-05','dwt'),await executeRun(fake({failEmbed:['dct']}).d,base(clip('piano-06'),'dct',{message:'hello'}))]
  const g=aggregate(runs);assert.equal(g.length,4)
  const main=g.find(x=>x.method==='dct'&&x.messageBytes===5&&x.settings.includes('"delta":60'))!
  assert.deepEqual([main.completed,main.failed,main.snr.n,main.clips],[2,1,2,3])   // the failed run counts as failed and adds no SNR value
  assert.equal(g.find(x=>x.method==='dwt')!.snr.mean,38.25)})
test('pairs link DCT and DWT of the same experiment',async()=>{
  const c=clip('ambient-01','ambient');const a=await executeRun(fake().d,base(c,'dct')),b=await executeRun(fake().d,base(c,'dwt'))
  const p=pairs([a,b]);assert.equal(p.length,1);assert.equal(p[0].dct!.method,'dct');assert.equal(p[0].dwt!.method,'dwt')})

test('failedRun records a failure without measurements',()=>{
  const r=failedRun(base(clip('a-01'),'dwt',{targetSnrDb:40,settingsMode:'matched_snr'}),'no delta reached the target');assert.deepEqual([r.status,r.embed,r.extraction,r.targetSnrDb],['failed',undefined,undefined,40])})
test('SNR matching finds a delta near the target and tolerates failures',async()=>{
  const probe=async(d:number)=>90-20*Math.log10(d)
  const r=await matchDeltaForSnr(probe,40);assert.ok(Math.abs(r.snrDb!-40)<1.5,String(r.snrDb));assert.ok(r.probes.length<=12)
  const none=await matchDeltaForSnr(async()=>null,40);assert.equal(none.delta,null);assert.equal(none.snrDb,null)
  const flaky=await matchDeltaForSnr(async d=>{if(d>600)throw new Error('clip');return 90-20*Math.log10(d)},45);assert.ok(flaky.delta!==null&&flaky.delta<=600)})
