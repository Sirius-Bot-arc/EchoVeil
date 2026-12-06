import {useState} from 'react'
import {Link} from 'react-router-dom'
import {card} from '../components/Lab'
import {Term} from '../components/Charts'

type Lvl='understand'|'technical'
type Step=[string,string]   // [plain wording, technical wording]
const mono='font-mono text-[0.85em]'

function Toggle({v,set}:{v:Lvl;set:(l:Lvl)=>void}){
  return <div role="group" aria-label="Explanation level" className="mt-3 inline-flex overflow-hidden rounded-full border-2 border-ink text-sm font-semibold">
    {([['understand','Understand it'],['technical','Technical details']] as const).map(([k,l])=><button key={k} type="button" aria-pressed={v===k} onClick={()=>set(k)} className="px-4 py-1.5" style={v===k?{background:'var(--mint)',color:'var(--ink)'}:undefined}>{l}</button>)}</div>}
function Flow({label,steps}:{label:string;steps:string[]}){
  return <ol aria-label={label} className="mt-2 flex flex-wrap items-stretch gap-y-2 text-sm">{steps.map((s,i)=><li key={s} className="flex items-center"><span className="rounded-xl border-2 border-ink px-3 py-2 font-semibold" style={{background:i%2?'var(--blue)':'var(--mint)',color:'var(--ink)'}}>{s}</span>{i<steps.length-1&&<span aria-hidden="true" className="px-1.5 text-lg">→</span>}</li>)}</ol>}
function Steps({items,lvl}:{items:Step[];lvl:Lvl}){return <ol className="list-decimal space-y-1.5 pl-5 text-sm">{items.map((s,i)=><li key={i}>{lvl==='understand'?s[0]:s[1]}</li>)}</ol>}
const Box=({t,children}:{t:string;children:React.ReactNode})=><div className="mt-4"><h4 className="font-semibold">{t}</h4><div className="mt-1 space-y-1 text-sm">{children}</div></div>

function QimDiagram(){
  const xs=[0,1,2,3,4],X=(i:number)=>60+i*110
  return <figure className="mt-2"><svg viewBox="0 0 560 150" className="w-full max-w-xl" role="img" aria-label="Number line with multiples of delta. Even multiples carry bit 0, odd multiples carry bit 1. A coefficient is moved to the nearest multiple with the right parity.">
    <line x1="30" x2="530" y1="70" y2="70" stroke="currentColor" strokeWidth="2"/>
    {xs.map(i=><g key={i}><line x1={X(i)} x2={X(i)} y1="58" y2="82" stroke="currentColor" strokeWidth="2"/><circle cx={X(i)} cy="70" r="7" fill={i%2?'var(--blue)':'var(--mint)'} stroke="currentColor" strokeWidth="2"/><text x={X(i)} y="104" textAnchor="middle" fontSize="12" fill="currentColor">{i}·δ</text><text x={X(i)} y="122" textAnchor="middle" fontSize="12" fontWeight="700" fill="currentColor">bit {i%2}</text></g>)}
    <circle cx={X(1)+38} cy="70" r="5" fill="var(--c-stego)"/><text x={X(1)+38} y="40" textAnchor="middle" fontSize="12" fill="currentColor">coefficient</text>
    <path d={`M${X(1)+38} 48 L${X(1)+38} 60`} stroke="currentColor" strokeWidth="1.5"/>
    <path d={`M${X(1)+38} 70 Q${X(1)+70} 40 ${X(2)-6} 62`} fill="none" stroke="var(--c-stego)" strokeWidth="2.5" strokeDasharray="5 3"/>
    <text x={X(2)+60} y="34" fontSize="12" fill="currentColor">to carry bit 0 it moves to 2·δ</text></svg>
    <figcaption className="text-xs text-muted">Quantisation index modulation (QIM): the multiples of δ are labelled even (bit 0) and odd (bit 1). Illustration, not measured data.</figcaption></figure>}
