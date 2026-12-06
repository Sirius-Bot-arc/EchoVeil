import {useEffect,useMemo,useState} from 'react'
import {Shell,FilePick,Empty,RunState,useRun,useBackend,card,fmt} from '../components/Lab'
import {api,AnalyzeResponse,WindowData,session} from '../api/client'
import {Btn,H,Row,UseLast,useMethodSettings} from './LabPages'
import {ChartCard,Plot,Term} from '../components/Charts'
import {AXES,histogramSuggests,metricsSuggests,sig,spectrumSuggests,statSuggests,waveformSuggests} from '../lib/steganalysisText'

const input='mt-1 rounded-xl border-2 border-ink bg-paper p-2'
const PRESETS:[string,string,number|null][]=[['full','Full range',null],['1k','0 – 1 kHz',1000],['4k','0 – 4 kHz',4000],['8k','0 – 8 kHz',8000],['custom','Custom',null]]
const WINDOWS=[128,256,512,1024,2048,4096,8192]

function Waveform({d,a,b}:{d:AnalyzeResponse;a:File;b:File}){
  const [z,setZ]=useState({start:d.window.startSample,n:d.window.nSamples}),[win,setWin]=useState<WindowData>(d.window),[err,setErr]=useState(''),[busy,setBusy]=useState(false)
  useEffect(()=>{setZ({start:d.window.startSample,n:d.window.nSamples});setWin(d.window);setErr('')},[d])
  useEffect(()=>{
    if(z.start===win.startSample&&Math.min(z.n,d.samples)===win.nSamples)return
    let live=true;const t=setTimeout(()=>{setBusy(true);api.window(a,b,z.start,z.n).then(w=>{if(live){setWin(w);setErr('')}}).catch(e=>live&&setErr(e instanceof Error?e.message:'Could not load this segment.')).finally(()=>live&&setBusy(false))},400)
    return()=>{live=false;clearTimeout(t)}},[z]) // eslint-disable-line
  const w=d.waveform,env=(name:string,y:number[],cls:'orig'|'stego'|'diff'|'err')=>({name,x:w.timeSec,y,cls})
  const step=Math.max(1,Math.floor(d.samples/2000)),end=win.startSample+win.nSamples
  return <ChartCard title="Waveform: where and how the samples differ"
    what={<>The signal over time (channel 0). Time runs left to right in <Term t="seconds" d="Elapsed time from the start of the file"/>; height is the <Term t="sample value" d="The stored 16-bit number for each moment; full scale is ±32768"/>. The first chart is only an overview (min and max per chunk of {w.chunkSamples} samples), not the full waveform. The next charts zoom to individual samples and show the difference.</>}
    suggests={waveformSuggests(d)} cannot="Similar shapes in this view show similar signal behaviour here. They do not prove that no hidden message can be detected, and a visible difference does not prove one can."
    terms={[['Envelope','The lowest and highest sample in each short chunk of time; it summarises the waveform and hides detail.'],['Difference','Stego sample minus original sample at the same position, in 16-bit sample units.'],['RMS','Root mean square: a typical size of the difference, ignoring sign.']]}
    controls={<><label className="block font-semibold">Zoom start: {(z.start/d.sampleRate).toFixed(3)} s<input type="range" min={0} max={Math.max(0,d.samples-z.n)} step={step} value={Math.min(z.start,Math.max(0,d.samples-z.n))} onChange={e=>setZ({...z,start:+e.target.value})} className="block w-56" aria-label="Zoom start position"/></label>
      <label className="block font-semibold">Zoom width<select value={z.n} onChange={e=>setZ({...z,n:+e.target.value})} className={`${input} block`}>{WINDOWS.map(n=><option key={n} value={n}>{n} samples ({(n/d.sampleRate*1000).toFixed(1)} ms)</option>)}</select></label>
      <button type="button" className="rounded-full border-2 border-ink px-3 py-1 font-semibold" onClick={()=>setZ({start:d.window.startSample,n:d.window.nSamples})}>Jump to largest change</button>{busy&&<span role="status">Loading…</span>}</>}>
    {err&&<p role="alert" className="mb-2 text-sm font-semibold" style={{color:'var(--err)'}}>⚠ {err}</p>}
    <p className="text-sm font-semibold">1 · Overview of the original (shaded band = zoomed segment; stego is not drawn because it would overlap)</p>
    <Plot label="Original waveform envelope over time with the zoomed segment shaded" series={[env('Original: highest sample per chunk',w.originalMax,'orig'),env('Original: lowest sample per chunk',w.originalMin,'orig')]} xLabel={AXES.time} yLabel={AXES.amplitude} height={220} marker={{x0:win.startSample/d.sampleRate,x1:end/d.sampleRate,name:'Zoomed segment'}}/>
    <p className="mt-4 text-sm font-semibold">2 · Zoomed: individual samples, {win.nSamples} samples from {win.startSec.toFixed(4)} s</p>
    <Plot label="Original and stego sample values in the zoomed segment" series={[{name:'Original',x:win.timeSec,y:win.original,cls:'orig'},{name:'Stego',x:win.timeSec,y:win.modified,cls:'stego'}]} xLabel={AXES.time} yLabel={AXES.amplitude}/>
    <p className="mt-4 text-sm font-semibold">3 · Difference in the zoomed segment (stego − original)</p>
    <Plot label="Sample difference in the zoomed segment" series={[{name:'Stego − original',x:win.timeSec,y:win.difference,cls:'diff'}]} xLabel={AXES.time} yLabel={AXES.sampleDiff} zero height={220}/>
    <p className="mt-4 text-sm font-semibold">4 · Difference across the whole file (per chunk: largest, smallest and RMS)</p>
    <Plot label="Difference between stego and original across the whole file" series={[env('Largest difference in chunk',w.diffMax,'diff'),env('Smallest difference in chunk',w.diffMin,'stego'),env('RMS of difference in chunk',w.diffRms,'err')]} xLabel={AXES.time} yLabel={AXES.sampleDiff} zero height={220}/>
  </ChartCard>}

