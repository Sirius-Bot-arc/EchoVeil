// Typed client for the EchoVeil FastAPI backend (see backend/app/main.py). Never invents results.
export class BackendUnavailable extends Error{}
export class ApiError extends Error{code:string;constructor(code:string,m:string){super(m);this.code=code}}
export type Method='dct'|'dwt'
export interface DctParams{frameSize:number;bandStart:number;bandCount:number;delta:number}
export interface DwtParams{wavelet:string;level:number;stride:number;delta:number}
export type MethodParams=DctParams|DwtParams
export interface Capacity{frames:number;bits:number;bytes:number;overheadBytes:number;maxPayloadBytes:number;bitsPerSecond:number;embeddedChannel:number;unit:string}
export interface AudioMeta{durationSec:number;sampleRate:number;channels:number;sizeBytes:number;samples:number;capacity:Capacity}
export interface Quality{snrDb:number|null;rmse:number;nrmse:number;identical:boolean;definitions:string}
export interface Health{ok:boolean;decode?:{ffmpeg:boolean};methods:Record<string,string>;transforms:Record<string,boolean>;defaults:DctParams;dwtDefaults:DwtParams;limits:{maxUploadBytes:number;maxSeconds:number;minRate:number;maxRate:number}}
export interface EmbedResponse{method:Method;params:MethodParams;stegoWavB64:string;metrics:Quality;sampleRate:number;channels:number;notes:string;embedding:{payloadBytes:number;payloadBits:number;framedBits:number;capacity:Capacity;usedFraction:number;untouchedChannels:number[]}}
export type ExtractStatus='ok'|'no_payload'|'truncated'|'corrupted'
export interface ExtractResponse{status:ExtractStatus;found:boolean;message:string|null;detail:string;method:Method;params:MethodParams;messageMatch?:boolean|null;bitErrorRate?:number|null}
export interface Band{loHz:number;hiHz:number|null;bins:number;stegoOverOriginalDb:number|null;errorOverOriginalDb:number|null}
export interface WindowData{startSample:number;nSamples:number;startSec:number;sampleRate:number;totalSamples:number;timeSec:number[];original:number[];modified:number[];difference:number[]}
export interface StatTest{status:'ok'|'not_run'|'not_applicable'|'degenerate';name:string;reason?:string;alpha?:number;nullHypothesis?:string;alternativeHypothesis?:string;feature?:string;assumptions?:string[];limitations?:string[];
 groups?:number;coefficientsPerGroup?:number;coefficients?:number;nonZeroPairs?:number;medianLatticeDistanceOriginal?:number;medianLatticeDistanceStego?:number;fractionGroupsCloserInStego?:number;framedBitsTested?:number;
 statistic?:number;statisticName?:string;pValue?:number;significant?:boolean;testImplementation?:string}
export interface AnalyzeResponse{samples:number;sampleRate:number;durationSec:number;channels:number;analysedChannel:number;metrics:Quality;
 histogram:{edges:number[];original:number[];modified:number[];binCenters:number[];binWidth:number;difference:number[];totalVariationDistance:number;maxAbsShareDifference:number};
 spectrum:{freqHz:number[];originalDb:number[];modifiedDb:number[];errorDb:number[];differenceDb:(number|null)[];nyquistHz:number;segments:number;method:string;floorNote:string;
  summary:{binsMeasured:number;binsTotal:number;bands:Band[];medianRatioDb:number|null;maxAbsRatioDb:number|null;maxAbsRatioHz:number|null;maxAbsRatioSignedDb:number|null}};
 waveform:{originalMin:number[];originalMax:number[];modifiedMin:number[];modifiedMax:number[];chunkSamples:number;chunkSec:number;timeSec:number[];diffMin:number[];diffMax:number[];diffRms:number[]};
 window:WindowData;statTest:StatTest;notImplemented:string[]}
export interface AttackResponse{method:Method;ran:boolean;transform:string;params:Record<string,number|string>;extractionStatus:ExtractStatus;found:boolean;message:string|null;detail:string;messageMatch:boolean|null;bitErrorRate:number|null;quality:Quality|null;newLength:number;sampleRate:number;limitations:string;transformedWavB64:string}
const BASE=import.meta.env.VITE_API_URL??'/api'
async function call<T>(path:string,body?:FormData):Promise<T>{
  let r:Response
  try{r=await fetch(BASE+path,{method:body?'POST':'GET',body})}catch{throw new BackendUnavailable('Cannot reach the backend.')}
  if(!r.ok){let j:{code?:string;message?:string}={};try{j=await r.json()}catch{}
    if(j.code)throw new ApiError(j.code,j.message??'Request rejected.');throw new BackendUnavailable(`Backend error (HTTP ${r.status}).`)}
  return r.json() as Promise<T>}
const form=(o:Record<string,File|string|number>)=>{const f=new FormData();for(const[k,v]of Object.entries(o))f.append(k,v instanceof File?v:String(v));return f}
const J=JSON.stringify
/** Decode a non-WAV (or non-16-bit) file to the 16-bit PCM WAV the pipeline needs. Needs FFmpeg on the backend. */
async function convertAudio(file:File):Promise<{file:File;sourceFormat:string}>{
  let r:Response
  try{r=await fetch(BASE+'/audio/convert',{method:'POST',body:form({file})})}catch{throw new BackendUnavailable('Cannot reach the backend.')}
  if(!r.ok){let j:{code?:string;message?:string}={};try{j=await r.json()}catch{}
    if(j.code)throw new ApiError(j.code,j.message??'Request rejected.');throw new BackendUnavailable(`Backend error (HTTP ${r.status}).`)}
  const name=file.name.replace(/\.[^.]*$/,'')+'.wav'
  return{file:new File([await r.blob()],name,{type:'audio/wav'}),sourceFormat:r.headers.get('X-EchoVeil-Source-Format')??'unknown'}}
export const api={
 health:()=>call<Health>('/health'),
 validate:(file:File,method:Method,p:MethodParams)=>call<AudioMeta>('/audio/validate',form({file,method,params:J(p)})),
 embed:(file:File,message:string,method:Method,p:MethodParams)=>call<EmbedResponse>('/embed',form({file,message,method,params:J(p)})),
 extract:(file:File,method:Method,p:MethodParams,expectedMessage?:string)=>call<ExtractResponse>('/extract',form(expectedMessage?{file,method,params:J(p),expectedMessage}:{file,method,params:J(p)})),
 analyze:(original:File,modified:File,method?:Method,p?:MethodParams)=>call<AnalyzeResponse>('/analyze',form(method&&p?{original,modified,method,params:J(p)}:{original,modified})),
 window:(original:File,modified:File,startSample:number,nSamples:number)=>call<WindowData>('/analyze/window',form({original,modified,startSample,nSamples})),
 convert:convertAudio,
 attack:(file:File,kind:string,params:Record<string,number|string>,method:Method,p:MethodParams,expectedMessage:string)=>call<AttackResponse>('/attack',form({file,kind,params:J(params),method,methodParams:J(p),expectedMessage}))}
export function b64ToFile(b64:string,name:string){const s=atob(b64),u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return new File([u],name,{type:'audio/wav'})}
// Files handed between labs in this browser tab only (lost on reload).
export const session:{stego?:File;original?:File;message?:string;params?:MethodParams;method?:Method}={}