function DctDiagram(){
  const bars=Array.from({length:64},(_,k)=>Math.round(80*Math.exp(-k/28)*(0.75+0.25*Math.sin(k*1.7))+6))
  return <figure className="mt-2"><svg viewBox="0 0 640 140" className="w-full" role="img" aria-label="Bars for DCT coefficients 0 to 63 of one frame. Coefficients 40 to 47 are highlighted as the ones that carry bits.">
    {bars.map((h,k)=><rect key={k} x={12+k*9.8} y={110-h} width="7" height={h} rx="1.5" fill={k>=40&&k<=47?'var(--c-stego)':'var(--c-orig)'} opacity={k>=40&&k<=47?1:.55}/>)}
    <line x1="10" x2="632" y1="111" y2="111" stroke="currentColor"/><text x="12" y="130" fontSize="11" fill="currentColor">coefficient 0 (lowest)</text><text x="632" y="130" fontSize="11" textAnchor="end" fill="currentColor">coefficient 63 →</text>
    <text x={12+43.5*9.8} y="16" fontSize="12" textAnchor="middle" fontWeight="700" fill="currentColor">coefficients 40–47 carry the bits</text></svg>
    <figcaption className="text-xs text-muted">The first 64 of 1024 coefficients of one frame. Bar heights are illustrative, not real data.</figcaption></figure>}
function DwtDiagram(){
  const B=(x:number,y:number,t:string,hi=false)=><g key={t}><rect x={x} y={y} width="104" height="34" rx="8" fill={hi?'var(--c-stego)':'var(--sheet)'} fillOpacity={hi?.3:1} stroke="currentColor" strokeWidth={hi?3:1.5}/><text x={x+52} y={y+21} textAnchor="middle" fontSize="12" fill="currentColor" fontWeight={hi?700:400}>{t}</text></g>
  return <figure className="mt-2"><svg viewBox="0 0 640 190" className="w-full" role="img" aria-label="Haar decomposition to three levels. The signal splits into approximation A1 and detail D1; A1 into A2 and D2; A2 into A3 and D3. Detail D3 carries the bits at the default level of 3.">
    {B(10,78,'Signal')}{B(150,30,'A1 (average)')}{B(150,126,'D1 (detail)')}{B(290,30,'A2')}{B(290,126,'D2')}{B(430,30,'A3')}{B(430,126,'D3: carries bits',true)}
    {[[114,95,150,47],[114,95,150,143],[254,47,290,47],[254,47,290,143],[394,47,430,47],[394,47,430,143]].map((l,i)=><line key={i} x1={l[0]} y1={l[1]} x2={l[2]} y2={l[3]} stroke="currentColor"/>)}
    <text x="320" y="182" textAnchor="middle" fontSize="11" fill="currentColor">Default level 3: only D3 is changed. A3, D2 and D1 are left as they were. Illustration.</text></svg></figure>}

const dctEmbed:Step[]=[
 ['Take the left channel (channel 0). Other channels are left alone.','Take channel 0 as float64. Other channels are copied unchanged.'],
 ['Cut it into short blocks (frames) of 1024 samples.','Split the first ⌊n/1024⌋·1024 samples into non-overlapping frames of 1024 (the backend also accepts 256, 512, 2048). Trailing samples are never touched.'],
 ['Wrap the message in a small envelope with a length and a checksum, and turn it into bits.','Frame = "EV" · version 1 · length (uint16, big-endian) · UTF-8 payload · CRC32 of the payload (9 bytes of overhead); unpacked MSB first into bits.'],
 ['Convert each frame into frequency numbers (cosine coefficients).','Orthonormal DCT-II per frame (scipy.fft.dct, norm="ortho"): C[k] = Σ x[n]·cos(π(2n+1)k/2N), scaled so that energy is preserved.'],
 ['In each frame, use 8 chosen coefficients (numbers 40 to 47), one per bit, frame after frame.','Bit i goes to frame ⌊i/8⌋, coefficient 40 + (i mod 8). Frames are used from the start of the file until all bits are placed; later frames are unchanged.'],
 ['Nudge each chosen coefficient to the nearest "slot" whose even/odd position matches the bit.','QIM: v = C/δ, q = round(v). If q mod 2 ≠ bit, q ← q + 1 if v ≥ q, else q − 1. New coefficient = q·δ.'],
 ['Convert back to audio.','Inverse orthonormal DCT; the result replaces the frame samples.'],
 ['Round to whole 16-bit numbers and check the message can still be read.','Round to nearest, clip to the int16 range, write the WAV; then extract from this rounded output and refuse to return the file if the message does not match (for example after clipping).']]
