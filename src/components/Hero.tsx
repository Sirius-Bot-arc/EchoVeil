// Hand-drawn hero. Strokes are roughened with feTurbulence/feDisplacementMap;
// pastel fills are drawn offset behind outlines (riso mis-registration, as in the reference).
const F=({d,c,x=4,y=4}:{d:string;c:string;x?:number;y?:number})=><path d={d} fill={`var(--${c})`} transform={`translate(${x} ${y})`} opacity=".9"/>
const bars=[20,34,26,52,40,70,48,86,60,44,66,38,28,18]
export default function Hero(){return(
<svg viewBox="0 0 1100 600" role="img" aria-label="Hand-drawn desk: a cassette player wired to headphones, a waveform turning into a frequency plot, a hidden-message envelope, and a small robot explaining it" className="w-full h-auto">
<defs><filter id="rough" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="3.2"/></filter></defs>
<g filter="url(#rough)">
{/* speech bubble + mascot */}
<path className="ink" d="M250 38h560q22 0 22 22v62q0 22-22 22H330l-48 22 6-22h-38q-22 0-22-22V60q0-22 22-22z"/>
<text x="300" y="82" className="font-hand" fontSize="26" fill="var(--ink)">Hi, I'm Hum. Sound has hidden layers —</text>
<text x="300" y="112" className="font-hand" fontSize="26" fill="var(--ink)">let's tuck a note inside one and see what survives.</text>
<g className="wob"><F d="M90 70h96v84H90z" c="mint"/><rect className="ink" x="90" y="70" width="96" height="84" rx="14"/>
<path className="ink" d="M138 70V48M130 46h16"/><circle className="ink" cx="116" cy="104" r="7"/><circle className="ink" cx="160" cy="104" r="7"/><path className="ink" d="M116 130q22 16 44 0M104 154v18M172 154v18"/></g>
{/* cassette player */}
<F d="M60 330h330v200H60z" c="lav"/><rect className="ink" x="60" y="330" width="330" height="200" rx="22"/>
<rect className="ink" x="92" y="356" width="266" height="100" rx="12"/><F d="M104 368h242v76H104z" c="yel" x={3} y={3}/>
<circle className="ink" cx="170" cy="406" r="26"/><circle className="ink" cx="280" cy="406" r="26"/>
<g className="spin"><path className="ink" d="M170 390v32M154 406h32M158 394l24 24M182 394l-24 24"/></g><g className="spin"><path className="ink" d="M280 390v32M264 406h32M268 394l24 24M292 394l-24 24"/></g>
<path className="ink" d="M120 480h40M180 480h40M240 480h40M300 480h40"/><circle className="ink" cx="345" cy="500" r="10"/>
<text x="100" y="352" className="font-hand" fontSize="20" fill="var(--ink)">side A · carrier</text>
{/* headphones */}
<path className="ink" d="M440 360q0-110 100-110t100 110"/><F d="M416 350h50v90h-50z" c="pink"/><rect className="ink" x="416" y="350" width="50" height="90" rx="22"/>
<F d="M614 350h50v90h-50z" c="pink"/><rect className="ink" x="614" y="350" width="50" height="90" rx="22"/>
<path className="ink" d="M441 440q-10 70-90 70M390 500h-10"/>
{/* waveform -> spectrum */}
<path className="ink" d="M420 530q20-50 40 0t40 0 40-34 40 34 40 0 40-14"/>
<path className="ink" d="M690 505l50-6M728 492l16 8-14 10"/>
<text x="680" y="486" className="font-hand" fontSize="20" fill="var(--ink)">FFT</text>
<g>{bars.map((h,i)=><g key={i}><rect x={770+i*13+3} y={540-h*1.6+3} width="9" height={h*1.6} fill={`var(--${i===7?'pink':i%2?'blue':'lav'})`}/><rect className="ink" strokeWidth="1.6" x={770+i*13} y={540-h*1.6} width="9" height={h*1.6}/></g>)}</g>
<path className="ink" d="M760 542h196"/><text x="800" y="570" className="font-hand" fontSize="20" fill="var(--ink)">frequency</text>
{/* envelope */}
<g transform="rotate(-6 800 300)"><F d="M700 230h200v128H700z" c="yel"/><rect className="ink" x="700" y="230" width="200" height="128" rx="8"/><path className="ink" d="M700 238l100 70 100-70"/>
<rect className="ink" x="760" y="268" width="80" height="50" rx="6" fill="var(--sheet)"/><text x="772" y="300" className="font-hand" fontSize="22" fill="var(--ink)">psst…</text></g>
<path className="ink" strokeDasharray="5 7" d="M660 330q20-30 40-40"/><text x="630" y="210" className="font-hand" fontSize="22" fill="var(--ink)">hidden note ↓</text>
{/* radio: tuning dial and knobs rotate */}
<g><path d="M884 70h190v130H884z" fill="var(--mint)" transform="translate(4 4)"/><rect className="ink" x="884" y="70" width="190" height="130" rx="16"/>
<path className="ink" d="M920 70L980 20M1030 70l36-44"/><circle className="ink" cx="980" cy="20" r="4"/>
<circle className="ink" cx="926" cy="135" r="34"/><path className="ink" d="M906 120h40M902 135h48M906 150h40"/>
<circle className="ink" cx="1012" cy="104" r="22" fill="var(--yel)"/><g className="spin-slow"><path className="ink" d="M1012 86v18M996 104h32"/></g>
<circle className="ink" cx="1048" cy="160" r="14" fill="var(--pink)"/><g className="spin"><path className="ink" d="M1048 148v12"/></g>
<path className="ink" d="M990 160h30"/><text x="928" y="226" className="font-hand" fontSize="20" fill="var(--ink)">tune in…</text></g>
{/* doodles */}
<path className="ink" d="M480 180v-40l30-8v40M480 180a10 8 0 1 1-1-1M510 172a10 8 0 1 1-1-1"/><path className="ink" d="M600 170q10-20 20 0t20 0"/>
</g></svg>)}
