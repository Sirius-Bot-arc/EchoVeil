import {useEffect,useState} from 'react'
import {NavLink,Link,Route,Routes} from 'react-router-dom'
import {Moon,Sun,Menu} from 'lucide-react'
import Hero from './components/Hero'
import {Embed,Recover,Robustness} from './pages/LabPages'
import {Steganalysis} from './pages/Steganalysis'
import Tracker from './pages/Tracker'
import {Labs,Algorithms,About,Process} from './pages/Pages'
import HowItWorks from './pages/HowItWorks'
import {BackendProvider} from './components/Lab'
const links=[['/','Home'],['/labs','Explore Labs'],['/how-it-works','How It Works'],['/about','About']] as const
const labs=[
 ['/labs/embed','Embed Studio','Upload audio, write a short message, choose a supported method.','Audio + message','Stego audio and returned metrics',['Frequency-domain methods','Capacity estimate']],
 ['/labs/recover','Message Recovery','Try to extract a hidden message. Not every file contains one.','Stego audio','Recovered text, or an honest failure',['Method auto-detect']],
 ['/labs/steganalysis','Steganalysis Lab','Compare original and modified audio.','Two audio files','Waveforms, spectra, metrics (backend-computed)',['Histograms','Quality metrics']],
 ['/labs/robustness','Robustness & Attack Lab','Apply a transformation, then test recovery.','Stego audio + transformation','Recovery outcome per condition',['Lossy compression','Resampling','Noise addition']]] as const
const Page=({t,children}:{t:string;children:React.ReactNode})=><main className="mx-auto max-w-3xl px-5 py-10"><h1 className="font-display text-4xl">{t}</h1><div className="mt-4 space-y-3 text-muted">{children}</div></main>
export default function App(){
 const [dark,setDark]=useState(()=>localStorage.getItem('ev-theme')==='dark'),[open,setOpen]=useState(false)
 useEffect(()=>{document.documentElement.classList.toggle('dark',dark);localStorage.setItem('ev-theme',dark?'dark':'light')},[dark])
 return <BackendProvider>
 <header className="relative mx-auto flex max-w-6xl min-w-0 items-center justify-between px-5 py-5"><Link to="/" aria-label="Echoveil home" className="flex items-center gap-3 font-display text-4xl leading-none"><svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true"><rect x="3" y="3" width="38" height="38" rx="12" fill="var(--mint)" stroke="var(--ink)" strokeWidth="2"/><path d="M8 22q3-9 6 0t6 0 6-10 6 10 4 0" fill="none" stroke="var(--ink)" strokeWidth="2.2" strokeLinecap="round"/></svg>Echoveil</Link>
  <button aria-label="Menu" className="lg:hidden rounded-full border-2 border-ink p-2" aria-expanded={open} onClick={()=>setOpen(!open)}><Menu/></button>
  <nav className={`${open?'flex':'hidden'} absolute left-0 right-0 top-full z-10 border-b-2 border-ink flex-col gap-2 bg-paper p-4 lg:static lg:flex lg:flex-row lg:items-center lg:p-0 lg:border-0`}>
   {links.map(([to,l])=><NavLink key={to} to={to} end={to==='/'} onClick={()=>setOpen(false)} className={({isActive})=>`rounded-full px-4 py-2 ${isActive?'bg-[var(--mint)]':''}`}>{l}</NavLink>)}
   <button aria-label="Toggle theme" onClick={()=>setDark(!dark)} className="rounded-full border-2 border-ink p-2">{dark?<Sun size={18}/>:<Moon size={18}/>}</button></nav></header>
 <Routes>
  <Route path="/" element={<main className="mx-auto max-w-6xl px-5">
   <h1 className="font-display text-5xl leading-tight sm:text-6xl">There’s more to sound than what you hear.</h1>
   <p className="mt-4 max-w-2xl text-lg text-muted">Explore how information can be hidden inside audio, how it can be recovered, and what happens when someone tries to detect or disrupt it.</p>
   <div className="mt-6 flex gap-3"><Link to="/labs" className="rounded-full bg-cobalt px-6 py-3 font-semibold text-paper">Explore the labs</Link><Link to="/how-it-works" className="rounded-full border-2 border-ink px-6 py-3">Learn how it works</Link></div>
   <div className="mt-8 rounded-3xl border-2 border-ink bg-sheet p-4"><Hero/></div><Process/></main>}/>
  <Route path="/labs" element={<Labs/>}/><Route path="/labs/embed" element={<Embed/>}/><Route path="/labs/recover" element={<Recover/>}/><Route path="/labs/steganalysis" element={<Steganalysis/>}/><Route path="/labs/tracker" element={<Tracker/>}/><Route path="/labs/robustness" element={<Robustness/>}/><Route path="/algorithms" element={<Algorithms/>}/>
  <Route path="/how-it-works" element={<HowItWorks/>}/>
  <Route path="/about" element={<About/>}/>
 </Routes></BackendProvider>}