const dctExtract:Step[]=[
 ['Cut the file into the same 1024-sample frames and convert each to cosine coefficients.','Same framing and orthonormal DCT-II on channel 0 of the received file.'],
 ['Look at coefficients 40–47 and read each as even (0) or odd (1).','bit = round(C/δ) mod 2, in the same frame-by-frame order.'],
 ['Read the 5-byte header to learn the message length, then read the rest.','Read 40 bits; require magic "EV" and version 1; length n = uint16; read (9 + n)·8 bits in total.'],
 ['Check the checksum. Show the text only if it matches.','CRC32(payload) must equal the stored value and the payload must be valid UTF-8; otherwise the status is no_payload, truncated or corrupted and no text is shown.']]
const dwtEmbed:Step[]=[
 ['Take the left channel (channel 0). Other channels are left alone.','Take channel 0 as float64; other channels are copied unchanged.'],
 ['Wrap the message in the same envelope (length + checksum) and turn it into bits.','Same frame as DCT: "EV" · version · length · UTF-8 payload · CRC32.'],
 ['Pad the end slightly so the length divides evenly.','Edge-pad (repeat the last sample) to a multiple of 2^level. The padding is dropped again at the end and never carries bits.'],
 ['Split the audio into a smooth "average" part and a "detail" part, and repeat on the average part, level times.','Haar analysis per level: approx = (even + odd)/√2, detail = (even − odd)/√2, then recurse on approx (own NumPy code, perfectly reversible).'],
 ['Hide bits in the detail part of the last level, using every stride-th number.','Bit j goes to coefficient j·stride of the level-L detail band (default level 3, stride 4).'],
 ['Nudge each chosen number to the nearest slot with the matching even/odd position.','Same QIM rule as DCT: q = round(d/δ), fix parity by moving to the neighbour on the side of d, d ← q·δ (default δ = 40).'],
 ['Rebuild the audio from the pieces.','Inverse Haar through all levels: even = (a + d)/√2, odd = (a − d)/√2; truncate to the original length.'],
 ['Round to 16-bit and check the message can still be read.','Round, clip to int16, then extract from the rounded output and refuse to return the file if it fails.']]
const dwtExtract:Step[]=[
 ['Pad and split the received audio the same way, with the same level.','Same edge padding and Haar analysis to the chosen level on channel 0.'],
 ['Read every stride-th number of the last detail part as even (0) or odd (1).','bit j = round(d[j·stride]/δ) mod 2.'],
 ['Read the header, then the message, then check the checksum.','Identical header, length and CRC32 handling to DCT; only the status is reported if the check fails.']]

function Section({id,title,children,diagram}:{id:string;title:string;children:(l:Lvl)=>React.ReactNode;diagram:React.ReactNode}){
  const [lvl,setLvl]=useState<Lvl>('understand')
  return <article id={id} className={`${card} text-ink`} style={{scrollMarginTop:16}}><h3 className="font-display text-2xl">{title}</h3><Toggle v={lvl} set={setLvl}/>{diagram}{children(lvl)}</article>}
const Caveat=()=><p className="mt-4 rounded-xl border-2 border-ink p-3 text-sm" style={{background:'var(--warnbg)',color:'var(--warnfg)'}}><b>Important:</b> neither method guarantees that the hidden message is undetectable, and neither is guaranteed to survive lossy compression (such as MP3). Whether a message survives or is detected has to be measured, per method, setting and recording.</p>