function Spectrum({d}:{d:AnalyzeResponse}){
  const s=d.spectrum,nyq=s.nyquistHz,[preset,setPreset]=useState('full'),[lo,setLo]=useState(0),[hi,setHi]=useState(nyq),[log,setLog]=useState(false)
  const dom=useMemo<[number,number]>(()=>{const p=PRESETS.find(x=>x[0]===preset)!;let a=0,b=p[2]??nyq;if(preset==='custom'){a=lo;b=hi}
    b=Math.min(Math.max(b,0),nyq);if(log)a=Math.max(a,s.freqHz[1]);if(!(b>a))b=Math.min(nyq,a+s.freqHz[1]);return[a,b]},[preset,lo,hi,log,nyq,s.freqHz])
  const controls=<><label className="block font-semibold">Frequency range<select value={preset} onChange={e=>setPreset(e.target.value)} className={`${input} block`}>{PRESETS.map(p=><option key={p[0]} value={p[0]}>{p[1]}</option>)}</select></label>
    {preset==='custom'&&<><label className="block font-semibold">From (Hz)<input type="number" min={0} max={nyq} value={lo} onChange={e=>setLo(+e.target.value)} className={`${input} block w-28`}/></label><label className="block font-semibold">To (Hz)<input type="number" min={0} max={nyq} value={hi} onChange={e=>setHi(+e.target.value)} className={`${input} block w-28`}/></label></>}
    <label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={log} onChange={e=>setLog(e.target.checked)}/>Logarithmic frequency axis</label></>
  const f=s.freqHz,xf=(v:number)=>v>=1000?`${+(v/1000).toPrecision(3)}k`:String(+v.toPrecision(3))
  return <><ChartCard title="Frequency spectrum" controls={controls}
    what={<>How much signal power sits at each <Term t="frequency" d="Pitch-like component, measured in hertz (Hz): cycles per second"/>. Horizontal: frequency in Hz (0 up to half the sample rate, {nyq} Hz). Vertical: <Term t="power spectral density" d="Average power per hertz, estimated with Welch's method. Shown in decibels (dB), a logarithmic scale where +10 dB is ten times more power"/> in dB re 1 sample²/Hz. {s.method}. {s.segments} segments averaged. Curves for the original and stego are expected to lie on top of each other when the change is small; the second chart shows the change itself.</>}
    suggests={spectrumSuggests(d)} cannot="Overlapping curves do not show that a message is undetectable, and a gap would only be a lead for investigation. A power spectrum ignores timing and phase."
    terms={[['dB','Decibel: a logarithmic power scale. A difference of 3 dB is roughly a doubling of power.'],['Welch average','The signal is cut into overlapping segments, each is transformed, and the powers are averaged to reduce noise.']]}>
    <Plot label="Power spectral density of original and stego" series={[{name:'Original',x:f,y:s.originalDb,cls:'orig'},{name:'Stego',x:f,y:s.modifiedDb,cls:'stego'}]} xDomain={dom} xLog={log} xLabel={AXES.freq} yLabel={AXES.psd} xFmt={xf}/>
    <p className="mt-4 text-sm font-semibold">Where the change itself sits: power of the original versus power of (stego − original)</p>
    <Plot label="Power spectral density of the original and of the change" series={[{name:'Original',x:f,y:s.originalDb,cls:'orig'},{name:'The change (stego − original)',x:f,y:s.errorDb,cls:'err'}]} xDomain={dom} xLog={log} xLabel={AXES.freq} yLabel={AXES.errPsd} xFmt={xf}/>
  </ChartCard>
  <ChartCard title="Spectrum difference (stego-to-original power ratio)"
    what={<>For each frequency, the stego power compared with the original power, as a ratio expressed in dB: 10·log₁₀(stego power ÷ original power). The same Welch averages as above are divided, not subtracted. <b>0 dB means equal power.</b> Positive: the stego has more power at that frequency. Negative: less. Bins where the original has essentially no power are left out (not measured).</>}
    suggests={<>{spectrumSuggests(d)}{' '}{s.summary.binsMeasured<s.summary.binsTotal&&`${s.summary.binsTotal-s.summary.binsMeasured} bins are not measured.`}</>} cannot="A spike is a frequency where the two averaged spectra differ, which can also come from estimation noise in quiet bins. It does not show that a hidden message is present or detectable."
    terms={[['Power ratio','Stego power divided by original power at the same frequency, shown in dB.']]}>
    <Plot label="Stego-to-original power ratio in dB per frequency with a zero line" series={[{name:'Stego-to-original ratio (dB)',x:f,y:s.differenceDb,cls:'diff'}]} xDomain={dom} xLog={log} xLabel={AXES.freq} yLabel={AXES.ratio} zero xFmt={xf}/>
    <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><caption className="mb-1 text-left font-semibold">Band summary (power added together within each band)</caption><thead><tr>{['Band','Stego ÷ original (dB)','Change ÷ original (dB)'].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead>
      <tbody>{s.summary.bands.map(b=><tr key={b.loHz}><td className="p-2">{b.loHz} Hz – {b.hiHz==null?`${nyq} Hz`:`${b.hiHz} Hz`}</td><td className="p-2">{b.stegoOverOriginalDb==null?'Not measured':sig(b.stegoOverOriginalDb)}</td><td className="p-2">{b.errorOverOriginalDb==null?'Not measured':sig(b.errorOverOriginalDb)}</td></tr>)}</tbody></table>
      <p className="mt-1 text-xs text-muted">{s.floorNote}</p></div>
  </ChartCard></>}

function Histogram({d}:{d:AnalyzeResponse}){
  const h=d.histogram,[log,setLog]=useState(false),pc=(v:number[])=>v.map(x=>x*100)
  return <ChartCard title="Amplitude histogram"
    what={<>How the sample values are spread. The audio values are cut into {h.original.length} bins of equal width ({sig(h.binWidth)} sample units), <b>the same bins for both files</b>. Vertical: the percentage of all samples that fall in each bin (each file sums to 100%). Most audio is concentrated near zero, so a logarithmic vertical axis makes the tails visible.</>}
    suggests={histogramSuggests(d)} cannot="Similar distributions do not prove undetectability. A real steganalyst would look at far more than overall amplitude counts."
    controls={<label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={log} onChange={e=>setLog(e.target.checked)}/>Logarithmic vertical axis (empty bins are not drawn)</label>}
    terms={[['Bin','A range of sample values; the chart counts how many samples fall in each range.'],['Percentage point','The difference between two percentages, e.g. 12.0% minus 11.9% is 0.1 percentage points.']]}>
    <Plot label="Share of samples per amplitude bin, original and stego" series={[{name:'Original',x:h.binCenters,y:pc(h.original),cls:'orig'},{name:'Stego',x:h.binCenters,y:pc(h.modified),cls:'stego'}]} xLabel={AXES.histX} yLabel={AXES.histY} yLog={log}/>
    <p className="mt-4 text-sm font-semibold">Difference per bin (stego − original)</p>
    <Plot bars label="Difference in share of samples per amplitude bin" series={[{name:'Stego − original',x:h.binCenters,y:pc(h.difference),cls:'diff'}]} xLabel={AXES.histX} yLabel={AXES.histDiff} zero height={220}/>
  </ChartCard>}

const Metric=({n,v,meaning,measures,not}:{n:string;v:string;meaning:string;measures:string;not:string})=><article className="rounded-xl border-2 border-ink p-4"><h4 className="font-semibold">{n}</h4><p className="font-display text-2xl">{v}</p><p className="mt-1 text-sm">{meaning}</p><p className="mt-1 text-xs text-muted"><b>Measures:</b> {measures}</p><p className="text-xs text-muted"><b>Does not measure:</b> {not}</p></article>

export function Steganalysis(){
  const {state}=useBackend()
  const [a,setA]=useState<File|null>(null),[b,setB]=useState<File|null>(null),r=useRun<AnalyzeResponse>(),d=r.data,ms=useMethodSettings(),[useTest,setUseTest]=useState(true)
  const m=d?.metrics,t=d?.statTest
  return <Shell title="Steganalysis Lab" blurb="Compare original and modified audio under the same measurement conditions. Files must match in rate, channels and length.">
    <section className="grid gap-4 md:grid-cols-2"><div><FilePick label="Original (WAV)" file={a} onFile={x=>{setA(x);r.reset()}} preview/><UseLast k="original" onUse={x=>{setA(x);r.reset()}}/></div>
      <div><FilePick label="Stego (WAV)" file={b} onFile={x=>{setB(x);r.reset()}} preview/><UseLast k="stego" onUse={x=>{setB(x);r.reset();if(session.params&&session.method)ms.apply(session.method,session.params)}}/></div></section>
    <details className={`${card} mt-4`} open><summary className="cursor-pointer font-semibold">Statistical test settings (method used when embedding)</summary>
      <label className="mt-2 flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={useTest} onChange={e=>setUseTest(e.target.checked)}/>Run the statistical test (needs the method and settings of the stego file)</label>
      {useTest&&<div className="mt-3">{ms.panel}</div>}</details>
    <div className="mt-4"><Btn disabled={state!=='up'||!a||!b||r.st==='processing'} onClick={()=>r.run(()=>api.analyze(a!,b!,useTest?ms.method:undefined,useTest?ms.params:undefined))}>{r.st==='processing'?'Analysing…':'Run comparison'}</Btn><RunState r={r}/></div>
    {!d||!a||!b?<div className="mt-6"><Empty>No comparison yet. Nothing is shown until a real comparison has run.</Empty></div>:<>
      <section className={`${card} mt-6`} aria-live="polite"><H>Results summary</H><p>{metricsSuggests(d)}</p><p className="mt-2 text-sm text-muted">{d.samples} samples · {d.sampleRate} Hz · {d.durationSec.toFixed(2)} s · channel {d.analysedChannel} analysed of {d.channels}. This summary reports measurements only; it makes no judgement about audibility or detectability.</p></section>
      <div className="mt-4 grid gap-4"><Waveform d={d} a={a} b={b}/><Spectrum d={d}/><Histogram d={d}/></div>
      <section className={`${card} mt-4`}><H>Statistical comparison <span className="rounded-full border-2 border-ink px-2 py-0.5 align-middle text-xs" style={{background:'var(--warnbg)',color:'var(--warnfg)'}}>Experimental</span></H>
        <p className="text-sm font-semibold">{t!.name}</p>
        {t!.status==='ok'?<>
          <dl className="mt-2 grid gap-2 text-sm md:grid-cols-2"><div><dt className="font-semibold">Null hypothesis (H₀)</dt><dd className="text-muted">{t!.nullHypothesis}</dd></div><div><dt className="font-semibold">Alternative (H₁)</dt><dd className="text-muted">{t!.alternativeHypothesis}</dd></div><div><dt className="font-semibold">Feature compared</dt><dd className="text-muted">{t!.feature}</dd></div><div><dt className="font-semibold">Significance level (α)</dt><dd className="text-muted">{t!.alpha} (fixed in advance, one test, no multiple-testing correction needed)</dd></div></dl>
          <div className="mt-3 overflow-x-auto"><table className="text-sm"><tbody><Row k={t!.statisticName??'Test statistic'} v={sig(t!.statistic!,6)}/><Row k="p-value" v={t!.pValue!<1e-3?t!.pValue!.toExponential(2):t!.pValue!.toPrecision(3)}/><Row k="Groups (paired observations)" v={`${t!.groups} (of ${t!.coefficientsPerGroup} coefficients each; ${t!.nonZeroPairs} non-zero differences)`}/><Row k="Median lattice distance, original / stego" v={`${sig(t!.medianLatticeDistanceOriginal!)} / ${sig(t!.medianLatticeDistanceStego!)}`}/><Row k="Groups closer to the lattice in stego" v={`${(t!.fractionGroupsCloserInStego!*100).toFixed(1)}%`}/><Row k="Decision at α" v={t!.significant?'H₀ rejected':'H₀ not rejected'}/></tbody></table></div></>
        :<p className="mt-2 rounded-xl border-2 border-dashed border-ink p-3 text-sm">Not measured. {t!.reason}</p>}
        <p className="mt-3 text-sm"><b>What does this result suggest?</b> <span className="text-muted">{statSuggests(t!)}</span></p>
        {t!.assumptions&&<details className="mt-2 text-sm"><summary className="cursor-pointer font-semibold">Assumptions and limitations</summary><ul className="mt-1 list-disc pl-5 text-muted">{[...t!.assumptions,...(t!.limitations??[])].map(x=><li key={x}>{x}</li>)}</ul></details>}
        <p className="mt-2 text-xs text-muted">Why this feature: the embedding moves each used coefficient onto a quantisation lattice with spacing delta, so lattice distance is the property the method itself creates. A real analyst usually does not know delta or the method, so this is a parameter-aware experiment about the signature, not a practical detector. Not implemented: spectrogram, coefficient-distribution plots, blind detectors.</p></section>
      <section className={`${card} mt-4`}><H>Measured differences</H>
        <div className="grid gap-3 md:grid-cols-3">
          <Metric n="SNR (signal-to-noise ratio)" v={m!.identical?'Not measured (identical)':m!.snrDb==null?'Not measured':`${fmt(m!.snrDb)} dB`} meaning="How large the original signal is compared with the change. Higher means the change is small relative to the signal." measures="10·log₁₀(Σx² ÷ Σ(y−x)²) over all samples." not="Whether a listener hears the change or whether a detector finds it."/>
          <Metric n="RMSE" v={`${fmt(m!.rmse,3)} units`} meaning="The typical size of the change per sample, in 16-bit sample units." measures="Square root of the mean of (y−x)²." not="Where the changes are or how audible they are."/>
          <Metric n="Normalised RMSE" v={`${(m!.nrmse*100).toPrecision(3)}% of full scale`} meaning="RMSE as a fraction of the largest possible 16-bit value (32768)." measures={`RMSE ÷ 32768 (as a plain fraction: ${m!.nrmse.toExponential(2)}).`} not="Perceived loudness or masking by the music."/></div>
        <p className="mt-3 text-xs text-muted">{m!.definitions} Interpretation is left to the reader: no threshold in this app separates acceptable from unacceptable quality.</p></section></>}
    <section className={`${card} mt-4`}><H>What this lab can and cannot show</H><p className="text-sm">SNR and RMSE describe how much the samples changed, not how a listener or a steganalyst would judge them. A visible difference does not by itself mean hidden data is detectable, and a tiny difference does not mean it is undetectable. No single plot, metric or p-value is a verdict. The statistical test here is a basic, parameter-aware experiment, not a detector.</p></section></Shell>}
