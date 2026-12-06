// Plain-English interpretations built only from measured values in an /analyze response.
// No pass/fail thresholds and no claims about hidden-message detectability are made here.
import type {AnalyzeResponse,StatTest} from '../api/client'

export const AXES={
  time:'Time (seconds)',
  amplitude:'Sample value (16-bit units; full scale = ±32768)',
  sampleDiff:'Stego − original (16-bit sample units)',
  freq:'Frequency (Hz)',
  psd:'Power spectral density (dB re 1 sample²/Hz)',
  ratio:'Stego-to-original power ratio (dB; 0 = equal power)',
  errPsd:'Power of the change itself (dB re 1 sample²/Hz)',
  histX:'Sample value (16-bit units)',
  histY:'Share of all samples (%)',
  histDiff:'Stego − original share (percentage points)'} as const

export const sig=(v:number,d=3)=>{if(v===0)return'0';const a=Math.abs(v);return a>=1e-3&&a<1e5?v.toPrecision(d).replace(/\.?0+$/,''):v.toExponential(2)}
const hz=(v:number)=>v>=1000?`${(v/1000).toFixed(v%1000?2:0)} kHz`:`${v.toFixed(0)} Hz`
const bandName=(lo:number,hi:number|null)=>hi==null?`above ${hz(lo)}`:`${hz(lo)}–${hz(hi)}`

export function waveformSuggests(d:AnalyzeResponse):string{
  const w=d.waveform,n=w.diffRms.length,changed=w.diffRms.filter(v=>v>0).length
  const peak=Math.max(...w.diffMax.map(Math.abs),...w.diffMin.map(Math.abs))
  if(changed===0)return'The two files have identical samples in channel 0, so there is no difference to show.'
  const first=w.timeSec[w.diffRms.findIndex(v=>v>0)],last=w.timeSec[n-1-[...w.diffRms].reverse().findIndex(v=>v>0)]
  return`Samples differ in ${changed} of ${n} time chunks (about ${first.toFixed(2)} s to ${last.toFixed(2)} s). The largest single-sample change is ${sig(peak)} units, against a full scale of 32768. Where the difference trace is flat at zero, the two files have identical samples.`}
export function spectrumSuggests(d:AnalyzeResponse):string{
  const s=d.spectrum.summary
  if(s.medianRatioDb==null)return'Not measured: the original has no measurable power in any frequency bin.'
  const bands=s.bands.filter(b=>b.errorOverOriginalDb!=null).map(b=>`${bandName(b.loHz,b.hiHz)}: ${sig(b.errorOverOriginalDb!,3)} dB`).join('; ')
  return`Across ${s.binsMeasured} of ${s.binsTotal} frequency bins the median power ratio is ${sig(s.medianRatioDb)} dB. The largest departure from 0 dB is ${sig(s.maxAbsRatioSignedDb!)} dB near ${hz(s.maxAbsRatioHz!)} (${s.maxAbsRatioSignedDb!>=0?'stego has more power there':'stego has less power there'}). Power of the change relative to the original, per band: ${bands||'not measured'}. More negative means the change is smaller compared with the original in that band.`}
export function histogramSuggests(d:AnalyzeResponse):string{
  const h=d.histogram
  if(h.totalVariationDistance===0)return'The two amplitude distributions are identical in every bin.'
  return`The distributions differ by ${(h.totalVariationDistance*100).toPrecision(2)}% in total (total variation distance: the share of samples that would have to move to another bin to make them match). The largest single-bin difference is ${(h.maxAbsShareDifference*100).toPrecision(2)} percentage points.`}
export function metricsSuggests(d:AnalyzeResponse):string{
  const m=d.metrics
  if(m.identical)return'The files are identical sample for sample, so SNR is undefined and RMSE is 0.'
  return`Over ${d.samples} samples, the average sample change is ${sig(m.rmse)} units (RMSE), which is ${(m.nrmse*100).toPrecision(2)}% of full scale, and the SNR is ${m.snrDb==null?'not measured':sig(m.snrDb,3)+' dB'}. These describe how much the samples changed. Listening tests and detection experiments are separate forms of evidence.`}
export function statSuggests(t:StatTest):string{
  if(t.status==='not_run')return`Not measured. ${t.reason??''}`
  if(t.status!=='ok')return`Not measured. ${t.reason??''}`
  const p=t.pValue!,a=t.alpha!,pf=p<1e-3?p.toExponential(2):p.toPrecision(3)
  const eff=`Median lattice distance: ${sig(t.medianLatticeDistanceOriginal!)} in the original and ${sig(t.medianLatticeDistanceStego!)} in the second file (0 = on the lattice; about 0.25 if values are spread evenly), over ${t.groups} groups of ${t.coefficientsPerGroup} coefficients.`
  return t.significant
    ?`p = ${pf} is below the significance level ${a}, so the null hypothesis is rejected: these coefficients are measurably closer to the quantisation lattice in the second file. ${eff} This is evidence of a distributional difference at the tested coefficients, given the method and settings; it is not proof that a message is hidden and not a measure of practical detectability.`
    :`p = ${pf} is not below the significance level ${a}, so the null hypothesis is not rejected. ${eff} Not rejecting H0 is not evidence that nothing is hidden.`}