export default function Methodology(){return <>
  <section className="mt-10" aria-labelledby="meth-h"><h2 id="meth-h" className="font-display text-3xl">Methodology: how DCT and DWT embedding work here</h2>
    <p className="mt-2 max-w-3xl text-muted">Everything below describes the code in <code>backend/app/core.py</code> as it is, not a generic textbook algorithm. Each method has its own implementation; they share only the message envelope and the even/odd quantisation rule. Jump to <a className="underline" href="#dct">DCT</a> or <a className="underline" href="#dwt">DWT</a>.</p>
    <div className="mt-4 space-y-3"><div className={`${card} text-ink`}><h3 className="font-display text-xl">The shared idea: quantisation index modulation (QIM)</h3>
      <p className="mt-1 text-sm">Both methods first turn the audio into a list of numbers (<Term t="coefficients" d="Numbers describing the audio in another form, such as how much of each frequency it contains"/>), then hide each message bit in one chosen number. The number line is divided into steps of size <b>δ</b> (delta, the <b>embedding strength</b>). Even steps stand for bit 0, odd steps for bit 1. To store a bit, the number is moved to the nearest step with the right parity. To read it back, the receiver rounds to the nearest step and checks even or odd.</p>
      <QimDiagram/>
      <p className="mt-2 text-sm"><b>Why strength matters.</b> A read stays correct as long as the number is disturbed by less than half a step (δ/2). A larger δ therefore tolerates more disturbance, but each stored bit also changes the audio more: on average a changed number moves by about δ/√3 (mean squared change ≈ δ²/3 per bit when values are spread evenly across a step; checked by a unit test within 6%). So strength trades recoverability against audible and measurable change; it is not a free improvement.</p></div>
      <Caveat/></div></section>

  <section className="mt-8" aria-label="DCT methodology"><Section id="dct" title="DCT (Discrete Cosine Transform)" diagram={<>
    <Flow label="DCT embedding process" steps={['Cover audio','1024-sample frames','DCT per frame','Change coefficients 40–47','Inverse DCT','Round to 16-bit','Stego WAV']}/><DctDiagram/></>}>
    {l=><>
      <Box t="What it does in audio">{l==='understand'
        ?<p>The DCT re-describes a short snippet of sound as a mix of cosine waves of different pitches. Low coefficient numbers are low pitches, high numbers high pitches. Changing a coefficient slightly changes how much of that pitch is in the snippet.</p>
        :<p>For a frame of N = 1024 samples, coefficient k corresponds to a cosine with k half-cycles per frame, centre frequency ≈ k·f<sub>s</sub>/(2N). Coefficients 40–47 are therefore about 0.86–1.01 kHz at 44.1 kHz (about 0.43–0.50 kHz at 22.05 kHz). The transform is orthonormal, so the energy of the change in coefficients equals the energy of the change in samples (Parseval).</p>}</Box>
      <Box t="Embedding workflow"><Steps items={dctEmbed} lvl={l}/></Box>
      <Box t="Extraction workflow"><Steps items={dctExtract} lvl={l}/></Box>
      <Box t="Parameters in plain English"><ul className="list-disc space-y-1 pl-5">
        <li><b>Embedding strength (δ, "delta"):</b> the step size. Default 60 (allowed 10–2000; the app slider covers 10–400). Bigger = more tolerant of disturbance, but changes the sound more.</li>
        <li><b>Coefficient selection:</b> which of the frame's frequency numbers carry bits: here numbers 40 to 47, i.e. 8 bits per frame (<span className={mono}>bandStart 40, bandCount 8</span>). Fixed in the app; adjustable in the API.</li>
        <li><b>Frame size:</b> 1024 samples (fixed in the app; API accepts 256, 512, 1024, 2048). Extraction must use the same frame boundaries, so the audio must start at the same place.</li>
        <li><b>Capacity:</b> frames × 8 bits, minus 9 bytes of envelope: about 344 bits per second at 44.1 kHz.</li></ul></Box>
      {l==='technical'&&<Box t="Viva notes"><ul className="list-disc space-y-1 pl-5">
        <li><b>Why orthonormal?</b> It is exactly invertible and preserves energy, so the error energy in samples equals the error energy in coefficients: Σ(y−x)² ≈ (bits)·δ²/3 before rounding.</li>
        <li><b>Why re-extract after rounding?</b> The inverse DCT returns real numbers; rounding to 16-bit adds noise (≈0.29 per coefficient) and clipping can distort. The backend verifies the final file instead of assuming.</li>
        <li><b>Why a CRC32?</b> It detects accidental damage so wrong text is not shown. It is not encryption or authentication.</li>
        <li><b>Detectability:</b> embedded coefficients sit exactly on the δ-lattice, a property that someone who knows δ and the layout can test for. The Steganalysis Lab includes such a test; it is parameter-aware, not a blind detector.</li></ul></Box>}
      <Box t="Strengths, weaknesses and trade-offs"><ul className="list-disc space-y-1 pl-5">
        <li><b>Strengths:</b> simple, deterministic, predictable capacity, exactly reversible transform, built-in integrity check, frequency-selective (bits sit in a chosen frequency range).</li>
        <li><b>Weaknesses:</b> no error correction; one disturbed bit usually fails the checksum. The message is not encrypted.</li>
        <li><b>Failure conditions:</b> wrong method or settings; noise or any change that moves a coefficient by more than δ/2; lossy compression; resampling; gain changes; cropping or any shift of the frame grid; clipping; audio too short for the message.</li>
        <li><b>Trade-off:</b> larger δ or more bits per frame increase the measurable change; smaller δ makes bits easier to destroy.</li></ul></Box>
      <Caveat/></>}</Section></section>

  <section className="mt-8" aria-label="DWT methodology"><Section id="dwt" title="DWT (Discrete Wavelet Transform, Haar)" diagram={<>
    <Flow label="DWT embedding process" steps={['Cover audio','Pad to multiple of 2^level','Haar decomposition','Change every stride-th detail coefficient','Inverse Haar','Round to 16-bit','Stego WAV']}/><DwtDiagram/></>}>
    {l=><>
      <Box t="What it does in audio">{l==='understand'
        ?<p>The wavelet transform splits sound into a smooth, blurred version (the <b>approximation</b>, like a local average) and the fine wiggles that were removed (the <b>detail</b>). Repeating this on the smooth part gives details at coarser and coarser scales. Unlike the DCT, it keeps track of <i>when</i> things happen as well as roughly <i>how fast</i> they wiggle.</p>
        :<p>Haar analysis of a signal a: approx[i] = (a[2i] + a[2i+1])/√2 and detail[i] = (a[2i] − a[2i+1])/√2. The detail at level L describes differences between averages of 2<sup>L−1</sup>-sample blocks, covering roughly f<sub>s</sub>/2<sup>L+1</sup> to f<sub>s</sub>/2<sup>L</sup> (about 2.8–5.5 kHz at level 3 and 44.1 kHz). Haar separates bands only loosely, so there is leakage between neighbouring bands. The transform is orthonormal and perfectly reversible (tested, and cross-checked against PyWavelets when installed).</p>}</Box>
      <Box t="Embedding workflow"><Steps items={dwtEmbed} lvl={l}/></Box>
      <Box t="Extraction workflow"><Steps items={dwtExtract} lvl={l}/></Box>
      <Box t="Parameters in plain English"><ul className="list-disc space-y-1 pl-5">
        <li><b>Decomposition level (1–6, default 3):</b> how many times the audio is split. A higher level uses a coarser, lower-frequency detail band, and each number spans more samples (2<sup>level</sup>).</li>
        <li><b>Stride (1–64, default 4):</b> use every n-th number of that band. Smaller stride = more capacity but more numbers changed; larger stride = fewer bits and less total change.</li>
        <li><b>Embedding strength (δ, default 40, allowed 10–2000):</b> the same step-size idea as DCT, applied to wavelet numbers. It is a different quantity from the DCT δ: equal values are not an equal experiment.</li>
        <li><b>Wavelet:</b> Haar only.</li>
        <li><b>Capacity:</b> one bit per stride·2<sup>level</sup> samples, i.e. f<sub>s</sub>/32 bits per second at the defaults (about 1378 bits/s at 44.1 kHz), minus 9 bytes of envelope.</li></ul></Box>
      {l==='technical'&&<Box t="Viva notes"><ul className="list-disc space-y-1 pl-5">
        <li><b>Which band changes?</b> Only the level-L detail band. The approximation and the finer detail levels are untouched, which is why the changed energy lives in one frequency region.</li>
        <li><b>Why pad, then truncate?</b> The decomposition needs a length divisible by 2<sup>level</sup>. Only coefficients that lie completely inside the real signal count towards capacity, so no bit is ever stored in padding.</li>
        <li><b>Error energy:</b> because Haar is orthonormal, the same ≈ δ²/3 per embedded bit applies, before rounding to 16-bit.</li>
        <li><b>Alignment:</b> extraction numbers coefficients from sample 0; removing samples from the start shifts every index, so it generally breaks recovery.</li></ul></Box>}
      <Box t="Strengths, weaknesses and trade-offs"><ul className="list-disc space-y-1 pl-5">
        <li><b>Strengths:</b> each bit is tied to a short stretch of samples; simple perfect reconstruction; adjustable capacity (level, stride); checksum-protected recovery.</li>
        <li><b>Weaknesses:</b> more settings to choose and match; Haar has weak frequency selectivity; no error correction or encryption.</li>
        <li><b>Failure conditions:</b> wrong method or settings (level, stride, δ); noise or processing that moves a coefficient by more than δ/2; lossy compression; resampling; gain changes; shifting or cropping the start; clipping; audio too short.</li>
        <li><b>Trade-off:</b> lower stride or higher δ gives more capacity or tolerance at the cost of more measurable change.</li></ul></Box>
      <Caveat/></>}</Section></section>
  <p className="mt-4 text-sm text-muted">Compare the two methods on your own recordings in the <Link className="underline" to="/labs/tracker">Audio Dataset &amp; Experiment Tracker</Link>. No ranking is claimed here.</p></>}
